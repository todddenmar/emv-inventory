import { optionValuesKey } from "@/lib/product-variants";
import type { Product } from "@/types";

export function isProductPublished(product: Product): boolean {
  if (product.isArchived) return false;
  if (product.status) return product.status === "published";
  return product.isActive !== false;
}

export function productStatusLabel(product: Product): "Draft" | "Published" | "Archived" {
  if (product.isArchived) return "Archived";
  return isProductPublished(product) ? "Published" : "Draft";
}

export function canPublishProduct(product: Product): {
  ok: boolean;
  reason?: string;
} {
  if (product.isArchived) {
    return { ok: false, reason: "Restore the product before publishing" };
  }
  if (!product.name.trim()) {
    return { ok: false, reason: "Name is required" };
  }
  if (product.categoryIds.length === 0) {
    return { ok: false, reason: "Select at least one category" };
  }
  const activeVariants = product.variants.filter(
    (variant) => variant.isArchived !== true
  );
  if (!activeVariants.length) {
    return { ok: false, reason: "At least one active variant is required" };
  }

  for (const variant of activeVariants) {
    if (!Number.isFinite(variant.price) || variant.price < 0) {
      return { ok: false, reason: "Every active variant needs a valid cash price" };
    }
    if (
      variant.retailPrice != null &&
      (!Number.isFinite(variant.retailPrice) || variant.retailPrice <= 0)
    ) {
      return {
        ok: false,
        reason: "Retail price must be greater than zero when set",
      };
    }
  }

  const keys = new Set<string>();
  for (const variant of product.variants) {
    const key = optionValuesKey(variant.optionValues);
    if (keys.has(key)) {
      return { ok: false, reason: "Duplicate variant combinations are not allowed" };
    }
    keys.add(key);
  }

  for (const option of product.options) {
    if (!option.name.trim()) {
      return { ok: false, reason: "Every option needs a name" };
    }
    if (option.values.filter((v) => v.trim()).length === 0) {
      return { ok: false, reason: `Option "${option.name}" needs at least one value` };
    }
  }

  return { ok: true };
}
