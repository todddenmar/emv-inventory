"use client";

import { useEffect, useMemo, useState } from "react";
import { History, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TablePagination } from "@/components/admin/table-pagination";
import { SaleInvoiceButton } from "@/components/admin/sale-invoice-dialog";
import {
  getProductInventoryLogs,
  inventoryLogLinksToSale,
  inventoryLogReasonLabel,
} from "@/lib/firestore/inventory-logs";
import { formatDate } from "@/lib/format";
import { paginateItems } from "@/lib/pagination";
import type { InventoryLog } from "@/types";

export interface ProductAdjustmentHistoryTarget {
  productId: string;
  variantId?: string | null;
  productName: string;
  branchId?: string | null;
  branchName?: string | null;
  fromDate: string;
  toDate: string;
}

type RangeMode = "day" | "range";

export function ProductAdjustmentHistoryDialog({
  target,
  open,
  onOpenChange,
}: {
  target: ProductAdjustmentHistoryTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && target ? (
        <ProductAdjustmentHistoryDialogContent
          key={`${target.productId}-${target.variantId ?? target.productName}-${target.branchId ?? "all"}-${target.fromDate}-${target.toDate}`}
          target={target}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function ProductAdjustmentHistoryDialogContent({
  target,
  onOpenChange,
}: {
  target: ProductAdjustmentHistoryTarget;
  onOpenChange: (open: boolean) => void;
}) {
  const initialFrom = target.fromDate.trim();
  const initialTo = (target.toDate || target.fromDate).trim();
  const [logs, setLogs] = useState<InventoryLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState<RangeMode>(
    initialFrom && initialTo && initialFrom !== initialTo ? "range" : "day"
  );
  const [fromDate, setFromDate] = useState(initialFrom);
  const [toDate, setToDate] = useState(initialTo);

  const datesReady =
    Boolean(fromDate) && (mode === "day" || Boolean(toDate));
  const effectiveFrom = fromDate;
  const effectiveTo = mode === "day" ? fromDate : toDate;

  useEffect(() => {
    if (!datesReady) {
      setLogs([]);
      setError(null);
      setLoading(false);
      return;
    }
    if (mode === "range" && effectiveFrom > effectiveTo) {
      setError("Start date must be on or before end date");
      setLogs([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPage(1);
    getProductInventoryLogs({
      productId: target.productId,
      variantId: target.variantId,
      productName: target.productName,
      branchId: target.branchId,
      fromDate: effectiveFrom,
      toDate: effectiveTo,
      max: 2000,
    })
      .then((rows) => {
        if (!cancelled) setLogs(rows);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) {
          setLogs([]);
          setError("Failed to load adjustments for this variant.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [target, mode, datesReady, effectiveFrom, effectiveTo]);

  const {
    page: safePage,
    totalPages,
    pagedItems,
    total,
  } = useMemo(() => paginateItems(logs, page), [logs, page]);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const subtitle = [
    target.productName,
    target.branchName ?? (target.branchId ? target.branchId : "All branches"),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <DialogContent className="flex max-h-[92dvh] min-h-0 w-[calc(100%-1.25rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl md:max-w-4xl">
      <DialogHeader className="shrink-0 border-b px-4 py-4 pr-12 sm:px-6">
        <DialogTitle className="flex items-center gap-2">
          <History className="h-4 w-4" />
          Variant adjustments
        </DialogTitle>
        <DialogDescription>
          {subtitle || "Stock changes for this variant"}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2">
            <Label>Mode</Label>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={mode === "day" ? "default" : "outline"}
                onClick={() => {
                  setMode("day");
                  setToDate(fromDate);
                }}
              >
                Single day
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === "range" ? "default" : "outline"}
                onClick={() => setMode("range")}
              >
                Date range
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="product-history-from">
              {mode === "day" ? "Date" : "From"}
            </Label>
            <Input
              id="product-history-from"
              type="date"
              value={fromDate}
              onChange={(e) => {
                const next = e.target.value;
                setFromDate(next);
                if (mode === "day") setToDate(next);
              }}
              className="w-full sm:w-44"
            />
          </div>
          {mode === "range" ? (
            <div className="space-y-2">
              <Label htmlFor="product-history-to">To</Label>
              <Input
                id="product-history-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full sm:w-44"
              />
            </div>
          ) : null}
        </div>

        {!datesReady ? (
          <p className="text-sm text-muted-foreground">
            Choose a date or a date range to load adjustments.
          </p>
        ) : loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading adjustments…
          </p>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : logs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No adjustments found for this variant in the selected date
            {mode === "range" ? " range" : ""}.
          </p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {`${total} ${total === 1 ? "entry" : "entries"} · newest first`}
            </p>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Activity</TableHead>
                    <TableHead>Adjusted by</TableHead>
                    <TableHead className="text-right">Change</TableHead>
                    <TableHead className="text-right">Available</TableHead>
                    <TableHead className="w-12">
                      <span className="sr-only">Invoice</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedItems.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDate(log.createdAt)}
                      </TableCell>
                      <TableCell className="text-sm">
                        {log.branchName ?? log.branchId}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="outline" className="text-xs">
                              {inventoryLogReasonLabel(log.reason)}
                            </Badge>
                            {log.undoneAt ? (
                              <Badge variant="secondary" className="text-xs">
                                Undone
                              </Badge>
                            ) : null}
                          </div>
                          {log.referenceLabel ? (
                            <p className="text-xs text-muted-foreground">
                              {log.referenceLabel}
                            </p>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {log.performedByName ?? "Staff"}
                      </TableCell>
                      <TableCell
                        className={`text-right font-medium tabular-nums ${
                          log.undoneAt
                            ? "text-muted-foreground line-through"
                            : log.delta > 0
                              ? "text-green-600"
                              : log.delta < 0
                                ? "text-red-600"
                                : ""
                        }`}
                      >
                        {log.delta > 0 ? "+" : ""}
                        {log.delta}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums text-muted-foreground">
                        {log.previousStock} → {log.newStock}
                      </TableCell>
                      <TableCell className="text-right">
                        {inventoryLogLinksToSale(log.reason) &&
                        log.referenceId ? (
                          <SaleInvoiceButton saleId={log.referenceId} />
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {total > 0 ? (
              <TablePagination
                page={safePage}
                totalPages={totalPages}
                total={total}
                onPageChange={setPage}
              />
            ) : null}
          </div>
        )}
      </div>
      <DialogFooter className="mx-0 mb-0 shrink-0 px-4 py-4 sm:px-6">
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
        >
          Close
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
