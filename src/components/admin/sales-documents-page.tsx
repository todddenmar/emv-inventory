"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  FileText,
  Loader2,
  MoreHorizontal,
  Plus,
  Printer,
  Search,
  Trash2,
  Undo2,
  Ban,
  ArrowRightLeft,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  DeliveryAddressCell,
  DeliveryItemsCell,
} from "@/components/admin/delivery-table-cells";
import { SalesDocumentDialog } from "@/components/admin/sales-document-dialog";
import { TablePagination } from "@/components/admin/table-pagination";
import {
  VariantPickerButton,
  VariantSearchDialog,
} from "@/components/admin/variant-search-dialog";
import { useBranchAccess } from "@/hooks/use-branch-access";
import {
  shiftDateInput,
  startOfLocalDay,
  toDateInputValue,
} from "@/lib/dates";
import {
  getDeliveryReceiptCompany,
} from "@/lib/delivery-receipt";
import { getBranches } from "@/lib/firestore/branches";
import { getBranchInventory } from "@/lib/firestore/inventory";
import { getProducts } from "@/lib/firestore/products";
import {
  computeSalesDocumentTotals,
  convertQuotationToInvoice,
  createSalesDocument,
  getSalesDocuments,
  updateSalesDocumentStatus,
} from "@/lib/firestore/sales-documents";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  mergeVariantsWithInventory,
  type VariantWithStock,
} from "@/lib/inventory";
import { paginateItems } from "@/lib/pagination";
import { formatVariantLabel } from "@/lib/product-variants";
import {
  SALES_DOCUMENT_LABELS,
  printSalesDocument,
} from "@/lib/sales-document";
import { useAuthStore } from "@/stores/auth-store";
import type {
  Branch,
  Product,
  SalesDocument,
  SalesDocumentStatus,
  SalesDocumentType,
} from "@/types";

type Preset = "last30" | "thisMonth";

function applyPreset(preset: Preset): { fromDate: string; toDate: string } {
  const today = toDateInputValue();
  if (preset === "last30") {
    return { fromDate: shiftDateInput(today, -29), toDate: today };
  }
  const [y, m] = today.split("-").map(Number);
  return {
    fromDate: `${y}-${String(m).padStart(2, "0")}-01`,
    toDate: today,
  };
}

interface DraftLine {
  key: string;
  productId: string | null;
  variantId: string | null;
  description: string;
  sku: string | null;
  quantity: number;
  unit: string;
  unitPrice: number;
}

let lineCounter = 0;
function nextLineKey(): string {
  lineCounter += 1;
  return `line-${lineCounter}`;
}

const STATUS_LABELS: Record<SalesDocumentStatus, string> = {
  unpaid: "Unpaid",
  paid: "Paid",
  open: "Open",
  converted: "Converted",
  void: "Void",
};

function statusBadgeVariant(
  status: SalesDocumentStatus
): "default" | "secondary" | "outline" | "destructive" {
  if (status === "paid") return "default";
  if (status === "void") return "destructive";
  if (status === "converted") return "outline";
  return "secondary";
}

export function SalesDocumentsPage() {
  const { canViewAllBranches, assignedBranchId } = useBranchAccess();
  const user = useAuthStore((s) => s.user);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [catalogVariants, setCatalogVariants] = useState<VariantWithStock[]>(
    []
  );
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<SalesDocumentType>("invoice");
  const [fromDate, setFromDate] = useState(() => applyPreset("last30").fromDate);
  const [toDate, setToDate] = useState(() => applyPreset("last30").toDate);
  const [search, setSearch] = useState("");
  const [documents, setDocuments] = useState<SalesDocument[]>([]);
  const [page, setPage] = useState(1);
  const [previewDocument, setPreviewDocument] = useState<SalesDocument | null>(
    null
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create dialog
  const [formOpen, setFormOpen] = useState(false);
  const [formType, setFormType] = useState<SalesDocumentType>("invoice");
  const [formBranchId, setFormBranchId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerMobile, setCustomerMobile] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [issueDate, setIssueDate] = useState(() => toDateInputValue());
  const [secondDate, setSecondDate] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [discount, setDiscount] = useState(0);
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const defaultBranch = canViewAllBranches ? "" : assignedBranchId ?? "";

  useEffect(() => {
    Promise.all([getBranches(true), getProducts()])
      .then(([branchList, productList]) => {
        setBranches(branchList);
        setProducts(productList.filter((row) => !row.isArchived));
        const first = defaultBranch || branchList[0]?.id || "";
        if (first) setFormBranchId(first);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [defaultBranch]);

  useEffect(() => {
    if (!formBranchId) {
      setCatalogVariants([]);
      return;
    }
    getBranchInventory(formBranchId)
      .then((inv) => {
        setCatalogVariants(
          mergeVariantsWithInventory(
            products.filter((row) => !row.isArchived),
            inv
          )
        );
      })
      .catch(console.error);
  }, [formBranchId, products]);

  const loadDocuments = useCallback(async () => {
    try {
      const rows = await getSalesDocuments({ fromDate, toDate, max: 1000 });
      setDocuments(
        canViewAllBranches || !assignedBranchId
          ? rows
          : rows.filter((row) => row.branchId === assignedBranchId)
      );
    } catch (err) {
      console.error(err);
      toast.error("Failed to load documents");
      setDocuments([]);
    }
  }, [assignedBranchId, canViewAllBranches, fromDate, toDate]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  useEffect(() => {
    setPage(1);
  }, [tab, fromDate, toDate, search]);

  const counts = useMemo(
    () => ({
      invoice: documents.filter((row) => row.type === "invoice").length,
      quotation: documents.filter((row) => row.type === "quotation").length,
    }),
    [documents]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((row) => {
      if (row.type !== tab) return false;
      if (!q) return true;
      return (
        row.number.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q) ||
        row.items.some((item) => item.description.toLowerCase().includes(q))
      );
    });
  }, [documents, tab, search]);

  const {
    page: safePage,
    totalPages,
    pagedItems,
    total,
  } = useMemo(() => paginateItems(filtered, page), [filtered, page]);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const formBranch = branches.find((row) => row.id === formBranchId);
  const totals = useMemo(
    () => computeSalesDocumentTotals(lines, discount),
    [lines, discount]
  );

  const companyFor = (doc: SalesDocument | null) => {
    if (!doc) return null;
    const branch = branches.find((row) => row.id === doc.branchId);
    return getDeliveryReceiptCompany(
      branch ?? {
        name: doc.branchName,
        address: "",
        phone: null,
        deliveryReceipt: null,
      }
    );
  };

  const branchSelectLabel = (value: string | null) => {
    if (!value) return null;
    const row = branches.find((b) => b.id === value);
    return row ? `${row.name} (${row.code})` : null;
  };

  const resetForm = (type: SalesDocumentType) => {
    const today = toDateInputValue();
    setFormType(type);
    setCustomerName("");
    setCustomerMobile("");
    setCustomerAddress("");
    setIssueDate(today);
    setSecondDate(type === "quotation" ? shiftDateInput(today, 14) : "");
    setLines([]);
    setDiscount(0);
    setNotes("");
    setTerms("");
  };

  const openForm = (type: SalesDocumentType) => {
    resetForm(type);
    setFormOpen(true);
  };

  const addCatalogLine = (variant: VariantWithStock) => {
    const product = products.find((p) => p.id === variant.productId);
    const label = formatVariantLabel(variant, product?.options ?? []);
    const description =
      label === "Default"
        ? variant.productName
        : `${variant.productName} — ${label}`;
    setLines((prev) => [
      ...prev,
      {
        key: nextLineKey(),
        productId: variant.productId,
        variantId: variant.id,
        description,
        sku: variant.sku || null,
        quantity: 1,
        unit: "pcs",
        unitPrice: variant.price,
      },
    ]);
  };

  const addCustomLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: nextLineKey(),
        productId: null,
        variantId: null,
        description: "",
        sku: null,
        quantity: 1,
        unit: "pcs",
        unitPrice: 0,
      },
    ]);
  };

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, ...patch } : line))
    );
  };

  const removeLine = (key: string) => {
    setLines((prev) => prev.filter((line) => line.key !== key));
  };

  const handleCreate = async () => {
    if (!user || !formBranch) {
      toast.error("Select a branch");
      return;
    }
    if (!customerName.trim()) {
      toast.error("Enter customer name");
      return;
    }
    if (lines.length === 0) {
      toast.error("Add at least one line");
      return;
    }
    setSubmitting(true);
    try {
      await createSalesDocument({
        type: formType,
        branchId: formBranch.id,
        branchName: formBranch.name,
        customerName,
        customerMobile,
        customerAddress,
        items: lines.map((line) => ({
          productId: line.productId,
          variantId: line.variantId,
          description: line.description,
          sku: line.sku,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
        })),
        discount,
        notes,
        terms,
        issueDate: startOfLocalDay(issueDate || toDateInputValue()),
        dueDate:
          formType === "invoice" && secondDate
            ? startOfLocalDay(secondDate)
            : null,
        validUntil:
          formType === "quotation" && secondDate
            ? startOfLocalDay(secondDate)
            : null,
        createdBy: user.uid,
        createdByName: user.displayName ?? user.email,
      });
      toast.success(`${SALES_DOCUMENT_LABELS[formType]} created`);
      setFormOpen(false);
      setTab(formType);
      // Make sure the new document falls within the visible range.
      const today = toDateInputValue();
      if (toDate < today) setToDate(today);
      await loadDocuments();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to create document"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatus = async (
    row: SalesDocument,
    status: SalesDocumentStatus
  ) => {
    setBusyId(row.id);
    try {
      await updateSalesDocumentStatus(row.id, status);
      toast.success(`${row.number} marked ${STATUS_LABELS[status].toLowerCase()}`);
      await loadDocuments();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update");
    } finally {
      setBusyId(null);
    }
  };

  const handleConvert = async (row: SalesDocument) => {
    if (!user) return;
    setBusyId(row.id);
    try {
      await convertQuotationToInvoice(row, {
        uid: user.uid,
        name: user.displayName ?? user.email,
      });
      toast.success(`Invoice created from ${row.number}`);
      setTab("invoice");
      const today = toDateInputValue();
      if (toDate < today) setToDate(today);
      await loadDocuments();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to convert");
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = (row: SalesDocument) => {
    void printSalesDocument(row, companyFor(row)).catch((error) => {
      console.error(error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Printing is not available in this browser"
      );
    });
  };

  if (loading) {
    return <p className="text-muted-foreground">Loading documents…</p>;
  }

  const secondDateLabel =
    formType === "invoice" ? "Due date (optional)" : "Valid until (optional)";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Invoices and quotations</h1>
          <p className="text-muted-foreground">
            Create, save, and download invoices and quotations using each
            branch&apos;s company header.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => openForm("quotation")}>
            <Plus className="mr-1.5 h-4 w-4" />
            New quotation
          </Button>
          <Button type="button" onClick={() => openForm("invoice")}>
            <Plus className="mr-1.5 h-4 w-4" />
            New invoice
          </Button>
        </div>
      </div>

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open && (pickerOpen || submitting)) return;
          setFormOpen(open);
        }}
      >
        <DialogContent
          className="flex max-h-[92dvh] min-h-0 w-[calc(100%-1.25rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl md:max-w-4xl"
          showCloseButton={!submitting}
        >
          <DialogHeader className="shrink-0 border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>New {SALES_DOCUMENT_LABELS[formType].toLowerCase()}</DialogTitle>
            <DialogDescription>
              Saved with an automatic number. Does not change stock.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Branch (company header)</Label>
                <Select
                  value={formBranchId}
                  onValueChange={(v) => setFormBranchId(v ?? "")}
                  disabled={!canViewAllBranches}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select branch">
                      {(value) => branchSelectLabel(value as string | null)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((row) => (
                      <SelectItem key={row.id} value={row.id}>
                        {row.name} ({row.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="doc-issue-date">Date</Label>
                  <Input
                    id="doc-issue-date"
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="doc-second-date">{secondDateLabel}</Label>
                  <Input
                    id="doc-second-date"
                    type="date"
                    value={secondDate}
                    onChange={(e) => setSecondDate(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="doc-customer-name">Customer name</Label>
                <Input
                  id="doc-customer-name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer or company name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="doc-customer-mobile">Contact number</Label>
                <Input
                  id="doc-customer-mobile"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                  placeholder="Mobile or landline"
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="doc-customer-address">Address</Label>
                <Textarea
                  id="doc-customer-address"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Billing or delivery address"
                  rows={2}
                />
              </div>
            </div>

            <div className="space-y-3 rounded-lg border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-2">
                  <Label>Add from catalog</Label>
                  <VariantPickerButton
                    selectedLabel={null}
                    placeholder="Search and select product variant"
                    disabled={!formBranchId}
                    onClick={() => setPickerOpen(true)}
                  />
                </div>
                <Button type="button" variant="outline" onClick={addCustomLine}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add custom line
                </Button>
              </div>

              {lines.length > 0 ? (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-48">Description</TableHead>
                        <TableHead className="w-20">Qty</TableHead>
                        <TableHead className="w-20">Unit</TableHead>
                        <TableHead className="w-28">Unit price</TableHead>
                        <TableHead className="w-28 text-right">Amount</TableHead>
                        <TableHead className="w-10">
                          <span className="sr-only">Remove</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lines.map((line) => (
                        <TableRow key={line.key}>
                          <TableCell>
                            <Input
                              value={line.description}
                              onChange={(e) =>
                                updateLine(line.key, {
                                  description: e.target.value,
                                })
                              }
                              placeholder="Item description"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min={1}
                              value={line.quantity}
                              onChange={(e) =>
                                updateLine(line.key, {
                                  quantity: Number(e.target.value) || 0,
                                })
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              value={line.unit}
                              onChange={(e) =>
                                updateLine(line.key, { unit: e.target.value })
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={line.unitPrice}
                              onChange={(e) =>
                                updateLine(line.key, {
                                  unitPrice: Number(e.target.value) || 0,
                                })
                              }
                            />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCurrency(line.quantity * line.unitPrice)}
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeLine(line.key)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                              <span className="sr-only">Remove line</span>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No lines yet. Add catalog items or custom lines.
                </p>
              )}

              <div className="ml-auto grid w-full max-w-xs gap-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="tabular-nums">
                    {formatCurrency(totals.subtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="doc-discount" className="text-muted-foreground">
                    Discount
                  </Label>
                  <Input
                    id="doc-discount"
                    type="number"
                    min={0}
                    step="0.01"
                    className="w-32 text-right"
                    value={discount}
                    onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                  />
                </div>
                <div className="flex items-center justify-between border-t pt-2 font-semibold">
                  <span>Total</span>
                  <span className="tabular-nums">
                    {formatCurrency(totals.total)}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="doc-notes">Notes (optional)</Label>
                <Textarea
                  id="doc-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="doc-terms">Terms and conditions (optional)</Label>
                <Textarea
                  id="doc-terms"
                  value={terms}
                  onChange={(e) => setTerms(e.target.value)}
                  rows={3}
                />
              </div>
            </div>
          </div>
          <DialogFooter className="mx-0 mb-0 shrink-0 px-4 py-4 sm:px-6">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => setFormOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleCreate()}
              disabled={
                submitting ||
                lines.length === 0 ||
                !customerName.trim() ||
                !formBranchId
              }
            >
              {submitting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <FileText className="mr-2 h-4 w-4" />
              )}
              Create {SALES_DOCUMENT_LABELS[formType].toLowerCase()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
          <CardDescription>Filter by date created, number, customer, or item</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const next = applyPreset("last30");
                setFromDate(next.fromDate);
                setToDate(next.toDate);
              }}
            >
              Last 30 days
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const next = applyPreset("thisMonth");
                setFromDate(next.fromDate);
                setToDate(next.toDate);
              }}
            >
              This month
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="docs-from">From</Label>
              <Input
                id="docs-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="docs-to">To</Label>
              <Input
                id="docs-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="docs-search">Search</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="docs-search"
                  className="pl-9"
                  placeholder="Number, customer, or item…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={(v) => setTab(v as SalesDocumentType)}>
        <TabsList>
          <TabsTrigger value="invoice">Invoices ({counts.invoice})</TabsTrigger>
          <TabsTrigger value="quotation">
            Quotations ({counts.quotation})
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle>
            {tab === "invoice" ? "Invoices" : "Quotations"}
          </CardTitle>
          <CardDescription>
            {`${total} ${total === 1 ? "document" : "documents"} · newest first`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {filtered.length === 0 ? (
            <p className="text-muted-foreground">
              No {tab === "invoice" ? "invoices" : "quotations"} in this range.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Number</TableHead>
                    {canViewAllBranches ? <TableHead>Branch</TableHead> : null}
                    <TableHead>Customer</TableHead>
                    <TableHead className="w-40">Address</TableHead>
                    <TableHead className="w-40">Items</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-[1%] text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedItems.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDate(row.issueDate)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium">
                        {row.number}
                        {row.sourceQuotationId ? (
                          <p className="text-xs font-normal text-muted-foreground">
                            From quotation
                          </p>
                        ) : null}
                      </TableCell>
                      {canViewAllBranches ? (
                        <TableCell className="text-sm">{row.branchName}</TableCell>
                      ) : null}
                      <TableCell>
                        <p className="font-medium">{row.customerName}</p>
                        {row.customerMobile ? (
                          <p className="text-xs text-muted-foreground">
                            {row.customerMobile}
                          </p>
                        ) : null}
                      </TableCell>
                      <DeliveryAddressCell
                        address={row.customerAddress}
                        title={`Address — ${row.customerName}`}
                      />
                      <DeliveryItemsCell
                        lines={row.items.map(
                          (item) =>
                            `${item.description} ×${item.quantity} ${item.unit}`
                        )}
                      />
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                        {formatCurrency(row.total)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(row.status)}>
                          {STATUS_LABELS[row.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                disabled={busyId === row.id}
                              >
                                {busyId === row.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <MoreHorizontal className="h-4 w-4" />
                                )}
                                <span className="sr-only">Document actions</span>
                              </Button>
                            }
                          />
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => setPreviewDocument(row)}
                            >
                              <Eye className="h-4 w-4" />
                              View
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleDownload(row)}>
                              <Printer className="h-4 w-4" />
                              Download
                            </DropdownMenuItem>
                            {row.type === "quotation" && row.status === "open" ? (
                              <DropdownMenuItem
                                onClick={() => void handleConvert(row)}
                              >
                                <ArrowRightLeft className="h-4 w-4" />
                                Convert to invoice
                              </DropdownMenuItem>
                            ) : null}
                            {row.type === "invoice" && row.status === "unpaid" ? (
                              <DropdownMenuItem
                                onClick={() => void handleStatus(row, "paid")}
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                Mark paid
                              </DropdownMenuItem>
                            ) : null}
                            {row.type === "invoice" && row.status === "paid" ? (
                              <DropdownMenuItem
                                onClick={() => void handleStatus(row, "unpaid")}
                              >
                                <Undo2 className="h-4 w-4" />
                                Mark unpaid
                              </DropdownMenuItem>
                            ) : null}
                            {row.status === "unpaid" || row.status === "open" ? (
                              <DropdownMenuItem
                                onClick={() => void handleStatus(row, "void")}
                              >
                                <Ban className="h-4 w-4" />
                                Void
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {total > 0 ? (
            <TablePagination
              page={safePage}
              totalPages={totalPages}
              total={total}
              onPageChange={setPage}
            />
          ) : null}
        </CardContent>
      </Card>

      <SalesDocumentDialog
        document={previewDocument}
        company={companyFor(previewDocument)}
        open={previewDocument != null}
        onOpenChange={(open) => {
          if (!open) setPreviewDocument(null);
        }}
      />

      <VariantSearchDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        variants={catalogVariants}
        products={products}
        title="Add item from catalog"
        stockLabel={(stock) => `Stock ${stock}`}
        emptyMessage="No variants match your search."
        onSelect={addCatalogLine}
      />
    </div>
  );
}
