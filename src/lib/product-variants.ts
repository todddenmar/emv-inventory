import {
  normalizeRetailPrice,
  normalizeWholesalePrice,
} from "@/lib/product-pricing";
import type { Product, ProductOption, ProductVariant } from "@/types";

export function defaultVariantId(productId: string): string {
  return `default-${productId}`;
}

export function optionValuesKey(optionValues: Record<string, string>): string {
  return Object.entries(optionValues)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}=${value}`)
    .join("|");
}

export function cartesianOptionCombos(
  options: ProductOption[]
): Record<string, string>[] {
  const sorted = [...options].sort((a, b) => a.position - b.position);
  if (sorted.length === 0) return [{}];

  return sorted.reduce<Record<string, string>[]>(
    (acc, option) => {
      const values = option.values.filter((v) => v.trim());
      if (values.length === 0) return acc;
      const next: Record<string, string>[] = [];
      for (const combo of acc) {
        for (const value of values) {
          next.push({ ...combo, [option.name]: value });
        }
      }
      return next;
    },
    [{}]
  ).filter((combo) => Object.keys(combo).length > 0);
}

export function generateVariantsFromOptions(
  options: ProductOption[],
  existing: ProductVariant[] = []
): ProductVariant[] {
  const combos = cartesianOptionCombos(options);
  if (combos.length === 0) {
    return existing.length > 0
      ? existing.map((variant) => ({
          ...variant,
          isArchived: variant.isArchived === true,
        }))
      : [
          {
            id: crypto.randomUUID(),
            sku: "",
            price: 0,
            retailPrice: null,
            wholesalePrice: null,
            optionValues: {},
            imageId: null,
            position: 0,
            isArchived: false,
          },
        ];
  }

  const existingByKey = new Map(
    existing.map((variant) => [
      optionValuesKey(variant.optionValues),
      variant,
    ])
  );

  return combos.map((optionValues, index) => {
    const key = optionValuesKey(optionValues);
    const prev = existingByKey.get(key);
    return {
      id: prev?.id ?? crypto.randomUUID(),
      sku: prev?.sku ?? "",
      price: prev?.price ?? 0,
      retailPrice: prev?.retailPrice ?? null,
      wholesalePrice: prev?.wholesalePrice ?? null,
      optionValues,
      imageId: prev?.imageId ?? null,
      position: index,
      isArchived: prev?.isArchived === true,
    };
  });
}

export function isVariantArchived(
  variant: Pick<ProductVariant, "isArchived"> | null | undefined
): boolean {
  return variant?.isArchived === true;
}

export function getActiveVariants(
  product: Pick<Product, "variants">
): ProductVariant[] {
  return product.variants.filter((variant) => !isVariantArchived(variant));
}

export function mergeVariantsOnOptionChange(
  existing: ProductVariant[],
  options: ProductOption[]
): ProductVariant[] {
  return generateVariantsFromOptions(options, existing);
}

/**
 * Remap variant optionValues when option names/values are renamed by index,
 * then regenerate the variant grid so SKU/prices stay attached.
 */
export function applyProductOptionsChange(
  previousOptions: ProductOption[],
  nextOptions: ProductOption[],
  existing: ProductVariant[]
): ProductVariant[] {
  let remapped = existing.map((variant) => ({
    ...variant,
    optionValues: { ...variant.optionValues },
  }));

  const paired = Math.min(previousOptions.length, nextOptions.length);
  for (let i = 0; i < paired; i++) {
    const prev = previousOptions[i];
    const next = nextOptions[i];
    const prevName = prev.name;
    const nextName = next.name;

    const valueMap = new Map<string, string>();
    const valueCount = Math.min(prev.values.length, next.values.length);
    for (let j = 0; j < valueCount; j++) {
      if (prev.values[j] !== next.values[j]) {
        valueMap.set(prev.values[j], next.values[j]);
      }
    }

    if (valueMap.size === 0 && prevName === nextName) continue;

    remapped = remapped.map((variant) => {
      const optionValues = { ...variant.optionValues };
      if (prevName in optionValues) {
        let value = optionValues[prevName];
        if (valueMap.has(value)) value = valueMap.get(value)!;
        delete optionValues[prevName];
        if (nextName) optionValues[nextName] = value;
      } else if (nextName in optionValues && valueMap.size > 0) {
        const value = optionValues[nextName];
        if (valueMap.has(value)) {
          optionValues[nextName] = valueMap.get(value)!;
        }
      }
      return { ...variant, optionValues };
    });
  }

  return generateVariantsFromOptions(nextOptions, remapped);
}

export function findVariantById(
  product: Pick<Product, "variants">,
  variantId: string | null | undefined
): ProductVariant | null {
  if (!variantId) return null;
  return product.variants.find((v) => v.id === variantId) ?? null;
}

export function findVariantByOptions(
  product: Pick<Product, "variants">,
  selected: Record<string, string>
): ProductVariant | null {
  const key = optionValuesKey(selected);
  return (
    product.variants.find(
      (variant) => optionValuesKey(variant.optionValues) === key
    ) ?? null
  );
}

export function getDefaultVariant(product: Pick<Product, "variants">): ProductVariant {
  const active = getActiveVariants(product);
  return active[0] ?? product.variants[0] ?? {
    id: "missing",
    sku: "",
    price: 0,
    retailPrice: null,
    wholesalePrice: null,
    optionValues: {},
    imageId: null,
    position: 0,
    isArchived: false,
  };
}

export function formatVariantLabel(
  variant: ProductVariant,
  options: ProductOption[] = []
): string {
  if (Object.keys(variant.optionValues).length === 0) {
    return "Default";
  }

  const sorted = [...options].sort((a, b) => a.position - b.position);
  const parts = sorted
    .map((option) => variant.optionValues[option.name])
    .filter(Boolean);

  if (parts.length > 0) return parts.join(" / ");

  return Object.values(variant.optionValues).join(" / ");
}

export function getProductPriceRange(product: Pick<Product, "variants">): {
  min: number;
  max: number;
} {
  const prices = getActiveVariants(product)
    .map((v) => v.price)
    .filter((p) => p >= 0);
  if (prices.length === 0) return { min: 0, max: 0 };
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

export function migrateLegacyProductVariants(
  productId: string,
  data: {
    price?: number;
    variants?: Array<Partial<ProductVariant>>;
    options?: ProductOption[];
  }
): { options: ProductOption[]; variants: ProductVariant[] } {
  if (Array.isArray(data.variants) && data.variants.length > 0) {
    return {
      options: data.options ?? [],
      variants: data.variants.map((variant, index) => ({
        id: variant.id || defaultVariantId(productId),
        sku: variant.sku ?? "",
        price: Number(variant.price ?? 0),
        retailPrice: normalizeRetailPrice(variant.retailPrice),
        wholesalePrice: normalizeWholesalePrice(variant.wholesalePrice),
        optionValues: variant.optionValues ?? {},
        imageId: variant.imageId ?? null,
        position: variant.position ?? index,
        isArchived: variant.isArchived === true,
      })),
    };
  }

  return {
    options: [],
    variants: [
      {
        id: defaultVariantId(productId),
        sku: "",
        price: Number(data.price ?? 0),
        retailPrice: null,
        wholesalePrice: null,
        optionValues: {},
        imageId: null,
        position: 0,
        isArchived: false,
      },
    ],
  };
}

export function getLegacyProductPrice(product: Product): number {
  return getDefaultVariant(product).price;
}
