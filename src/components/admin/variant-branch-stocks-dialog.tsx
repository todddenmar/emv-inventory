"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Warehouse } from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getBranches } from "@/lib/firestore/branches";
import { getInventoryForProduct } from "@/lib/firestore/inventory";
import { isVariantSelling } from "@/lib/inventory";
import { defaultVariantId } from "@/lib/product-variants";
import { cn } from "@/lib/utils";
import type { Branch, BranchInventory, ProductVariant } from "@/types";

interface VariantBranchStocksDialogProps {
  productId: string;
  variant: ProductVariant | null;
  variantLabel: string;
  variantCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface BranchStockRow {
  branchId: string;
  branchName: string;
  inactive: boolean;
  stock: number;
  assigned: boolean;
}

function inventoryForBranchVariant(
  inventory: BranchInventory[],
  branchId: string,
  productId: string,
  variant: ProductVariant,
  variantCount: number
): BranchInventory | undefined {
  const branchRows = inventory.filter((row) => row.branchId === branchId);
  const direct = branchRows.find((row) => row.variantId === variant.id);
  if (direct) return direct;

  const canUseLegacy =
    variant.id === defaultVariantId(productId) || variantCount === 1;
  if (!canUseLegacy) return undefined;

  return branchRows.find(
    (row) =>
      row.variantId === defaultVariantId(productId) ||
      row.id.endsWith(`_${productId}`)
  );
}

export function VariantBranchStocksDialog({
  productId,
  variant,
  variantLabel,
  variantCount,
  open,
  onOpenChange,
}: VariantBranchStocksDialogProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [inventory, setInventory] = useState<BranchInventory[]>([]);

  useEffect(() => {
    if (!open || !variant) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([getBranches(false), getInventoryForProduct(productId)])
      .then(([branchList, rows]) => {
        if (cancelled) return;
        setBranches(branchList);
        setInventory(rows);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) {
          setBranches([]);
          setInventory([]);
          setError("Failed to load branch stocks.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, productId, variant]);

  const rows = useMemo(() => {
    if (!variant) return [];

    const branchById = new Map(branches.map((branch) => [branch.id, branch]));
    const branchIds = new Set(branches.map((branch) => branch.id));
    for (const row of inventory) {
      if (row.variantId === variant.id) branchIds.add(row.branchId);
    }

    const next: BranchStockRow[] = [];
    for (const branchId of branchIds) {
      const branch = branchById.get(branchId);
      const entry = inventoryForBranchVariant(
        inventory,
        branchId,
        productId,
        variant,
        variantCount
      );
      next.push({
        branchId,
        branchName: branch?.name ?? branchId,
        inactive: branch ? !branch.isActive : false,
        stock: entry?.stock ?? 0,
        assigned: isVariantSelling(entry),
      });
    }

    return next.sort((a, b) => a.branchName.localeCompare(b.branchName));
  }, [branches, inventory, productId, variant, variantCount]);

  const assignedTotal = rows.reduce(
    (sum, row) => sum + (row.assigned ? row.stock : 0),
    0
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] min-h-0 w-[calc(100%-1.25rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-12 sm:px-6">
          <DialogTitle className="flex items-center gap-2">
            <Warehouse className="h-4 w-4" />
            Stocks per branch
          </DialogTitle>
          <DialogDescription>
            {variantLabel || "Current stock for this variant"}
            {variant?.sku ? ` · ${variant.sku}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading branch stocks…
            </p>
          ) : error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No branches found.
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {assignedTotal} on hand across assigned branches
              </p>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Branch</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Stock</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.branchId}>
                        <TableCell className="font-medium">
                          <div className="space-y-1">
                            <span>{row.branchName}</span>
                            {row.inactive ? (
                              <Badge variant="secondary" className="text-xs">
                                Inactive
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={row.assigned ? "secondary" : "outline"}
                            className={cn(
                              "text-xs",
                              !row.assigned && "text-muted-foreground"
                            )}
                          >
                            {row.assigned ? "Assigned" : "Not assigned"}
                          </Badge>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right tabular-nums",
                            (!row.assigned || row.stock <= 0) &&
                              "text-muted-foreground"
                          )}
                        >
                          {row.stock}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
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
    </Dialog>
  );
}
