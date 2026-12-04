"use client";

import { useEffect, useMemo, useState } from "react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  normalizeRetailPrice,
  normalizeWholesalePrice,
} from "@/lib/product-pricing";
import {
  formatVariantLabel,
  optionValuesKey,
} from "@/lib/product-variants";
import { moneyInputText, parseMoneyInput, roundMoney } from "@/lib/pos-payments";
import { cn } from "@/lib/utils";
import type { ProductImage, ProductOption, ProductVariant } from "@/types";

function isMoneyDraft(raw: string): boolean {
  return raw === "" || /^\d*\.?\d*$/.test(raw);
}

export function ProductVariantEditDialog({
  variant,
  variants,
  options,
  images,
  open,
  onOpenChange,
  onSave,
}: {
  variant: ProductVariant | null;
  variants: ProductVariant[];
  options: ProductOption[];
  images: ProductImage[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (next: ProductVariant, nextOptions: ProductOption[]) => void;
}) {
  const sortedOptions = useMemo(
    () => [...options].sort((a, b) => a.position - b.position),
    [options]
  );

  const [sku, setSku] = useState("");
  const [cashText, setCashText] = useState("0");
  const [retailText, setRetailText] = useState("");
  const [wholesaleText, setWholesaleText] = useState("");
  const [imageId, setImageId] = useState<string | null>(null);
  const [optionDrafts, setOptionDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!variant || !open) return;
    setSku(variant.sku);
    setCashText(moneyInputText(variant.price));
    setRetailText(
      variant.retailPrice == null ? "" : moneyInputText(variant.retailPrice)
    );
    setWholesaleText(
      variant.wholesalePrice == null
        ? ""
        : moneyInputText(variant.wholesalePrice)
    );
    setImageId(variant.imageId);
    const drafts: Record<string, string> = {};
    for (const option of sortedOptions) {
      if (!option.name) continue;
      drafts[option.name] = variant.optionValues[option.name] ?? "";
    }
    setOptionDrafts(drafts);
    setError(null);
  }, [variant, open, sortedOptions]);

  const draftOptionValues = useMemo(() => {
    const values: Record<string, string> = {};
    for (const option of sortedOptions) {
      if (!option.name) continue;
      const value = (optionDrafts[option.name] ?? "").trim();
      if (value) values[option.name] = value;
    }
    return values;
  }, [optionDrafts, sortedOptions]);

  const label = variant
    ? formatVariantLabel(
        { ...variant, optionValues: draftOptionValues },
        options
      )
    : "Variant";
  const selectedImage = images.find((image) => image.id === imageId);

  const handleSave = () => {
    if (!variant) return;

    for (const option of sortedOptions) {
      if (!option.name) continue;
      if (!(optionDrafts[option.name] ?? "").trim()) {
        setError(`Enter a value for ${option.name}`);
        return;
      }
    }

    const cash = parseMoneyInput(cashText);
    if (cash == null || cash < 0) {
      setError("Enter a valid cash price");
      return;
    }

    const retailRaw = retailText.trim();
    const retail =
      retailRaw === ""
        ? null
        : normalizeRetailPrice(parseMoneyInput(retailRaw));
    if (retailRaw !== "" && retail == null) {
      setError("Enter a valid retail price");
      return;
    }

    const wholesaleRaw = wholesaleText.trim();
    const wholesale =
      wholesaleRaw === ""
        ? null
        : normalizeWholesalePrice(parseMoneyInput(wholesaleRaw));
    if (wholesaleRaw !== "" && wholesale == null) {
      setError("Enter a valid wholesale price");
      return;
    }

    const nextVariant: ProductVariant = {
      ...variant,
      sku: sku.trim(),
      price: roundMoney(cash),
      retailPrice: retail,
      wholesalePrice: wholesale,
      imageId,
      optionValues: draftOptionValues,
    };

    const nextKey = optionValuesKey(nextVariant.optionValues);
    const duplicate = variants.some(
      (other) =>
        other.id !== variant.id &&
        optionValuesKey(other.optionValues) === nextKey
    );
    if (duplicate) {
      setError("Another variant already uses this combination");
      return;
    }

    const nextOptions = options.map((option) => {
      if (!option.name) return option;
      const oldVal = variant.optionValues[option.name];
      const newVal = nextVariant.optionValues[option.name];
      if (!oldVal || !newVal || oldVal === newVal) {
        if (newVal && !option.values.includes(newVal)) {
          return { ...option, values: [...option.values, newVal] };
        }
        return option;
      }

      const stillUsed = variants.some(
        (other) =>
          other.id !== variant.id &&
          other.optionValues[option.name] === oldVal
      );

      let values = [...option.values];
      if (stillUsed) {
        if (!values.includes(newVal)) values.push(newVal);
      } else {
        values = values.map((value) => (value === oldVal ? newVal : value));
        if (!values.includes(newVal)) values.push(newVal);
      }
      return { ...option, values };
    });

    onSave(nextVariant, nextOptions);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit variant</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {sortedOptions.some((option) => option.name) ? (
            <div className="space-y-3">
              <Label>Name</Label>
              <div className="grid gap-3 sm:grid-cols-2">
                {sortedOptions.map((option) =>
                  option.name ? (
                    <div key={option.name} className="space-y-2">
                      <Label htmlFor={`edit-variant-option-${option.name}`}>
                        {option.name}
                      </Label>
                      <Input
                        id={`edit-variant-option-${option.name}`}
                        value={optionDrafts[option.name] ?? ""}
                        onChange={(e) =>
                          setOptionDrafts((prev) => ({
                            ...prev,
                            [option.name]: e.target.value,
                          }))
                        }
                        placeholder={option.name}
                      />
                    </div>
                  ) : null
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Default variant</p>
          )}

          <div className="space-y-2">
            <Label htmlFor="edit-variant-sku">SKU</Label>
            <Input
              id="edit-variant-sku"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="SKU"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="edit-variant-cash">Cash</Label>
              <Input
                id="edit-variant-cash"
                inputMode="decimal"
                value={cashText}
                className="tabular-nums"
                onChange={(e) => {
                  const raw = e.target.value;
                  if (!isMoneyDraft(raw)) return;
                  setCashText(raw);
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-variant-retail">Retail</Label>
              <Input
                id="edit-variant-retail"
                inputMode="decimal"
                value={retailText}
                placeholder="Optional"
                className="tabular-nums"
                onChange={(e) => {
                  const raw = e.target.value;
                  if (!isMoneyDraft(raw)) return;
                  setRetailText(raw);
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-variant-wholesale">Wholesale</Label>
              <Input
                id="edit-variant-wholesale"
                inputMode="decimal"
                value={wholesaleText}
                placeholder="Optional"
                className="tabular-nums"
                onChange={(e) => {
                  const raw = e.target.value;
                  if (!isMoneyDraft(raw)) return;
                  setWholesaleText(raw);
                }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Image</Label>
            <div className="flex items-center gap-3">
              {selectedImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selectedImage.url}
                  alt=""
                  className="size-12 rounded-md border bg-muted object-cover"
                />
              ) : (
                <div className="size-12 rounded-md border bg-muted" />
              )}
              <Select
                value={imageId ?? "none"}
                onValueChange={(value) =>
                  setImageId(!value || value === "none" ? null : value)
                }
                disabled={images.length === 0}
              >
                <SelectTrigger className={cn("h-9 min-w-0 flex-1")}>
                  <SelectValue placeholder="Image">
                    {(value) => {
                      if (!value || value === "none") return "None";
                      const index = images.findIndex(
                        (image) => image.id === value
                      );
                      return index >= 0 ? `Image ${index + 1}` : "None";
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {images.map((image, index) => (
                    <SelectItem key={image.id} value={image.id}>
                      Image {index + 1}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {images.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Upload images on the product page first.
              </p>
            ) : null}
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" onClick={handleSave}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
