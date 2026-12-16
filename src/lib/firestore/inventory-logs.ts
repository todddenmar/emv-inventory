import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { getClientDb } from "@/lib/firebase";
import { COLLECTIONS } from "@/lib/firestore/collections";
import { inventoryLogConverter } from "@/lib/firestore/converters";
import {
  endOfLocalDay,
  startOfLocalDay,
} from "@/lib/dates";
import type { InventoryLog, InventoryLogReason } from "@/types";

export {
  toDateInputValue,
  startOfLocalDay,
  endOfLocalDay,
} from "@/lib/dates";

const PAGE_SIZE = 500;
/** Safety cap when loading a date range (busy POS days can exceed hundreds). */
const RANGE_FETCH_CAP = 10_000;

export function isInventoryLogOnDate(
  log: InventoryLog,
  dateInput: string
): boolean {
  const created = log.createdAt;
  if (!(created instanceof Date) || Number.isNaN(created.getTime())) {
    return false;
  }
  return (
    created >= startOfLocalDay(dateInput) && created <= endOfLocalDay(dateInput)
  );
}

function resolveLogRange(options?: {
  date?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
}): { from: Date; to: Date } | null {
  if (options?.fromDate && options?.toDate) {
    return {
      from: startOfLocalDay(options.fromDate),
      to: endOfLocalDay(options.toDate),
    };
  }
  if (options?.date) {
    return {
      from: startOfLocalDay(options.date),
      to: endOfLocalDay(options.date),
    };
  }
  return null;
}

function logsCollection() {
  return collection(getClientDb(), COLLECTIONS.inventoryLogs).withConverter(
    inventoryLogConverter
  );
}

async function fetchInventoryLogPages(options: {
  branchId?: string | null;
  range: { from: Date; to: Date } | null;
  max: number;
}): Promise<InventoryLog[]> {
  const ref = logsCollection();
  const rows: InventoryLog[] = [];
  let cursor: QueryDocumentSnapshot | null = null;

  while (rows.length < options.max) {
    const pageLimit = Math.min(PAGE_SIZE, options.max - rows.length);
    const constraints: QueryConstraint[] = [];

    if (options.branchId) {
      constraints.push(where("branchId", "==", options.branchId));
    }
    if (options.range) {
      constraints.push(where("createdAt", ">=", options.range.from));
      constraints.push(where("createdAt", "<=", options.range.to));
    }
    constraints.push(orderBy("createdAt", "desc"));
    if (cursor) {
      constraints.push(startAfter(cursor));
    }
    constraints.push(limit(pageLimit));

    const snapshot = await getDocs(query(ref, ...constraints));
    if (snapshot.empty) break;

    for (const docSnap of snapshot.docs) {
      rows.push(docSnap.data());
    }
    cursor = snapshot.docs[snapshot.docs.length - 1] ?? null;
    if (snapshot.docs.length < pageLimit) break;
  }

  return rows;
}

async function fetchInventoryLogsFallback(options: {
  branchId?: string | null;
  range: { from: Date; to: Date } | null;
  max: number;
}): Promise<InventoryLog[]> {
  const ref = logsCollection();
  const rows: InventoryLog[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  // Without a range index, walk recent logs until we fill the date window or hit cap.
  const scanCap = options.range
    ? Math.max(options.max * 4, RANGE_FETCH_CAP)
    : options.max;

  while (rows.length < options.max) {
    const pageLimit = Math.min(PAGE_SIZE, scanCap - rows.length);
    if (pageLimit <= 0) break;

    const constraints: QueryConstraint[] = [];
    if (options.branchId) {
      constraints.push(where("branchId", "==", options.branchId));
    }
    constraints.push(orderBy("createdAt", "desc"));
    if (cursor) {
      constraints.push(startAfter(cursor));
    }
    constraints.push(limit(pageLimit));

    const snapshot = await getDocs(query(ref, ...constraints));
    if (snapshot.empty) break;

    for (const docSnap of snapshot.docs) {
      const log = docSnap.data();
      if (options.range) {
        if (
          log.createdAt < options.range.from ||
          log.createdAt > options.range.to
        ) {
          continue;
        }
      }
      rows.push(log);
      if (rows.length >= options.max) break;
    }

    cursor = snapshot.docs[snapshot.docs.length - 1] ?? null;
    if (snapshot.docs.length < pageLimit) break;

    if (options.range) {
      const oldest = snapshot.docs[snapshot.docs.length - 1]?.data();
      if (oldest && oldest.createdAt < options.range.from) break;
    }
  }

  return rows.slice(0, options.max);
}

export async function getInventoryLogs(options?: {
  branchId?: string | null;
  max?: number;
  /** Local `YYYY-MM-DD`. When set, only logs on that calendar day are returned. */
  date?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
}): Promise<InventoryLog[]> {
  const range = resolveLogRange(options);
  // Date-scoped pages need all matching rows; uncapped feeds stay small.
  const max = options?.max ?? (range ? RANGE_FETCH_CAP : 50);

  try {
    const rows = await fetchInventoryLogPages({
      branchId: options?.branchId,
      range,
      max,
    });
    return filterLogsToScope(rows, options?.branchId, range);
  } catch (error) {
    // Fallback when a composite index is missing: scan recent + filter locally.
    console.warn("getInventoryLogs date query failed, using fallback", error);
    const rows = await fetchInventoryLogsFallback({
      branchId: options?.branchId,
      range,
      max,
    });
    return filterLogsToScope(rows, options?.branchId, range);
  }
}

function filterLogsToScope(
  rows: InventoryLog[],
  branchId: string | null | undefined,
  range: { from: Date; to: Date } | null
): InventoryLog[] {
  return rows.filter((log) => {
    if (branchId && log.branchId !== branchId) return false;
    if (range && (log.createdAt < range.from || log.createdAt > range.to)) {
      return false;
    }
    return true;
  });
}

/** Adjustment history for one variant at a branch (Shopify-style). */
export async function getVariantInventoryLogs(options: {
  branchId: string;
  variantId: string;
  max?: number;
  date?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
}): Promise<InventoryLog[]> {
  const ref = logsCollection();
  const max = options.max ?? 50;
  const range = resolveLogRange(options);

  try {
    const rows: InventoryLog[] = [];
    let cursor: QueryDocumentSnapshot | null = null;

    while (rows.length < max) {
      const pageLimit = Math.min(PAGE_SIZE, max - rows.length);
      const constraints: QueryConstraint[] = [
        where("branchId", "==", options.branchId),
        where("variantId", "==", options.variantId),
      ];
      if (range) {
        constraints.push(where("createdAt", ">=", range.from));
        constraints.push(where("createdAt", "<=", range.to));
      }
      constraints.push(orderBy("createdAt", "desc"));
      if (cursor) {
        constraints.push(startAfter(cursor));
      }
      constraints.push(limit(pageLimit));

      const snapshot = await getDocs(query(ref, ...constraints));
      if (snapshot.empty) break;

      for (const docSnap of snapshot.docs) {
        rows.push(docSnap.data());
      }
      cursor = snapshot.docs[snapshot.docs.length - 1] ?? null;
      if (snapshot.docs.length < pageLimit) break;
    }

    return rows;
  } catch {
    // Fallback when the composite index is not deployed yet.
    const branchLogs = await getInventoryLogs({
      branchId: options.branchId,
      max: Math.max(max * 20, 1000),
      date: options.date,
      fromDate: options.fromDate,
      toDate: options.toDate,
    });
    return branchLogs
      .filter((log) => log.variantId === options.variantId)
      .slice(0, max);
  }
}

function logMatchesVariant(
  log: InventoryLog,
  options: { variantId?: string | null; productName?: string | null }
): boolean {
  if (options.variantId) {
    return log.variantId === options.variantId;
  }
  if (options.productName) {
    return log.productName === options.productName;
  }
  return false;
}

/** Adjustment history for one variant in a date window, optionally scoped to a branch. */
export async function getProductInventoryLogs(options: {
  productId: string;
  variantId?: string | null;
  productName?: string | null;
  branchId?: string | null;
  fromDate: string;
  toDate: string;
  max?: number;
}): Promise<InventoryLog[]> {
  const ref = logsCollection();
  const max = options.max ?? 2000;
  if (!options.fromDate || !options.toDate) {
    return [];
  }
  if (!options.variantId && !options.productName) {
    return [];
  }
  const from = options.fromDate <= options.toDate ? options.fromDate : options.toDate;
  const to = options.fromDate <= options.toDate ? options.toDate : options.fromDate;
  const range = resolveLogRange({ fromDate: from, toDate: to });
  if (!range) return [];

  try {
    const rows: InventoryLog[] = [];
    let cursor: QueryDocumentSnapshot | null = null;
    let scanned = 0;
    const scanCap = Math.max(max * 8, RANGE_FETCH_CAP);

    while (rows.length < max && scanned < scanCap) {
      const pageLimit = Math.min(PAGE_SIZE, scanCap - scanned);
      if (pageLimit <= 0) break;
      const constraints: QueryConstraint[] = [
        where("productId", "==", options.productId),
      ];
      if (options.branchId) {
        constraints.push(where("branchId", "==", options.branchId));
      }
      if (range) {
        constraints.push(where("createdAt", ">=", range.from));
        constraints.push(where("createdAt", "<=", range.to));
      }
      constraints.push(orderBy("createdAt", "desc"));
      if (cursor) {
        constraints.push(startAfter(cursor));
      }
      constraints.push(limit(pageLimit));

      const snapshot = await getDocs(query(ref, ...constraints));
      if (snapshot.empty) break;

      scanned += snapshot.docs.length;
      for (const docSnap of snapshot.docs) {
        const log = docSnap.data();
        if (!logMatchesVariant(log, options)) continue;
        rows.push(log);
        if (rows.length >= max) break;
      }
      cursor = snapshot.docs[snapshot.docs.length - 1] ?? null;
      if (snapshot.docs.length < pageLimit) break;
    }

    return rows;
  } catch (error) {
    console.warn(
      "getProductInventoryLogs query failed, using fallback",
      error
    );
    return fetchProductInventoryLogsFallback({
      productId: options.productId,
      variantId: options.variantId,
      productName: options.productName,
      branchId: options.branchId,
      range,
      max,
    });
  }
}

async function fetchProductInventoryLogsFallback(options: {
  productId: string;
  variantId?: string | null;
  productName?: string | null;
  branchId?: string | null;
  range: { from: Date; to: Date } | null;
  max: number;
}): Promise<InventoryLog[]> {
  const ref = logsCollection();
  const rows: InventoryLog[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  let scanned = 0;
  const scanCap = Math.max(options.max * 8, RANGE_FETCH_CAP);

  while (rows.length < options.max && scanned < scanCap) {
    const pageLimit = Math.min(PAGE_SIZE, scanCap - scanned);
    if (pageLimit <= 0) break;

    const constraints: QueryConstraint[] = [];
    if (options.branchId) {
      constraints.push(where("branchId", "==", options.branchId));
    }
    constraints.push(orderBy("createdAt", "desc"));
    if (cursor) {
      constraints.push(startAfter(cursor));
    }
    constraints.push(limit(pageLimit));

    const snapshot = await getDocs(query(ref, ...constraints));
    if (snapshot.empty) break;

    scanned += snapshot.docs.length;
    for (const docSnap of snapshot.docs) {
      const log = docSnap.data();
      if (options.range) {
        if (
          log.createdAt < options.range.from ||
          log.createdAt > options.range.to
        ) {
          continue;
        }
      }
      if (options.branchId && log.branchId !== options.branchId) continue;
      if (log.productId !== options.productId) continue;
      if (!logMatchesVariant(log, options)) continue;
      rows.push(log);
      if (rows.length >= options.max) break;
    }

    cursor = snapshot.docs[snapshot.docs.length - 1] ?? null;
    if (snapshot.docs.length < pageLimit) break;

    if (options.range) {
      const oldest = snapshot.docs[snapshot.docs.length - 1]?.data();
      if (oldest && oldest.createdAt < options.range.from) break;
    }
  }

  return rows.slice(0, options.max);
}

export function inventoryLogReasonLabel(reason: InventoryLogReason): string {
  switch (reason) {
    case "manual_adjustment":
      return "Manual adjustment";
    case "transfer_out":
      return "Transfer out";
    case "transfer_in":
      return "Transfer in";
    case "pos_sale":
      return "Sale";
    case "pos_sale_restock":
      return "Sale restock";
    case "supplier_stock_in":
      return "Supplier stock in";
    case "reseller_transfer_out":
      return "Reseller transfer";
    case "consignment_out":
      return "Consignment delivery";
    case "undo":
      return "Undo";
  }
}

export const UNDOABLE_INVENTORY_LOG_REASONS: readonly InventoryLogReason[] = [
  "manual_adjustment",
  "supplier_stock_in",
];

export function canUndoInventoryLog(log: InventoryLog): boolean {
  return (
    UNDOABLE_INVENTORY_LOG_REASONS.includes(log.reason) && log.undoneAt == null
  );
}

export function inventoryLogLinksToSale(reason: InventoryLogReason): boolean {
  return reason === "pos_sale" || reason === "pos_sale_restock";
}
