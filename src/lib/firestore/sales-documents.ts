import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type QueryConstraint,
} from "firebase/firestore";
import { getClientDb } from "@/lib/firebase";
import { COLLECTIONS } from "@/lib/firestore/collections";
import { salesDocumentConverter } from "@/lib/firestore/converters";
import { endOfLocalDay, startOfLocalDay } from "@/lib/dates";
import type {
  SalesDocument,
  SalesDocumentItem,
  SalesDocumentStatus,
  SalesDocumentType,
} from "@/types";

export interface CreateSalesDocumentInput {
  type: SalesDocumentType;
  branchId: string;
  branchName: string;
  customerName: string;
  customerMobile?: string | null;
  customerAddress?: string | null;
  items: Array<
    Omit<SalesDocumentItem, "lineTotal"> & { lineTotal?: number }
  >;
  discount?: number;
  notes?: string | null;
  terms?: string | null;
  issueDate: Date;
  dueDate?: Date | null;
  validUntil?: Date | null;
  sourceQuotationId?: string | null;
  createdBy: string;
  createdByName?: string | null;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatSalesDocumentNumber(
  type: SalesDocumentType,
  id: string,
  date: Date
): string {
  const prefix = type === "quotation" ? "QT" : "INV";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${prefix}-${y}${m}${d}-${id.slice(-4).toUpperCase()}`;
}

export function computeSalesDocumentTotals(
  items: Array<{ quantity: number; unitPrice: number }>,
  discount: number
): { subtotal: number; discount: number; total: number } {
  const subtotal = roundMoney(
    items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0)
  );
  const safeDiscount = Math.min(Math.max(roundMoney(discount || 0), 0), subtotal);
  return {
    subtotal,
    discount: safeDiscount,
    total: roundMoney(subtotal - safeDiscount),
  };
}

function normalizeItems(
  items: CreateSalesDocumentInput["items"]
): SalesDocumentItem[] {
  return items.map((item) => {
    const description = item.description.trim();
    if (!description) {
      throw new Error("Every line needs a description");
    }
    if (!(item.quantity > 0)) {
      throw new Error(`Invalid quantity for ${description}`);
    }
    if (!(item.unitPrice >= 0) || !Number.isFinite(item.unitPrice)) {
      throw new Error(`Invalid price for ${description}`);
    }
    return {
      productId: item.productId ?? null,
      variantId: item.variantId ?? null,
      description,
      sku: item.sku?.trim() || null,
      quantity: item.quantity,
      unit: item.unit.trim() || "pcs",
      unitPrice: roundMoney(item.unitPrice),
      lineTotal: roundMoney(item.quantity * item.unitPrice),
    };
  });
}

function buildDocumentData(
  input: CreateSalesDocumentInput,
  id: string
): Record<string, unknown> {
  if (!input.branchId) throw new Error("Select a branch");
  if (!input.customerName.trim()) throw new Error("Enter customer name");
  if (input.items.length === 0) throw new Error("Add at least one line");

  const items = normalizeItems(input.items);
  const totals = computeSalesDocumentTotals(items, input.discount ?? 0);
  const isQuotation = input.type === "quotation";

  return {
    number: formatSalesDocumentNumber(input.type, id, new Date()),
    type: input.type,
    status: isQuotation ? "open" : "unpaid",
    branchId: input.branchId,
    branchName: input.branchName,
    customerName: input.customerName.trim(),
    customerMobile: input.customerMobile?.trim() || null,
    customerAddress: input.customerAddress?.trim() || null,
    items,
    subtotal: totals.subtotal,
    discount: totals.discount,
    total: totals.total,
    notes: input.notes?.trim() || null,
    terms: input.terms?.trim() || null,
    issueDate: input.issueDate,
    dueDate: isQuotation ? null : (input.dueDate ?? null),
    validUntil: isQuotation ? (input.validUntil ?? null) : null,
    sourceQuotationId: input.sourceQuotationId ?? null,
    convertedInvoiceId: null,
    createdBy: input.createdBy,
    createdByName: input.createdByName ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function createSalesDocument(
  input: CreateSalesDocumentInput
): Promise<string> {
  const db = getClientDb();
  const ref = doc(collection(db, COLLECTIONS.salesDocuments));
  const data = buildDocumentData(input, ref.id);
  await setDoc(ref, data);
  return ref.id;
}

export async function getSalesDocuments(options?: {
  fromDate?: string | null;
  toDate?: string | null;
  type?: SalesDocumentType;
  max?: number;
}): Promise<SalesDocument[]> {
  const ref = collection(
    getClientDb(),
    COLLECTIONS.salesDocuments
  ).withConverter(salesDocumentConverter);
  const max = options?.max ?? 500;
  const from = options?.fromDate ? startOfLocalDay(options.fromDate) : null;
  const to = options?.toDate ? endOfLocalDay(options.toDate) : null;
  const constraints: QueryConstraint[] = [];
  if (from) constraints.push(where("createdAt", ">=", from));
  if (to) constraints.push(where("createdAt", "<=", to));
  constraints.push(orderBy("createdAt", "desc"), limit(max));

  // Filter by type on the client to avoid a composite index.
  const snapshot = await getDocs(query(ref, ...constraints));
  const rows = snapshot.docs.map((d) => d.data());
  return options?.type ? rows.filter((row) => row.type === options.type) : rows;
}

export async function updateSalesDocumentStatus(
  id: string,
  status: SalesDocumentStatus
): Promise<void> {
  await updateDoc(doc(getClientDb(), COLLECTIONS.salesDocuments, id), {
    status,
    updatedAt: serverTimestamp(),
  });
}

/** Creates an invoice from an open quotation and marks the quotation converted. */
export async function convertQuotationToInvoice(
  quotation: SalesDocument,
  actor: { uid: string; name?: string | null }
): Promise<string> {
  if (quotation.type !== "quotation") {
    throw new Error("Only quotations can be converted");
  }
  const db = getClientDb();
  const quotationRef = doc(db, COLLECTIONS.salesDocuments, quotation.id);
  const invoiceRef = doc(collection(db, COLLECTIONS.salesDocuments));

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(quotationRef);
    if (!snap.exists()) throw new Error("Quotation not found");
    const status = (snap.data() as { status?: string }).status;
    if (status !== "open") {
      throw new Error("Only open quotations can be converted");
    }

    const data = buildDocumentData(
      {
        type: "invoice",
        branchId: quotation.branchId,
        branchName: quotation.branchName,
        customerName: quotation.customerName,
        customerMobile: quotation.customerMobile,
        customerAddress: quotation.customerAddress,
        items: quotation.items,
        discount: quotation.discount,
        notes: quotation.notes,
        terms: quotation.terms,
        issueDate: new Date(),
        dueDate: null,
        sourceQuotationId: quotation.id,
        createdBy: actor.uid,
        createdByName: actor.name ?? null,
      },
      invoiceRef.id
    );
    tx.set(invoiceRef, data);
    tx.update(quotationRef, {
      status: "converted",
      convertedInvoiceId: invoiceRef.id,
      updatedAt: serverTimestamp(),
    });
  });

  return invoiceRef.id;
}
