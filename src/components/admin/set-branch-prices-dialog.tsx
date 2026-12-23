"use client";

import { useEffect, useMemo, useState } from "react";
import { Store } from "lucide-react";
import { toast } from "sonner";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCurrency } from "@/lib/format";
import { formatVariantLabel } from "@/lib/product-variants";
import { normalizeRetailPrice } from "@/lib/product-pricing";
import { moneyInputText, parseMoneyInput } from "@/lib/pos-payments";
import type { BranchPriceOverrides } from "@/components/admin/product-variants-editor";
import type { Branch, ProductOption, ProductVariant } from "@/types";


type PriceDraft = {
  cash: string;
  retail: string;
};

type BranchDrafts = Record<string, Record<string, PriceDraft>>;

export type BranchPriceChange = {
  branchId: string;
  variantId: string;
  cashPrice?: number | null;
  retailPrice?: number | null;
};

function isMoneyDraft(raw: string): boolean {
  return raw === "" || /^\d*\.?\d*$/.test(raw);
}

function draftText(value: number | null | undefined): string {
  return value == null ? "" : moneyInputText(value);
}

function parseBranchPrice(raw: string): number | null {
  if (raw.trim() === "") return null;
  return normalizeRetailPrice(parseMoneyInput(raw));
}

function samePrice(left: number | null, right: number | null): boolean {
  return left === right;
}

function priceLabel(value: number | null, fallback: number | null): string {
  if (value != null) return formatCurrency(value);
  if (fallback != null) return `Default ${formatCurrency(fallback)}`;
  return "Default (none)";
}

function buildDrafts(
  branches: Branch[],
  variants: ProductVariant[],
  branchPrices: BranchPriceOverrides
): BranchDrafts {
  const drafts: BranchDrafts = {};
  for (const branch of branches) {
    const byVariant: Record<string, PriceDraft> = {};
    for (const variant of variants) {
      const override = branchPrices[branch.id]?.[variant.id];
      byVariant[variant.id] = {
        cash: draftText(override?.cashPrice),
        retail: draftText(override?.retailPrice),
      };
    }
    drafts[branch.id] = byVariant;
  }
  return drafts;
}

function collectChanges(
  branches: Branch[],
  variants: ProductVariant[],
  branchPrices: BranchPriceOverrides,
  drafts: BranchDrafts
): BranchPriceChange[] {
  const changes: BranchPriceChange[] = [];
  for (const branch of branches) {
    for (const variant of variants) {
      if (variant.isArchived) continue;
      const draft = drafts[branch.id]?.[variant.id];
      if (!draft) continue;
      const current = branchPrices[branch.id]?.[variant.id];
      const nextCash = parseBranchPrice(draft.cash);
      const nextRetail = parseBranchPrice(draft.retail);
      const cashChanged = !samePrice(current?.cashPrice ?? null, nextCash);
      const retailChanged = !samePrice(current?.retailPrice ?? null, nextRetail);
      if (!cashChanged && !retailChanged) continue;
      changes.push({
        branchId: branch.id,
        variantId: variant.id,
        ...(cashChanged ? { cashPrice: nextCash } : {}),
        ...(retailChanged ? { retailPrice: nextRetail } : {}),
      });
    }
  }
  return changes;
}

export function SetBranchPricesDialog({
  branches,
  variants,
  options,
  branchPrices,
  disabled,
  onConfirm,
}: {
  branches: Branch[];
  variants: ProductVariant[];
  options: ProductOption[];
  branchPrices: BranchPriceOverrides;
  disabled?: boolean;
  onConfirm: (changes: BranchPriceChange[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [activeBranchId, setActiveBranchId] = useState(branches[0]?.id ?? "");
  const [drafts, setDrafts] = useState<BranchDrafts>({});

  const editableVariants = useMemo(
    () => variants.filter((variant) => !variant.isArchived),
    [variants]
  );

  const changes = useMemo(
    () => collectChanges(branches, variants, branchPrices, drafts),
    [branches, variants, branchPrices, drafts]
  );

  const reset = () => {
    setStep("edit");
    setActiveBranchId(branches[0]?.id ?? "");
    setDrafts(buildDrafts(branches, variants, branchPrices));
  };

  useEffect(() => {
    if (!open) return;
    reset();
    // Reset from the latest saved form values whenever the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const updateDraft = (
    branchId: string,
    variantId: string,
    field: keyof PriceDraft,
    value: string
  ) => {
    if (!isMoneyDraft(value)) return;
    setDrafts((prev) => ({
      ...prev,
      [branchId]: {
        ...(prev[branchId] ?? {}),
        [variantId]: {
          cash: prev[branchId]?.[variantId]?.cash ?? "",
          retail: prev[branchId]?.[variantId]?.retail ?? "",
          [field]: value,
        },
      },
    }));
  };

  const confirm = () => {
    if (changes.length === 0) return;
    onConfirm(changes);
    toast.success(
      `Branch prices updated for ${changes.length} change${changes.length === 1 ? "" : "s"}. Save the product to keep them.`
    );
    setOpen(false);
  };

  const changesByBranch = branches
    .map((branch) => ({
      branch,
      rows: changes.filter((change) => change.branchId === branch.id),
    }))
    .filter((group) => group.rows.length > 0);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-9 w-full sm:w-auto"
        disabled={disabled || branches.length === 0}
        onClick={() => setOpen(true)}
      >
        <Store className="size-4" />
        Set prices by branch
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setStep("edit");
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-hidden sm:max-w-3xl">
          <form
            className="flex max-h-[min(80vh,42rem)] flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (step === "edit") {
                if (changes.length === 0) {
                  toast.error("Change at least one branch price to continue");
                  return;
                }
                setStep("review");
                return;
              }
              confirm();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {step === "review" ? "Review branch prices" : "Set prices by branch"}
              </DialogTitle>
              <DialogDescription>
                {step === "review"
                  ? "Check each branch before confirming. These prices stay on the product form until you save."
                  : "Each tab is one selected branch. Leave a field empty to use the default price. Wholesale stays on the catalog."}
              </DialogDescription>
            </DialogHeader>

            {step === "edit" ? (
              <Tabs
                value={activeBranchId}
                onValueChange={(value) => {
                  if (typeof value === "string") setActiveBranchId(value);
                }}
                className="min-h-0 flex-1"
              >
                <TabsList className="h-auto w-full max-w-full flex-wrap justify-start">
                  {branches.map((branch) => (
                    <TabsTrigger
                      key={branch.id}
                      value={branch.id}
                      className="flex-none px-2.5"
                    >
                      {branch.name}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {branches.map((branch) => (
                  <TabsContent
                    key={branch.id}
                    value={branch.id}
                    className="mt-3 min-h-0"
                  >
                    <div className="max-h-[min(48vh,26rem)] overflow-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Variant</TableHead>
                            <TableHead className="w-[9.5rem]">Cash</TableHead>
                            <TableHead className="w-[9.5rem]">Retail</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {editableVariants.map((variant) => {
                            const draft = drafts[branch.id]?.[variant.id];
                            const label = formatVariantLabel(variant, options);
                            return (
                              <TableRow key={variant.id}>
                                <TableCell className="align-top">
                                  <p className="font-medium">{label}</p>
                                  <p className="text-xs text-muted-foreground">
                                    Default cash {formatCurrency(variant.price)}
                                    {" · "}
                                    Retail{" "}
                                    {variant.retailPrice != null
                                      ? formatCurrency(variant.retailPrice)
                                      : "none"}
                                  </p>
                                </TableCell>
                                <TableCell>
                                  <Label
                                    className="sr-only"
                                    htmlFor={`${branch.id}-${variant.id}-cash`}
                                  >
                                    Cash for {label} at {branch.name}
                                  </Label>
                                  <Input
                                    id={`${branch.id}-${variant.id}-cash`}
                                    inputMode="decimal"
                                    placeholder={`Default ${formatCurrency(variant.price)}`}
                                    value={draft?.cash ?? ""}
                                    className="h-9 tabular-nums"
                                    onChange={(event) =>
                                      updateDraft(
                                        branch.id,
                                        variant.id,
                                        "cash",
                                        event.target.value
                                      )
                                    }
                                  />
                                </TableCell>
                                <TableCell>
                                  <Label
                                    className="sr-only"
                                    htmlFor={`${branch.id}-${variant.id}-retail`}
                                  >
                                    Retail for {label} at {branch.name}
                                  </Label>
                                  <Input
                                    id={`${branch.id}-${variant.id}-retail`}
                                    inputMode="decimal"
                                    placeholder={
                                      variant.retailPrice != null
                                        ? `Default ${formatCurrency(variant.retailPrice)}`
                                        : "Default (none)"
                                    }
                                    value={draft?.retail ?? ""}
                                    className="h-9 tabular-nums"
                                    onChange={(event) =>
                                      updateDraft(
                                        branch.id,
                                        variant.id,
                                        "retail",
                                        event.target.value
                                      )
                                    }
                                  />
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            ) : (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
                {changesByBranch.map(({ branch, rows }) => (
                  <section
                    key={branch.id}
                    className="rounded-md border bg-muted/30 p-3"
                  >
                    <h3 className="font-medium">{branch.name}</h3>
                    <ul className="mt-2 space-y-2">
                      {rows.map((change) => {
                        const variant = variants.find(
                          (item) => item.id === change.variantId
                        );
                        if (!variant) return null;
                        const current = branchPrices[branch.id]?.[variant.id];
                        return (
                          <li key={change.variantId} className="text-sm">
                            <p className="font-medium">
                              {formatVariantLabel(variant, options)}
                            </p>
                            {change.cashPrice !== undefined ? (
                              <p className="text-muted-foreground">
                                Cash{" "}
                                {priceLabel(
                                  current?.cashPrice ?? null,
                                  variant.price
                                )}{" "}
                                → {priceLabel(change.cashPrice, variant.price)}
                              </p>
                            ) : null}
                            {change.retailPrice !== undefined ? (
                              <p className="text-muted-foreground">
                                Retail{" "}
                                {priceLabel(
                                  current?.retailPrice ?? null,
                                  variant.retailPrice
                                )}{" "}
                                →{" "}
                                {priceLabel(
                                  change.retailPrice,
                                  variant.retailPrice
                                )}
                              </p>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            )}

            <DialogFooter>
              {step === "review" ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep("edit")}
                >
                  Back
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
              )}
              <Button type="submit" disabled={step === "review" && changes.length === 0}>
                {step === "review"
                  ? `Confirm ${changes.length} change${changes.length === 1 ? "" : "s"}`
                  : "Review changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
