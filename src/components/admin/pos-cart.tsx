"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2, Minus, Plus, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { paymentAccountTypeLabel } from "@/lib/firestore/payment-accounts";
import {
  clampVoucherAppliedAmount,
  computeVoucherAppliedAmount,
  parseVoucherDiscountType,
  voucherOwnerLabel,
} from "@/lib/firestore/vouchers";
import {
  POS_TENDER_METHODS as PAYMENT_TENDER_METHODS,
  POS_PAYMENT_KINDS,
  accountTypeForTender,
  cartLineNeedsPayment,
  createItemPaymentLine,
  formatPaymentLineNote,
  itemPaymentsCoverLineTotal,
  moneyInputText,
  parseMoneyInput,
  paymentKindLabel,
  paymentRemaining,
  roundMoney,
  sanitizePaymentGroups,
  sumCheckoutPaymentAmounts,
  tenderMethodLabel as paymentTenderMethodLabel,
  tenderNeedsPaymentAccount,
  isPosTenderMethod as isPaymentTenderMethod,
  type PosCheckoutPaymentGroup,
  type PosCheckoutPaymentLine,
} from "@/lib/pos-payments";
import { paymentMethodName } from "@/lib/payment-methods";
import {
  isNonRevenueCustomerType,
  parsePosCustomerType,
  posCustomerTypeLabel,
  requiresPosCustomerDetails,
  requiresPosCustomerName,
} from "@/lib/pos-customer-type";
import type {
  PaymentAccount,
  PaymentMethod,
  PosCustomerType,
  PosPaymentKind,
  PosPaymentMethod,
  PosSaleChannel,
  PosSaleCustomer,
  PosTenderMethod,
  Voucher,
} from "@/types";

export interface PosCartLine {
  productId: string;
  variantId: string;
  productName: string;
  variantLabel: string;
  cashPrice: number;
  /** Catalog or POS-entered retail. Null until set. */
  retailPrice: number | null;
  /** Whether retail came from the product catalog (vs entered this sale). */
  retailFromCatalog: boolean;
  /** Suggested wholesale from catalog; null when unset. */
  wholesalePrice?: number | null;
  unitPrice: number;
  quantity: number;
  maxStock: number;
  /** True when this line was added as a category freebie (₱0). */
  isFreebie?: boolean;
  /** Category ids whose freebie rules produced this line. */
  freebieSourceCategoryIds?: string[];
  /** Active price promotion applied when the line was added. */
  promotionId?: string | null;
  promotionName?: string | null;
  /** Catalog cash before promotion (for strikethrough display). */
  baseCashPrice?: number | null;
  /** Shop: cash vs retail for this line. */
  priceList: PosPaymentMethod;
  /** Split tenders covering this line's total. */
  payments: PosCheckoutPaymentLine[];
}

export type PosCustomerDraft = {
  name: string;
  mobile: string;
  email: string;
  address: string;
};

export const emptyPosCustomerDraft = (): PosCustomerDraft => ({
  name: "",
  mobile: "",
  email: "",
  address: "",
});

export function normalizePosCustomer(
  draft: PosCustomerDraft
): PosSaleCustomer | null {
  const name = draft.name.trim() || null;
  const mobile = draft.mobile.trim() || null;
  const email = draft.email.trim() || null;
  const address = draft.address.trim() || null;
  if (!name && !mobile && !email && !address) return null;
  return { name, mobile, email, address };
}

export type PosCheckoutStep = "details" | "review";

export function customerTypeLabel(type: PosCustomerType): string {
  return posCustomerTypeLabel(type);
}

export function tenderMethodLabel(method: PosTenderMethod): string {
  return paymentTenderMethodLabel(method);
}

export const POS_TENDER_METHODS = PAYMENT_TENDER_METHODS;

export function isPosTenderMethod(value: unknown): value is PosTenderMethod {
  return isPaymentTenderMethod(value);
}

function lineLabel(line: PosCartLine): string | null {
  return line.variantLabel && line.variantLabel !== "Default"
    ? line.variantLabel
    : null;
}

function usePrefersDrawer() {
  const [prefersDrawer, setPrefersDrawer] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(
      "(max-width: 1023px), ((hover: none) and (pointer: coarse))"
    );
    const sync = () => setPrefersDrawer(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return prefersDrawer;
}

function priceListCardClass(selected: boolean) {
  return cn(
    "appearance-none rounded-md border-2 bg-transparent px-2.5 py-2 text-left text-foreground transition-colors",
    selected ? "border-foreground" : "border-border"
  );
}

function PaymentEditorShell({
  prefersDrawer,
  open,
  title,
  description,
  children,
  footer,
  onOpenChange,
}: {
  prefersDrawer: boolean;
  open: boolean;
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
  onOpenChange: (open: boolean) => void;
}) {
  if (prefersDrawer) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-none"
        >
          <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-border" />
          <SheetHeader className="border-b px-4 py-3 text-left">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {children}
          </div>
          <SheetFooter className="flex-row justify-end gap-2 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {footer}
          </SheetFooter>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CheckoutPaymentRows({
  payments,
  charging,
  paymentAccounts,
  methodLabel,
  onEdit,
  onRemove,
}: {
  payments: PosCheckoutPaymentLine[];
  charging: boolean;
  paymentAccounts: PaymentAccount[];
  methodLabel: (key: string) => string;
  onEdit: (pay: PosCheckoutPaymentLine) => void;
  onRemove?: (payId: string) => void;
}) {
  if (payments.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No payments yet — click Add.
      </p>
    );
  }

  return (
    <ul className="space-y-1.5">
      {payments.map((pay) => {
        const account =
          tenderNeedsPaymentAccount(pay.tenderMethod) && pay.paymentAccountId
            ? paymentAccounts.find((a) => a.id === pay.paymentAccountId)
            : null;
        return (
          <li key={pay.id} className="flex items-stretch gap-1">
            <button
              type="button"
              disabled={charging}
              onClick={() => onEdit(pay)}
              className="min-w-0 flex-1 rounded-md border px-2.5 py-2 text-left transition-colors hover:bg-muted/40 disabled:opacity-50"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {methodLabel(pay.tenderMethod)}
                    {account ? ` · ${account.provider}` : ""}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatPaymentLineNote(pay) ?? paymentKindLabel(pay.kind)}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums">
                  {formatCurrency(pay.amount)}
                </p>
              </div>
            </button>
            {onRemove && payments.length > 1 ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={charging}
                className="shrink-0 self-center"
                aria-label="Remove payment"
                onClick={() => onRemove(pay.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function cartTotals(
  lines: PosCartLine[],
  appliedVoucher: Voucher | null,
  voucherAppliedOverride: number | null = null
): { itemCount: number; subtotal: number; voucherApplied: number; amountDue: number; voucherMax: number } {
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce(
    (sum, line) => sum + line.unitPrice * line.quantity,
    0
  );
  const voucherMax = computeVoucherAppliedAmount(appliedVoucher, subtotal);
  const voucherApplied = clampVoucherAppliedAmount(
    appliedVoucher,
    subtotal,
    voucherAppliedOverride
  );
  return {
    itemCount,
    subtotal,
    voucherApplied,
    voucherMax,
    amountDue: Math.max(0, subtotal - voucherApplied),
  };
}

interface PosCartPanelProps {
  lines: PosCartLine[];
  charging: boolean;
  saleChannel?: PosSaleChannel;
  onIncrement: (variantId: string) => void;
  onDecrement: (variantId: string) => void;
  onQuantityChange?: (variantId: string, quantity: number) => void;
  onRemove: (variantId: string, isFreebie?: boolean) => void;
  onClear: () => void;
  onContinue: () => void;
  /** When set, shows a close control aligned with Clear (e.g. mobile cart drawer). */
  onClose?: () => void;
  className?: string;
}

export function PosCartPanel({
  lines,
  charging,
  saleChannel = "shop",
  onIncrement,
  onDecrement,
  onQuantityChange,
  onRemove,
  onClear,
  onContinue,
  onClose,
  className,
}: PosCartPanelProps) {
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const isWholesale = saleChannel === "wholesale";
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>(
    {}
  );
  const subtotal = lines.reduce(
    (sum, line) =>
      sum +
      (isWholesale || line.isFreebie
        ? line.unitPrice
        : line.cashPrice) *
        line.quantity,
    0
  );

  const commitQuantity = (variantId: string, raw: string, maxStock: number) => {
    if (!onQuantityChange) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 1) {
      onQuantityChange(variantId, 1);
    } else {
      onQuantityChange(variantId, Math.min(Math.floor(parsed), maxStock));
    }
    setQuantityDrafts((prev) => {
      const next = { ...prev };
      delete next[variantId];
      return next;
    });
  };

  return (
    <div className={`flex h-full min-h-0 flex-col bg-background ${className ?? ""}`}>
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Current sale</h2>
          <p className="text-sm text-muted-foreground">
            {itemCount === 0
              ? "No items"
              : `${itemCount} item${itemCount === 1 ? "" : "s"}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {lines.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={onClear}
              disabled={charging}
            >
              Clear
            </Button>
          ) : null}
          {onClose ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-8 w-8"
              onClick={onClose}
              aria-label="Close cart"
            >
              <X className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {lines.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            Tap products to add them to the sale.
          </p>
        ) : (
          <ul className="divide-y">
            {lines.map((line) => {
              const label = lineLabel(line);
              const isFreebie = Boolean(line.isFreebie);
              return (
                <li
                  key={`${isFreebie ? "free" : "paid"}-${line.variantId}`}
                  className="flex gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{line.productName}</p>
                      {isFreebie ? (
                        <Badge
                          variant="secondary"
                          className="shrink-0 text-[10px]"
                        >
                          Freebie
                        </Badge>
                      ) : null}
                      {!isFreebie && line.promotionName ? (
                        <Badge
                          variant="outline"
                          className="max-w-[10rem] shrink-0 truncate text-[10px] text-amber-700"
                          title={line.promotionName}
                        >
                          {line.promotionName}
                        </Badge>
                      ) : null}
                    </div>
                    {label ? (
                      <p className="truncate text-sm text-muted-foreground">
                        {label}
                      </p>
                    ) : null}
                    <p className="mt-1 text-sm tabular-nums text-muted-foreground">
                      {isFreebie ? (
                        "Free"
                      ) : isWholesale ? (
                        <>
                          {formatCurrency(line.unitPrice)}
                          <span className="text-muted-foreground/80">
                            {" "}
                            unit
                          </span>
                        </>
                      ) : (
                        <>
                          {line.baseCashPrice != null &&
                          line.baseCashPrice !== line.cashPrice ? (
                            <span className="mr-1.5 line-through opacity-60">
                              {formatCurrency(line.baseCashPrice)}
                            </span>
                          ) : null}
                          <span
                            className={
                              line.promotionName
                                ? "font-medium text-amber-800"
                                : undefined
                            }
                          >
                            {formatCurrency(line.cashPrice)}
                          </span>
                          <span className="text-muted-foreground/80">
                            {" "}
                            cash
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        disabled={
                          charging || isFreebie || line.quantity <= 1
                        }
                        onClick={() => {
                          setQuantityDrafts((prev) => {
                            if (!(line.variantId in prev)) return prev;
                            const next = { ...prev };
                            delete next[line.variantId];
                            return next;
                          });
                          onDecrement(line.variantId);
                        }}
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>
                      {isWholesale && !isFreebie && onQuantityChange ? (
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={line.maxStock}
                          step={1}
                          disabled={charging}
                          className="h-8 w-16 px-1 text-center text-sm font-semibold tabular-nums"
                          aria-label={`Quantity for ${line.productName}`}
                          value={
                            quantityDrafts[line.variantId] ??
                            String(line.quantity)
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            setQuantityDrafts((prev) => ({
                              ...prev,
                              [line.variantId]: raw,
                            }));
                            if (raw === "") return;
                            const parsed = Number(raw);
                            if (
                              Number.isFinite(parsed) &&
                              parsed >= 1 &&
                              Number.isInteger(parsed)
                            ) {
                              onQuantityChange(
                                line.variantId,
                                Math.min(parsed, line.maxStock)
                              );
                            }
                          }}
                          onBlur={() =>
                            commitQuantity(
                              line.variantId,
                              quantityDrafts[line.variantId] ??
                                String(line.quantity),
                              line.maxStock
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                        />
                      ) : (
                        <span className="min-w-8 text-center text-sm font-semibold tabular-nums">
                          {line.quantity}
                        </span>
                      )}
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        disabled={
                          charging ||
                          isFreebie ||
                          line.quantity >= line.maxStock
                        }
                        onClick={() => {
                          setQuantityDrafts((prev) => {
                            if (!(line.variantId in prev)) return prev;
                            const next = { ...prev };
                            delete next[line.variantId];
                            return next;
                          });
                          onIncrement(line.variantId);
                        }}
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={charging}
                        onClick={() =>
                          onRemove(line.variantId, isFreebie)
                        }
                        aria-label="Remove line"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                    {isWholesale && !isFreebie ? (
                      <p className="text-[11px] text-muted-foreground">
                        Max {line.maxStock}
                      </p>
                    ) : null}
                    <p className="text-sm font-semibold tabular-nums">
                      {formatCurrency(
                        isFreebie
                          ? 0
                          : (isWholesale ? line.unitPrice : line.cashPrice) *
                              line.quantity
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="text-2xl font-bold tabular-nums">
            {formatCurrency(subtotal)}
          </span>
        </div>
        <Button
          type="button"
          className="h-12 w-full text-base"
          disabled={charging || lines.length === 0}
          onClick={onContinue}
        >
          Continue to checkout
        </Button>
      </div>
    </div>
  );
}

interface PosCheckoutDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  layout?: "dialog" | "page";
  onBack?: () => void;
  step: PosCheckoutStep;
  onStepChange: (step: PosCheckoutStep) => void;
  lines: PosCartLine[];
  branchName: string;
  saleChannel?: PosSaleChannel;
  paymentAccounts: PaymentAccount[];
  tenderMethods?: PaymentMethod[];
  customerType: PosCustomerType;
  isDelivery: boolean;
  customer: PosCustomerDraft;
  appliedVoucher: Voucher | null;
  voucherAppliedOverride: number | null;
  voucherCodeInput: string;
  charging: boolean;
  onLineChange: (
    variantId: string,
    patch: Partial<
      Pick<
        PosCartLine,
        "priceList" | "payments" | "unitPrice" | "retailPrice"
      >
    >
  ) => void;
  onCustomerTypeChange: (type: PosCustomerType) => void;
  onIsDeliveryChange: (isDelivery: boolean) => void;
  onApplyVoucherId: (voucherId: string | null) => void;
  onVoucherAppliedOverrideChange: (amount: number | null) => void;
  onVoucherCodeInputChange: (code: string) => void;
  onApplyVoucherCode: () => void;
  onCustomerChange: (patch: Partial<PosCustomerDraft>) => void;
  onRetailPriceChange: (variantId: string, retailPrice: number | null) => void;
  onUnitPriceChange?: (variantId: string, unitPrice: number) => void;
  onConfirmCharge: (options?: { allowUnequalPayments?: boolean }) => void;
  paymentGroups?: PosCheckoutPaymentGroup[];
  onPaymentGroupsChange?: (groups: PosCheckoutPaymentGroup[]) => void;
}

export function PosCheckoutDialog({
  open = true,
  onOpenChange,
  layout = "dialog",
  onBack,
  step,
  onStepChange,
  lines,
  branchName,
  saleChannel = "shop",
  paymentAccounts,
  tenderMethods,
  customerType,
  isDelivery,
  customer,
  appliedVoucher,
  voucherAppliedOverride,
  voucherCodeInput,
  charging,
  onLineChange,
  onCustomerTypeChange,
  onIsDeliveryChange,
  onApplyVoucherId,
  onVoucherAppliedOverrideChange,
  onVoucherCodeInputChange,
  onApplyVoucherCode,
  onCustomerChange,
  onRetailPriceChange,
  onUnitPriceChange,
  onConfirmCharge,
  paymentGroups: paymentGroupsProp,
  onPaymentGroupsChange,
}: PosCheckoutDialogProps) {
  const prefersDrawer = usePrefersDrawer();
  const isWholesale = saleChannel === "wholesale";
  const isPage = layout === "page";
  const methodOptions =
    tenderMethods && tenderMethods.length > 0
      ? tenderMethods.map((method) => method.key)
      : POS_TENDER_METHODS;
  const methodLabel = (key: string) =>
    paymentMethodName(key, tenderMethods);
  const noCharge = isNonRevenueCustomerType(customerType);
  const { itemCount, subtotal, voucherApplied, voucherMax, amountDue } =
    cartTotals(lines, appliedVoucher, voucherAppliedOverride);
  const paymentDue = noCharge ? 0 : amountDue;
  const paymentGroups = sanitizePaymentGroups(
    paymentGroupsProp ?? [],
    lines,
    { targetTotal: paymentDue }
  );
  const [paymentEditor, setPaymentEditor] = useState<{
    target: { type: "group"; groupId: string };
    payId: string | null;
    draft: PosCheckoutPaymentLine;
  } | null>(null);
  const [allowUnequalPayments, setAllowUnequalPayments] = useState(false);
  const [voucherLessText, setVoucherLessText] = useState(() =>
    moneyInputText(voucherApplied)
  );
  useEffect(() => {
    setVoucherLessText(moneyInputText(voucherApplied));
  }, [appliedVoucher?.id]);
  useEffect(() => {
    if (
      appliedVoucher &&
      voucherAppliedOverride != null &&
      voucherAppliedOverride > voucherMax + 0.0001
    ) {
      onVoucherAppliedOverrideChange(voucherMax);
      setVoucherLessText(moneyInputText(voucherMax));
    }
  }, [
    appliedVoucher,
    onVoucherAppliedOverrideChange,
    voucherAppliedOverride,
    voucherMax,
  ]);

  const commitVoucherLess = (raw: string) => {
    const parsed = parseMoneyInput(raw);
    if (parsed == null) {
      onVoucherAppliedOverrideChange(voucherMax);
      setVoucherLessText(moneyInputText(voucherMax));
      return;
    }
    const clamped = clampVoucherAppliedAmount(
      appliedVoucher,
      subtotal,
      parsed
    );
    onVoucherAppliedOverrideChange(clamped);
    setVoucherLessText(moneyInputText(clamped));
  };

  const paidLines = lines.filter((line) => !line.isFreebie);
  const payableLines = noCharge ? [] : lines.filter(cartLineNeedsPayment);
  const paymentAccountInvalid = (
    pay: PosCheckoutPaymentLine
  ): boolean => {
    if (!tenderNeedsPaymentAccount(pay.tenderMethod)) return false;
    const expectedType = accountTypeForTender(pay.tenderMethod);
    return !paymentAccounts.some(
      (account) =>
        account.id === pay.paymentAccountId &&
        account.isActive &&
        expectedType != null &&
        account.type === expectedType
    );
  };
  const missingPaymentAccount =
    !noCharge &&
    paymentDue > 0.01 &&
    paymentGroups.some((group) => group.payments.some(paymentAccountInvalid));
  const unbalancedItemPayments =
    !noCharge &&
    paymentDue > 0.01 &&
    paymentGroups.some((group) => {
      return !itemPaymentsCoverLineTotal(group.payments, paymentDue);
    });
  const invalidItemPaymentAmount =
    !noCharge &&
    paymentDue > 0.01 &&
    paymentGroups.some(
      (group) =>
        group.payments.length === 0 ||
        group.payments.some(
          (pay) => !Number.isFinite(pay.amount) || pay.amount <= 0
        )
    );
  const canOverrideUnequal = allowUnequalPayments;
  const paymentsBlockProgress =
    (unbalancedItemPayments && !canOverrideUnequal) ||
    invalidItemPaymentAmount;
  const missingRetail =
    !noCharge &&
    !isWholesale &&
    paidLines.some(
      (line) => line.priceList === "retail" && line.retailPrice == null
    );
  const showCustomerForm =
    requiresPosCustomerName(customerType, isDelivery) ||
    (!noCharge && appliedVoucher != null);
  const showDeliveryDetails = requiresPosCustomerDetails(
    customerType,
    isDelivery
  );
  const customerSummary = showCustomerForm
    ? normalizePosCustomer(customer)
    : null;
  const missingCustomerName =
    showCustomerForm && !customer.name.trim();

  const goToReview = () => {
    if (missingRetail) return;
    if (!noCharge && amountDue > 0.01 && payableLines.length === 0) return;
    if (missingPaymentAccount || paymentsBlockProgress) return;
    if (missingCustomerName) return;
    onStepChange("review");
  };

  const handleBackToCart = () => {
    if (charging) return;
    if (onBack) {
      onBack();
      return;
    }
    onOpenChange?.(false);
  };

  const commitGroups = (nextGroups: PosCheckoutPaymentGroup[]) => {
    onPaymentGroupsChange?.(
      sanitizePaymentGroups(nextGroups, lines, { targetTotal: paymentDue })
    );
  };

  const updateGroupPayments = (
    groupId: string,
    nextPayments: PosCheckoutPaymentLine[]
  ) => {
    commitGroups(
      paymentGroups.map((group) =>
        group.id === groupId ? { ...group, payments: nextPayments } : group
      )
    );
  };

  const header = (
    <div
      className={
        isPage
          ? "border-b px-4 py-4 text-left sm:px-6 lg:flex lg:items-end lg:justify-between lg:gap-6"
          : "border-b px-4 py-3 text-left"
      }
    >
      <div>
        <h2 className="text-lg font-semibold lg:text-xl">
          {step === "details" ? "Checkout details" : "Review invoice"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {step === "details"
            ? noCharge
              ? "Step 1 of 2 — customer type"
              : "Step 1 of 2 — payment, customer, and voucher"
            : noCharge
              ? "Step 2 of 2 — confirm with no charge"
              : "Step 2 of 2 — confirm before charging"}
          {branchName ? ` · ${branchName}` : ""}
        </p>
      </div>
      <div
        className={`mt-3 flex gap-2 ${isPage ? "lg:mt-0 lg:w-56" : "pt-2"}`}
      >
        <div
          className={`h-1.5 flex-1 rounded-full ${
            step === "details" || step === "review"
              ? "bg-primary"
              : "bg-muted"
          }`}
        />
        <div
          className={`h-1.5 flex-1 rounded-full ${
            step === "review" ? "bg-primary" : "bg-muted"
          }`}
        />
      </div>
    </div>
  );

  const footer = (
    <div
      className={
        isPage
          ? "flex flex-col-reverse gap-2 border-t p-4 sm:flex-row sm:justify-end sm:px-6"
          : "flex gap-2 border-t p-4"
      }
    >
      {step === "details" ? (
        <>
          <Button
            type="button"
            variant="outline"
            className={isPage ? "sm:min-w-36" : "flex-1"}
            disabled={charging}
            onClick={handleBackToCart}
          >
            Back to cart
          </Button>
          <Button
            type="button"
            className={isPage ? "sm:min-w-44" : "flex-1"}
            disabled={
              charging ||
              missingRetail ||
              missingPaymentAccount ||
              paymentsBlockProgress ||
              missingCustomerName ||
              lines.length === 0
            }
            onClick={goToReview}
          >
            Review invoice
          </Button>
        </>
      ) : (
        <>
          <Button
            type="button"
            variant="outline"
            className={isPage ? "sm:min-w-36" : "flex-1"}
            disabled={charging}
            onClick={() => onStepChange("details")}
          >
            Back
          </Button>
          <Button
            type="button"
            className={isPage ? "sm:min-w-52" : "flex-1"}
            disabled={
              charging ||
              missingRetail ||
              missingPaymentAccount ||
              paymentsBlockProgress ||
              missingCustomerName ||
              lines.length === 0
            }
            onClick={() =>
              onConfirmCharge(
                canOverrideUnequal
                  ? { allowUnequalPayments: true }
                  : undefined
              )
            }
          >
            {charging ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : null}
            {noCharge
              ? `Confirm ${customerTypeLabel(customerType).toLowerCase()}`
              : amountDue <= 0.01
                ? "Complete sale"
                : `Confirm charge ${formatCurrency(amountDue)}`}
          </Button>
        </>
      )}
    </div>
  );

  const scrollBody = (
    <div
      className={
        isPage
          ? "min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6"
          : "min-h-0 flex-1 overflow-y-auto px-4 py-4"
      }
    >
          {step === "details" ? (
            <div
              className={
                isPage
                  ? "grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)] lg:items-start"
                  : "space-y-5"
              }
            >
              <div className="space-y-5">
              {noCharge ? (
                <div className="space-y-2">
                  <p className="text-sm font-medium">
                    Items ({itemCount})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {customerTypeLabel(customerType)} has no charge. Stock
                    still deducts when you confirm.
                  </p>
                  <ul className="divide-y rounded-lg border">
                    {lines.map((line) => {
                      const label = lineLabel(line);
                      return (
                        <li
                          key={line.variantId}
                          className="px-3 py-2 text-sm"
                        >
                          <p className="font-medium">
                            {line.quantity}× {line.productName}
                          </p>
                          {label ? (
                            <p className="text-muted-foreground">{label}</p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
              <>
              {isWholesale ? (
                <div className="space-y-3">
                  <div>
                    <Label>Wholesale unit prices</Label>
                    <p className="text-xs text-muted-foreground">
                      Cash and retail are shown for reference. Edit the
                      wholesale unit price charged for each line. Use 0 to
                      give the item away.
                    </p>
                  </div>
                  <div
                    className={
                      isPage
                        ? "grid gap-3 sm:grid-cols-2 rounded-lg border p-3"
                        : "space-y-2 rounded-lg border p-3"
                    }
                  >
                    {lines
                      .filter((line) => !line.isFreebie)
                      .map((line) => {
                        const label = lineLabel(line);
                        const suggested =
                          line.wholesalePrice != null && line.wholesalePrice > 0
                            ? line.wholesalePrice
                            : null;
                        return (
                          <div
                            key={line.variantId}
                            className={
                              isPage
                                ? "space-y-2 rounded-md border p-3"
                                : "space-y-2 border-b pb-3 last:border-b-0 last:pb-0"
                            }
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">
                                {line.quantity}× {line.productName}
                              </p>
                              {label ? (
                                <p className="text-xs text-muted-foreground">
                                  {label}
                                </p>
                              ) : null}
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-sm">
                              <div className="rounded-md border bg-muted/30 px-2.5 py-2">
                                <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                  Cash
                                </p>
                                <p className="tabular-nums font-medium">
                                  {formatCurrency(line.cashPrice)}
                                </p>
                              </div>
                              <div className="rounded-md border bg-muted/30 px-2.5 py-2">
                                <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                                  Retail
                                </p>
                                <p className="tabular-nums font-medium">
                                  {line.retailPrice != null &&
                                  line.retailPrice > 0
                                    ? formatCurrency(line.retailPrice)
                                    : "None"}
                                </p>
                              </div>
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-baseline justify-between gap-2">
                                <Label
                                  htmlFor={`checkout-wholesale-${line.variantId}`}
                                  className="text-xs"
                                >
                                  Wholesale unit price
                                </Label>
                                {suggested != null ? (
                                  <span className="text-[11px] text-muted-foreground">
                                    Suggested {formatCurrency(suggested)}
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-muted-foreground">
                                    No suggested price
                                  </span>
                                )}
                              </div>
                              <Input
                                id={`checkout-wholesale-${line.variantId}`}
                                type="number"
                                step="0.01"
                                min={0}
                                placeholder="0.00"
                                disabled={charging}
                                className="h-9"
                                value={line.unitPrice || ""}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  onUnitPriceChange?.(
                                    line.variantId,
                                    raw === "" ? 0 : Number(raw)
                                  );
                                }}
                              />
                              {line.quantity > 1 && line.unitPrice > 0 ? (
                                <p className="text-xs tabular-nums text-muted-foreground">
                                  Line{" "}
                                  {formatCurrency(
                                    line.unitPrice * line.quantity
                                  )}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ) : (
              <div className="space-y-3">
                <div>
                  <Label>Price list</Label>
                  <p className="text-xs text-muted-foreground">
                    Compare cash and retail, then tap a price to charge per item
                  </p>
                </div>

                <div
                  className={
                    isPage
                      ? "grid gap-3 sm:grid-cols-2 rounded-lg border p-3"
                      : "space-y-2 rounded-lg border p-3"
                  }
                >
                  {lines
                    .filter((line) => !line.isFreebie)
                    .map((line) => {
                    const label = lineLabel(line);
                    const needsRetailInput =
                      line.retailPrice == null || line.retailPrice <= 0;
                    return (
                      <div
                        key={line.variantId}
                        className={
                          isPage
                            ? "space-y-2 rounded-md border p-3"
                            : "space-y-2 border-b pb-3 last:border-b-0 last:pb-0"
                        }
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {line.quantity}× {line.productName}
                          </p>
                          {label ? (
                            <p className="text-xs text-muted-foreground">
                              {label}
                            </p>
                          ) : null}
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-sm">
                          <button
                            type="button"
                            disabled={charging}
                            onClick={() =>
                              onLineChange(line.variantId, {
                                priceList: "cash",
                              })
                            }
                            className={priceListCardClass(
                              line.priceList === "cash"
                            )}
                          >
                            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                              Cash
                            </p>
                            <p className="tabular-nums font-medium">
                              {formatCurrency(line.cashPrice)}
                            </p>
                            {line.quantity > 1 ? (
                              <p className="text-xs tabular-nums text-muted-foreground">
                                Line{" "}
                                {formatCurrency(
                                  line.cashPrice * line.quantity
                                )}
                              </p>
                            ) : null}
                          </button>
                          <button
                            type="button"
                            disabled={charging}
                            onClick={() =>
                              onLineChange(line.variantId, {
                                priceList: "retail",
                              })
                            }
                            className={priceListCardClass(
                              line.priceList === "retail"
                            )}
                          >
                            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                              Retail
                            </p>
                            {line.priceList === "retail" &&
                            (!line.retailFromCatalog || needsRetailInput) ? (
                              <Input
                                id={`checkout-retail-${line.variantId}`}
                                type="number"
                                step="0.01"
                                min={0}
                                placeholder="0.00"
                                disabled={charging}
                                className="mt-1 h-8"
                                value={line.retailPrice ?? ""}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  onRetailPriceChange(
                                    line.variantId,
                                    raw === "" ? null : Number(raw)
                                  );
                                }}
                              />
                            ) : (
                              <p className="tabular-nums font-medium">
                                {line.retailPrice != null &&
                                line.retailPrice > 0
                                  ? formatCurrency(line.retailPrice)
                                  : "None"}
                              </p>
                            )}
                            {!needsRetailInput && line.quantity > 1 ? (
                              <p className="text-xs tabular-nums text-muted-foreground">
                                Line{" "}
                                {formatCurrency(
                                  (line.retailPrice ?? 0) * line.quantity
                                )}
                              </p>
                            ) : null}
                          </button>
                        </div>
                        {needsRetailInput && line.priceList !== "retail" ? (
                          <p className="text-xs text-muted-foreground">
                            No retail price set — choose Retail to enter one.
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {missingRetail ? (
                  <p className="text-sm text-destructive">
                    Enter retail price for every item to continue.
                  </p>
                ) : null}
              </div>
              )}

              <div className="space-y-3">
                <div>
                  <Label>Payments</Label>
                  {noCharge ? (
                    <p className="text-xs text-muted-foreground">
                      No charge for{" "}
                      {customerTypeLabel(customerType).toLowerCase()}.
                    </p>
                  ) : paymentDue <= 0.01 ? (
                    <p className="text-xs text-muted-foreground">
                      Voucher covers the cart — no payment line required.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      One shared payment covers the whole cart. Amount due{" "}
                      <span className="font-medium tabular-nums">
                        {formatCurrency(amountDue)}
                      </span>
                      .
                    </p>
                  )}
                </div>

                {!noCharge && paymentDue <= 0.01 ? (
                  <p className="text-sm text-muted-foreground">
                    No payment needed — amount due is {formatCurrency(0)}.
                  </p>
                ) : null}

                {!noCharge && paymentDue > 0.01 && paymentGroups.length > 0 ? (
                  <div className="space-y-3">
                    {paymentGroups.map((group) => {
                      const members = group.variantIds
                        .map((id) =>
                          payableLines.find((line) => line.variantId === id)
                        )
                        .filter((line): line is PosCartLine => line != null);
                      const groupTotal = amountDue;
                      const paidSum = sumCheckoutPaymentAmounts(
                        group.payments
                      );
                      const remaining = paymentRemaining(
                        groupTotal,
                        group.payments
                      );
                      const balanced = itemPaymentsCoverLineTotal(
                        group.payments,
                        groupTotal
                      );

                      return (
                        <div
                          key={group.id}
                          className="space-y-3 rounded-lg border p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium">
                                Cart payment
                              </p>
                              <p className="text-xs text-muted-foreground">
                                One payment split covers every paid item.
                              </p>
                            </div>
                          </div>

                          <ul className="space-y-2">
                            {members.map((line) => {
                              const label = lineLabel(line);
                              const lineTotal =
                                Math.round(
                                  line.unitPrice * line.quantity * 100
                                ) / 100;
                              return (
                                <li
                                  key={line.variantId}
                                  className="space-y-2 rounded-md border bg-muted/20 p-2"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="truncate text-sm font-medium">
                                        {line.quantity}× {line.productName}
                                      </p>
                                      {label ? (
                                        <p className="text-xs text-muted-foreground">
                                          {label}
                                        </p>
                                      ) : null}
                                    </div>
                                    <p className="shrink-0 text-sm font-semibold tabular-nums">
                                      {formatCurrency(lineTotal)}
                                    </p>
                                  </div>
                                  {!isWholesale ? (
                                    <div className="grid grid-cols-2 gap-2">
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className={
                                          line.priceList === "cash"
                                            ? "border-foreground bg-transparent"
                                            : "bg-transparent"
                                        }
                                        disabled={charging}
                                        onClick={() =>
                                          onLineChange(line.variantId, {
                                            priceList: "cash",
                                          })
                                        }
                                      >
                                        Cash {formatCurrency(line.cashPrice)}
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className={
                                          line.priceList === "retail"
                                            ? "border-foreground bg-transparent"
                                            : "bg-transparent"
                                        }
                                        disabled={charging}
                                        onClick={() =>
                                          onLineChange(line.variantId, {
                                            priceList: "retail",
                                          })
                                        }
                                      >
                                        Retail{" "}
                                        {line.retailPrice != null
                                          ? formatCurrency(line.retailPrice)
                                          : "None"}
                                      </Button>
                                    </div>
                                  ) : null}
                                  {line.priceList === "retail" &&
                                  (line.retailPrice == null ||
                                    line.retailPrice <= 0) ? (
                                    <Input
                                      type="number"
                                      step="0.01"
                                      min={0}
                                      disabled={charging}
                                      className="h-8"
                                      placeholder="Enter retail unit price"
                                      value={line.retailPrice ?? ""}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        onRetailPriceChange(
                                          line.variantId,
                                          raw === "" ? null : Number(raw)
                                        );
                                      }}
                                    />
                                  ) : null}
                                </li>
                              );
                            })}
                          </ul>

                          <div className="grid grid-cols-3 gap-2 rounded-md border bg-muted/20 p-2 text-[11px]">
                            <div>
                              <p className="text-muted-foreground">Combined</p>
                              <p className="font-semibold tabular-nums">
                                {formatCurrency(groupTotal)}
                              </p>
                            </div>
                            <div>
                              <p className="text-muted-foreground">Paid</p>
                              <p className="font-semibold tabular-nums">
                                {formatCurrency(paidSum)}
                              </p>
                            </div>
                            <div>
                              <p className="text-muted-foreground">Left</p>
                              <p
                                className={`font-semibold tabular-nums ${
                                  remaining > 0.01
                                    ? "text-amber-700"
                                    : remaining < -0.01
                                      ? "text-destructive"
                                      : "text-emerald-700"
                                }`}
                              >
                                {formatCurrency(remaining)}
                              </p>
                            </div>
                          </div>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-medium text-muted-foreground">
                                Shared payments
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={charging}
                                onClick={() => {
                                  const addAmount =
                                    remaining > 0 ? remaining : 0;
                                  setPaymentEditor({
                                    target: {
                                      type: "group",
                                      groupId: group.id,
                                    },
                                    payId: null,
                                    draft: createItemPaymentLine(addAmount),
                                  });
                                }}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Add
                              </Button>
                            </div>
                            <CheckoutPaymentRows
                              payments={group.payments}
                              charging={charging}
                              paymentAccounts={paymentAccounts}
                              methodLabel={methodLabel}
                              onEdit={(pay) =>
                                setPaymentEditor({
                                  target: {
                                    type: "group",
                                    groupId: group.id,
                                  },
                                  payId: pay.id,
                                  draft: { ...pay },
                                })
                              }
                              onRemove={(payId) =>
                                updateGroupPayments(
                                  group.id,
                                  group.payments.filter((p) => p.id !== payId)
                                )
                              }
                            />
                          </div>

                          {!balanced ? (
                            <p
                              className={`text-xs ${
                                canOverrideUnequal
                                  ? "text-amber-700"
                                  : "text-destructive"
                              }`}
                            >
                              {canOverrideUnequal
                                ? "Payments do not equal the amount due (override on)."
                                : `Payments must equal the amount due${
                                    voucherApplied > 0 ? " after voucher" : ""
                                  }.`}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {!noCharge &&
                paymentDue > 0.01 &&
                payableLines.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No payment needed — amount due is {formatCurrency(0)}.
                  </p>
                ) : null}

                {missingPaymentAccount ? (
                  <p className="text-sm text-destructive">
                    Select a receiving account for every e-wallet or bank
                    transfer payment.
                  </p>
                ) : null}
                {unbalancedItemPayments || invalidItemPaymentAmount ? (
                  <p
                    className={`text-sm ${
                      unbalancedItemPayments &&
                      !invalidItemPaymentAmount &&
                      canOverrideUnequal
                        ? "text-amber-700"
                        : "text-destructive"
                    }`}
                  >
                    {unbalancedItemPayments &&
                    !invalidItemPaymentAmount &&
                    canOverrideUnequal
                      ? "Payment splits do not fully cover the amount due (override on)."
                      : "Fix payment splits so the amount due is fully covered."}
                  </p>
                ) : null}

                {!noCharge && amountDue > 0.01 ? (
                  <label className="flex items-start gap-3 rounded-md border p-3">
                    <Checkbox
                      checked={allowUnequalPayments}
                      disabled={charging}
                      onCheckedChange={(checked) =>
                        setAllowUnequalPayments(checked === true)
                      }
                    />
                    <span className="space-y-1">
                      <span className="block text-sm font-medium leading-none">
                        Allow payments that don’t equal amount due
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        Use for half-paid or partial receipts.
                      </span>
                    </span>
                  </label>
                ) : null}
              </div>
              </>
              )}

              </div>

              <aside
                className={
                  isPage
                    ? "space-y-5 lg:sticky lg:top-4"
                    : "space-y-5"
                }
              >
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">
                  {noCharge ? "Charge" : "Amount due"}
                </p>
                <p className="text-2xl font-semibold tabular-nums">
                  {noCharge ? "No charge" : formatCurrency(amountDue)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {itemCount} item{itemCount === 1 ? "" : "s"}
                  {!noCharge && voucherApplied > 0
                    ? ` · voucher −${formatCurrency(voucherApplied)}`
                    : ""}
                </p>
              </div>

              {noCharge ? null : (
              <div className="space-y-2">
                <Label htmlFor="pos-voucher-code">Voucher code</Label>
                <p className="text-xs text-muted-foreground">
                  Optional prepaid credit — reseller is taken from the voucher if linked
                </p>
                <div className="flex gap-2">
                  <Input
                    id="pos-voucher-code"
                    value={voucherCodeInput}
                    disabled={charging}
                    placeholder="Enter voucher code"
                    className="font-mono text-sm"
                    onChange={(e) => onVoucherCodeInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        onApplyVoucherCode();
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={charging || !voucherCodeInput.trim()}
                    onClick={onApplyVoucherCode}
                  >
                    Apply
                  </Button>
                </div>
                {appliedVoucher ? (
                  <div className="space-y-2 rounded-md border bg-muted/40 px-3 py-2 text-xs">
                    <p className="font-medium">
                      {appliedVoucher.name
                        ? `${appliedVoucher.name} · ${appliedVoucher.code}`
                        : appliedVoucher.code}
                    </p>
                    {appliedVoucher.description ? (
                      <p className="text-muted-foreground">
                        {appliedVoucher.description}
                      </p>
                    ) : null}
                    <p className="text-muted-foreground">
                      {voucherOwnerLabel(appliedVoucher)}
                      {parseVoucherDiscountType(appliedVoucher.discountType) ===
                      "percent"
                        ? ` · ${appliedVoucher.discountValue}% less (max −${formatCurrency(voucherMax)})`
                        : ` · less up to ${formatCurrency(appliedVoucher.discountValue)}`}
                    </p>
                    <div className="space-y-1">
                      <Label
                        htmlFor="pos-voucher-less"
                        className="text-xs font-medium"
                      >
                        Less amount
                      </Label>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">−</span>
                        <Input
                          id="pos-voucher-less"
                          inputMode="decimal"
                          disabled={charging}
                          className="h-8 font-mono tabular-nums"
                          value={voucherLessText}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
                            setVoucherLessText(raw);
                            const parsed = parseMoneyInput(raw);
                            if (parsed == null) return;
                            onVoucherAppliedOverrideChange(
                              clampVoucherAppliedAmount(
                                appliedVoucher,
                                subtotal,
                                parsed
                              )
                            );
                          }}
                          onBlur={() => commitVoucherLess(voucherLessText)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitVoucherLess(voucherLessText);
                            }
                          }}
                        />
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Max {formatCurrency(voucherMax)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-1 h-7 px-2"
                      disabled={charging}
                      onClick={() => onApplyVoucherId(null)}
                    >
                      Remove voucher
                    </Button>
                  </div>
                ) : null}
              </div>
              )}

              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="pos-customer-type">Customer type</Label>
                  <Select
                    value={customerType}
                    onValueChange={(value) =>
                      onCustomerTypeChange(parsePosCustomerType(value))
                    }
                    disabled={charging}
                  >
                    <SelectTrigger id="pos-customer-type">
                      <SelectValue>
                        {(value) =>
                          value
                            ? customerTypeLabel(value as PosCustomerType)
                            : null
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="walk_in">Walk in</SelectItem>
                      <SelectItem value="reservation">Reservation</SelectItem>
                      <SelectItem value="warranty">Warranty</SelectItem>
                      <SelectItem value="replacement">Replacement</SelectItem>
                      <SelectItem value="co_owner">C/O Owner</SelectItem>
                      <SelectItem value="backjob">Backjob</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <label className="flex items-start gap-3 rounded-md border p-3">
                  <Checkbox
                    checked={isDelivery === true}
                    disabled={charging}
                    onCheckedChange={(checked) =>
                      onIsDeliveryChange(checked === true)
                    }
                  />
                  <span className="space-y-1">
                    <span className="block text-sm font-medium leading-none">
                      For delivery
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Adds this sale to Deliveries and prints a delivery receipt.
                    </span>
                  </span>
                </label>

                {showCustomerForm ? (
                  <div className="space-y-3">
                    <div>
                      <Label>
                        {customerType === "co_owner"
                          ? "Owner note"
                          : "Customer details"}
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        {customerType === "co_owner"
                          ? "Note who the owner is (free giveaway to a friend)"
                          : appliedVoucher &&
                              !showDeliveryDetails
                            ? "Customer name is required when redeeming a voucher"
                            : isDelivery && customerType === "walk_in"
                              ? "Required for delivery"
                              : isDelivery
                                ? `Required for ${customerTypeLabel(customerType).toLowerCase()} and delivery`
                                : `Required for ${customerTypeLabel(customerType).toLowerCase()}`}
                      </p>
                    </div>
                    <div className="grid gap-2">
                      <div className="space-y-1">
                        <Label htmlFor="pos-customer-name" className="text-xs">
                          {customerType === "co_owner" ? "Owner" : "Name"}
                        </Label>
                        <Input
                          id="pos-customer-name"
                          value={customer.name}
                          disabled={charging}
                          placeholder={
                            customerType === "co_owner"
                              ? "Owner name (who gave the product)"
                              : "Customer name"
                          }
                          onChange={(e) =>
                            onCustomerChange({ name: e.target.value })
                          }
                        />
                      </div>
                      {showDeliveryDetails ? (
                        <>
                          <div className="space-y-1">
                            <Label
                              htmlFor="pos-customer-mobile"
                              className="text-xs"
                            >
                              Mobile
                            </Label>
                            <Input
                              id="pos-customer-mobile"
                              type="tel"
                              value={customer.mobile}
                              disabled={charging}
                              placeholder="09…"
                              onChange={(e) =>
                                onCustomerChange({ mobile: e.target.value })
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label
                              htmlFor="pos-customer-email"
                              className="text-xs"
                            >
                              Email
                            </Label>
                            <Input
                              id="pos-customer-email"
                              type="email"
                              value={customer.email}
                              disabled={charging}
                              placeholder="Optional"
                              onChange={(e) =>
                                onCustomerChange({ email: e.target.value })
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label
                              htmlFor="pos-customer-address"
                              className="text-xs"
                            >
                              Address
                            </Label>
                            <Textarea
                              id="pos-customer-address"
                              value={customer.address}
                              disabled={charging}
                              placeholder={
                                isDelivery
                                  ? "Delivery address"
                                  : "Optional contact address"
                              }
                              rows={2}
                              onChange={(e) =>
                                onCustomerChange({ address: e.target.value })
                              }
                            />
                          </div>
                        </>
                      ) : null}
                    </div>
                    {missingCustomerName ? (
                      <p className="text-sm text-destructive">
                        {customerType === "co_owner"
                          ? "Enter owner note to continue."
                          : "Enter customer name to continue."}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
              </aside>
            </div>
          ) : (
            <div
              className={
                isPage
                  ? "grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,24rem)] lg:items-start"
                  : "space-y-4"
              }
            >
              <div className="space-y-4">
              <div className="rounded-lg border p-3 text-sm">
                <p className="text-muted-foreground">Branch</p>
                <p className="font-medium">{branchName}</p>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">
                  Items ({itemCount})
                </p>
                <ul className="divide-y rounded-lg border">
                  {lines.map((line) => {
                    const label = lineLabel(line);
                    return (
                      <li
                        key={line.variantId}
                        className="flex items-start justify-between gap-3 px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-medium">
                            {line.quantity}× {line.productName}
                          </p>
                          {label ? (
                            <p className="text-muted-foreground">{label}</p>
                          ) : null}
                          {noCharge ? null : (
                            <p className="tabular-nums text-muted-foreground">
                              @ {formatCurrency(line.unitPrice)}
                            </p>
                          )}
                        </div>
                        {noCharge ? (
                          <p className="shrink-0 text-sm text-muted-foreground">
                            No charge
                          </p>
                        ) : (
                          <p className="shrink-0 font-medium tabular-nums">
                            {formatCurrency(line.unitPrice * line.quantity)}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              </div>

              <aside
                className={
                  isPage ? "space-y-4 lg:sticky lg:top-4" : "space-y-4"
                }
              >
              <div className="grid gap-2 rounded-lg border p-3 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Channel</span>
                  <span className="font-medium capitalize">
                    {isWholesale ? "Wholesale" : "Shop"}
                  </span>
                </div>
                {!noCharge && !isWholesale ? (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Price list</span>
                    <span className="font-medium capitalize">
                      {(() => {
                        const lists = paidLines.map((l) => l.priceList);
                        if (lists.length === 0) return "—";
                        const allSame = lists.every((p) => p === lists[0]);
                        return allSame ? lists[0] : "Mixed";
                      })()}
                    </span>
                  </div>
                ) : null}
                <div className="space-y-2 border-t pt-2">
                  <p className="text-muted-foreground">Payments</p>
                  {noCharge ? (
                    <p className="text-sm text-muted-foreground">
                      No charge for {customerTypeLabel(customerType).toLowerCase()}.
                    </p>
                  ) : payableLines.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No payment needed — amount due is {formatCurrency(0)}.
                    </p>
                  ) : (
                    <>
                      {paymentGroups.map((group) => {
                        const members = group.variantIds
                          .map((id) =>
                            payableLines.find((line) => line.variantId === id)
                          )
                          .filter((line): line is PosCartLine => line != null);
                        return (
                          <div key={group.id} className="space-y-1">
                            <p className="text-xs font-medium text-muted-foreground">
                              Cart payment
                            </p>
                            {members.map((line) => (
                              <div
                                key={line.variantId}
                                className="flex justify-between gap-2"
                              >
                                <span className="min-w-0 font-medium">
                                  {line.quantity}× {line.productName}
                                </span>
                                <span className="shrink-0 font-medium tabular-nums">
                                  {formatCurrency(
                                    line.unitPrice * line.quantity
                                  )}
                                </span>
                              </div>
                            ))}
                            {group.payments.map((pay) => {
                              const account = pay.paymentAccountId
                                ? paymentAccounts.find(
                                    (a) => a.id === pay.paymentAccountId
                                  )
                                : null;
                              return (
                                <div
                                  key={pay.id}
                                  className="flex justify-between gap-2 pl-2 text-xs"
                                >
                                  <span className="min-w-0">
                                    <span className="font-medium">
                                      {methodLabel(pay.tenderMethod)}
                                    </span>
                                    {formatPaymentLineNote(pay) ? (
                                      <span className="ml-1 font-medium text-red-700">
                                        {formatPaymentLineNote(pay)}
                                      </span>
                                    ) : null}
                                    {account ? (
                                      <span className="block text-muted-foreground">
                                        {paymentAccountTypeLabel(account.type)}{" "}
                                        · {account.provider}
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className="shrink-0 tabular-nums">
                                    {formatCurrency(pay.amount)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Customer type</span>
                  <span className="font-medium">
                    {customerTypeLabel(customerType)}
                  </span>
                </div>
                {isDelivery ? (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Delivery</span>
                    <span className="font-medium">Yes</span>
                  </div>
                ) : null}
                {appliedVoucher && !noCharge ? (
                  <>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Voucher</span>
                      <span className="text-right">
                        {appliedVoucher.name ? (
                          <>
                            {appliedVoucher.name}
                            <span className="ml-1 font-mono text-muted-foreground">
                              {appliedVoucher.code}
                            </span>
                          </>
                        ) : (
                          <span className="font-mono">{appliedVoucher.code}</span>
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Voucher owner</span>
                      <span className="font-medium text-right">
                        {voucherOwnerLabel(appliedVoucher)}
                      </span>
                    </div>
                  </>
                ) : null}
                {customerSummary ? (
                  <div className="border-t pt-2">
                    <p className="text-muted-foreground">
                      {customerType === "co_owner" ? "Owner note" : "Customer"}
                    </p>
                    <p className="font-medium">
                      {customerSummary.name || "—"}
                    </p>
                    {customerSummary.mobile ? (
                      <p>{customerSummary.mobile}</p>
                    ) : null}
                    {customerSummary.email ? (
                      <p>{customerSummary.email}</p>
                    ) : null}
                    {customerSummary.address ? (
                      <p className="text-muted-foreground">
                        {customerSummary.address}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="space-y-1 rounded-lg border p-3">
                {noCharge ? (
                  <div className="flex items-baseline justify-between">
                    <span className="font-medium">Amount due</span>
                    <span className="text-xl font-bold">No charge</span>
                  </div>
                ) : (
                  <>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="tabular-nums">
                    {formatCurrency(subtotal)}
                  </span>
                </div>
                {appliedVoucher && !noCharge ? (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <Label
                      htmlFor="pos-voucher-less-review"
                      className="text-muted-foreground"
                    >
                      Voucher less
                    </Label>
                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground">−</span>
                      <Input
                        id="pos-voucher-less-review"
                        inputMode="decimal"
                        disabled={charging}
                        className="h-8 w-28 text-right font-mono tabular-nums"
                        value={voucherLessText}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
                          setVoucherLessText(raw);
                          const parsed = parseMoneyInput(raw);
                          if (parsed == null) return;
                          onVoucherAppliedOverrideChange(
                            clampVoucherAppliedAmount(
                              appliedVoucher,
                              subtotal,
                              parsed
                            )
                          );
                        }}
                        onBlur={() => commitVoucherLess(voucherLessText)}
                      />
                    </div>
                  </div>
                ) : null}
                <div className="flex items-baseline justify-between border-t pt-2">
                  <span className="font-medium">Amount due</span>
                  <span className="text-xl font-bold tabular-nums">
                    {formatCurrency(amountDue)}
                  </span>
                </div>
                  </>
                )}
              </div>
              </aside>
            </div>
          )}
    </div>
  );

  const editorDraft = paymentEditor?.draft ?? null;
  const editorExpectedType = editorDraft
    ? accountTypeForTender(editorDraft.tenderMethod)
    : null;
  const editorNeedsAccount = editorDraft
    ? tenderNeedsPaymentAccount(editorDraft.tenderMethod)
    : false;
  const editorAccounts = editorNeedsAccount
    ? paymentAccounts.filter(
        (account) =>
          account.isActive &&
          editorExpectedType != null &&
          account.type === editorExpectedType
      )
    : [];
  const editorAmountValid =
    editorDraft != null &&
    Number.isFinite(editorDraft.amount) &&
    editorDraft.amount > 0;
  const editorAccountValid =
    !editorNeedsAccount ||
    editorAccounts.some(
      (account) => account.id === editorDraft?.paymentAccountId
    );
  const editorCanSave = editorAmountValid && editorAccountValid;

  const patchEditorDraft = (patch: Partial<PosCheckoutPaymentLine>) => {
    setPaymentEditor((prev) =>
      prev ? { ...prev, draft: { ...prev.draft, ...patch } } : prev
    );
  };

  const savePaymentEditor = () => {
    if (!paymentEditor || !editorCanSave) return;
    const { target, payId, draft } = paymentEditor;
    const parsed = parseMoneyInput(draft.amountText);
    const amount = parsed ?? draft.amount;
    if (!Number.isFinite(amount) || amount <= 0) return;
    const nextPay: PosCheckoutPaymentLine = {
      ...draft,
      amount,
      amountText: moneyInputText(amount),
      note: draft.note.trim(),
    };

    const group = paymentGroups.find((g) => g.id === target.groupId);
    if (!group) return;
    const next = payId
      ? group.payments.map((p) => (p.id === payId ? nextPay : p))
      : [...group.payments, nextPay];
    updateGroupPayments(target.groupId, next);
    setPaymentEditor(null);
  };

  const paymentEditorTitle = paymentEditor?.payId
    ? "Edit payment"
    : "Add payment";
  const paymentEditorDescription = paymentEditor
    ? (() => {
        const group = paymentGroups.find(
          (g) => g.id === paymentEditor.target.groupId
        );
        if (!group) return "Shared payment for the cart.";
        const names = group.variantIds
          .map((id) => lines.find((line) => line.variantId === id))
          .filter((line): line is PosCartLine => line != null)
          .map((line) => `${line.quantity}× ${line.productName}`)
          .join(", ");
        return names || "Shared payment for the cart.";
      })()
    : "Enter payment details.";
  const halfPaymentAmount = roundMoney(amountDue / 2);

  const paymentEditorDialog = (
    <PaymentEditorShell
      prefersDrawer={prefersDrawer}
      open={paymentEditor != null}
      title={paymentEditorTitle}
      description={paymentEditorDescription}
      onOpenChange={(next) => {
        if (!next) setPaymentEditor(null);
      }}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => setPaymentEditor(null)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!editorCanSave}
            onClick={savePaymentEditor}
          >
            Save payment
          </Button>
        </>
      }
    >

        {editorDraft ? (
          <div className="space-y-3 py-1">
            {editorDraft.kind === "half_payment" && amountDue > 0.01 ? (
              <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                Half of total{" "}
                <span className="font-medium tabular-nums">
                  {formatCurrency(amountDue)}
                </span>{" "}
                is{" "}
                <span className="font-semibold tabular-nums">
                  {formatCurrency(halfPaymentAmount)}
                </span>
                .
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pay-editor-method">Method</Label>
                <Select
                  value={editorDraft.tenderMethod}
                  onValueChange={(value) => {
                    const nextMethod =
                      (value as PosTenderMethod) ?? "cash";
                    const prevType = accountTypeForTender(
                      editorDraft.tenderMethod
                    );
                    const nextType = accountTypeForTender(nextMethod);
                    patchEditorDraft({
                      tenderMethod: nextMethod,
                      paymentAccountId:
                        tenderNeedsPaymentAccount(nextMethod) &&
                        prevType === nextType
                          ? editorDraft.paymentAccountId
                          : null,
                    });
                  }}
                >
                  <SelectTrigger id="pay-editor-method">
                    <SelectValue>
                      {(value) =>
                        value ? methodLabel(value) : null
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {methodOptions.map((method) => (
                      <SelectItem key={method} value={method}>
                        {methodLabel(method)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-editor-amount">Amount</Label>
                <Input
                  id="pay-editor-amount"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={editorDraft.amountText}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
                    const parsed = parseMoneyInput(raw);
                    patchEditorDraft({
                      amountText: raw,
                      amount: parsed ?? 0,
                    });
                  }}
                  onBlur={() => {
                    const parsed = parseMoneyInput(editorDraft.amountText);
                    if (parsed == null) {
                      patchEditorDraft({ amountText: "", amount: 0 });
                      return;
                    }
                    patchEditorDraft({
                      amount: parsed,
                      amountText: moneyInputText(parsed),
                    });
                  }}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pay-editor-kind">Type</Label>
                <Select
                  value={editorDraft.kind}
                  onValueChange={(value) =>
                    patchEditorDraft({
                      kind: (value as PosPaymentKind) ?? "full",
                    })
                  }
                >
                  <SelectTrigger id="pay-editor-kind">
                    <SelectValue>
                      {(value) =>
                        value
                          ? paymentKindLabel(value as PosPaymentKind)
                          : null
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {POS_PAYMENT_KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {paymentKindLabel(kind)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-editor-note">Note</Label>
                <Input
                  id="pay-editor-note"
                    placeholder={
                      editorDraft.kind === "down_payment" ||
                      editorDraft.kind === "half_payment"
                        ? "e.g. PAID"
                        : "Optional"
                    }
                  value={editorDraft.note}
                  onChange={(e) =>
                    patchEditorDraft({ note: e.target.value })
                  }
                />
              </div>
            </div>

            {editorNeedsAccount ? (
              <div className="space-y-1.5">
                <Label htmlFor="pay-editor-account">
                  {editorExpectedType === "bank_transfer"
                    ? "Bank account"
                    : "E-wallet account"}
                </Label>
                <Select
                  value={editorDraft.paymentAccountId ?? ""}
                  onValueChange={(value) =>
                    patchEditorDraft({
                      paymentAccountId: value || null,
                    })
                  }
                >
                  <SelectTrigger id="pay-editor-account">
                    <SelectValue placeholder="Select account">
                      {(value) => {
                        if (!value) return null;
                        const account = editorAccounts.find(
                          (a) => a.id === value
                        );
                        return account
                          ? `${account.provider} · ${account.accountName}`
                          : null;
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {editorAccounts.length === 0 ? (
                      <SelectItem value="__none" disabled>
                        No accounts in Settings
                      </SelectItem>
                    ) : (
                      editorAccounts.map((account) => (
                        <SelectItem key={account.id} value={account.id}>
                          {account.provider} · {account.accountName} ·{" "}
                          {account.accountNumber}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                {!editorAccountValid ? (
                  <p className="text-xs text-destructive">
                    Select a receiving account.
                  </p>
                ) : null}
              </div>
            ) : null}

            {!editorAmountValid ? (
              <p className="text-xs text-destructive">
                Enter an amount greater than zero.
              </p>
            ) : null}
          </div>
        ) : null}
    </PaymentEditorShell>
  );

  if (isPage) {
    return (
      <>
        <div className="flex w-full flex-col overflow-hidden rounded-xl border bg-background shadow-sm">
          {header}
          {scrollBody}
          {footer}
        </div>
        {paymentEditorDialog}
      </>
    );
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (charging) return;
          onOpenChange?.(next);
        }}
      >
        <DialogContent
          className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
          showCloseButton={!charging}
        >
          {header}
          {scrollBody}
          {footer}
        </DialogContent>
      </Dialog>
      {paymentEditorDialog}
    </>
  );
}
