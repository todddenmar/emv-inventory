"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { LinkButton } from "@/components/ui/link-button";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowLeft, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CategoryMultiSelect } from "@/components/admin/category-multi-select";
import { ProductOptionsEditor } from "@/components/admin/product-options-editor";
import {
  DEFAULT_PRICE_SCOPE,
  ProductVariantsEditor,
  type BranchPriceOverrides,
} from "@/components/admin/product-variants-editor";
import {
  ProductImageGallery,
  type GalleryItem,
} from "@/components/admin/product-image-gallery";
import { getCategories } from "@/lib/firestore/categories";
import { getBranches } from "@/lib/firestore/branches";
import {
  getInventoryForProduct,
  setBranchVariantPrices,
} from "@/lib/firestore/inventory";
import { createVendor, getVendors } from "@/lib/firestore/vendors";
import {
  getProduct,
  publishProduct,
  resolveProductSlug,
  updateProduct,
} from "@/lib/firestore/products";
import {
  deleteProductImage,
  uploadProductImage,
} from "@/lib/storage/products";
import { normalizeImageOrder } from "@/lib/products";
import { normalizeRetailPrice } from "@/lib/product-pricing";
import { canPublishProduct, productStatusLabel } from "@/lib/products-catalog";
import { formatProductTags, parseProductTags } from "@/lib/product-tags";
import { slugify } from "@/lib/slug";
import {
  applyProductOptionsChange,
  formatVariantLabel,
} from "@/lib/product-variants";
import { parseSpecsText } from "@/lib/specs";
import { useSlugField } from "@/hooks/use-slug-field";
import { useAuthStore } from "@/stores/auth-store";
import type {
  Branch,
  Category,
  Product,
  ProductImage,
  ProductOption,
  ProductVariant,
  Vendor,
} from "@/types";

const publishSchema = z.object({
  name: z.string().min(1, "Name is required"),
});

type ProductFormValues = z.infer<typeof publishSchema>;

function productToGalleryItems(product: Product): GalleryItem[] {
  return product.images.map((img) => ({
    id: img.id,
    url: img.url,
    storagePath: img.storagePath,
    isPending: false,
  }));
}

interface ProductFormPageProps {
  productId: string;
}

export function ProductFormPage({ productId }: ProductFormPageProps) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [productType, setProductType] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [options, setOptions] = useState<ProductOption[]>([]);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [priceScope, setPriceScope] = useState(DEFAULT_PRICE_SCOPE);
  const [branchPrices, setBranchPrices] = useState<BranchPriceOverrides>({});
  const [specsText, setSpecsText] = useState("");
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>([]);
  const [thumbnailId, setThumbnailId] = useState<string | null>(null);
  const [removedStoragePaths, setRemovedStoragePaths] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [vendorDialogOpen, setVendorDialogOpen] = useState(false);
  const [newVendorName, setNewVendorName] = useState("");
  const [creatingVendor, setCreatingVendor] = useState(false);

  const initializedRef = useRef(false);

  const resolveSlug = useCallback(
    (name: string, preferredSlug?: string) =>
      resolveProductSlug(name || "draft", preferredSlug, productId),
    [productId]
  );
  const { slug, syncSlugFromName, resetSlugField } =
    useSlugField(resolveSlug);

  const form = useForm<ProductFormValues>({
    defaultValues: { name: "" },
  });

  const { register, getValues } = form;

  const handleOptionsChange = (next: ProductOption[]) => {
    setVariants((prev) => applyProductOptionsChange(options, next, prev));
    setOptions(next);
  };

  const openVendorDialog = () => {
    setNewVendorName("");
    setVendorDialogOpen(true);
  };

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newVendorName.trim();
    if (!name) {
      toast.error("Supplier name is required");
      return;
    }

    setCreatingVendor(true);
    try {
      const id = await createVendor(name);
      const created: Vendor = {
        id,
        name,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      setVendors((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      );
      setVendorId(id);
      setVendorDialogOpen(false);
      setNewVendorName("");
      toast.success("Supplier created");
    } catch {
      toast.error("Failed to create supplier");
    } finally {
      setCreatingVendor(false);
    }
  };

  useEffect(() => {
    Promise.all([
      getProduct(productId),
      getCategories(),
      getVendors(),
      getBranches(true),
      getInventoryForProduct(productId),
    ])
      .then(([loaded, cats, vendorList, branchList, inventory]) => {
        if (!loaded) {
          toast.error("Product not found");
          router.replace("/admin/products");
          return;
        }
        setProduct(loaded);
        setCategories(cats);
        setVendors(vendorList);
        setBranches(branchList);
        const overrides: BranchPriceOverrides = {};
        for (const row of inventory) {
          if (row.cashPrice == null && row.retailPrice == null) continue;
          const byVariant = overrides[row.branchId] ?? {};
          byVariant[row.variantId] = {
            cashPrice: row.cashPrice,
            retailPrice: row.retailPrice,
          };
          overrides[row.branchId] = byVariant;
        }
        setBranchPrices(overrides);
        form.reset({
          name: loaded.name,
        });
        setCategoryIds(loaded.categoryIds);
        setProductType(loaded.productType ?? "");
        setTagsText(formatProductTags(loaded.tags ?? []));
        setVendorId(loaded.vendorId ?? null);
        setOptions(loaded.options);
        setVariants(loaded.variants);
        setSpecsText(loaded.specsText);
        resetSlugField(
          loaded.slug,
          loaded.status === "published" || Boolean(loaded.name.trim())
        );
        setGalleryItems(productToGalleryItems(loaded));
        setThumbnailId(loaded.thumbnailImageId);
        initializedRef.current = true;
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [productId, form, resetSlugField, router]);

  const isPublished = product?.status === "published";
  const isDraft = product?.status === "draft";

  const buildImages = async (): Promise<ProductImage[]> => {
    const uploaded: ProductImage[] = [];

    for (let index = 0; index < galleryItems.length; index++) {
      const item = galleryItems[index];
      if (item.file) {
        const { url, storagePath } = await uploadProductImage(
          productId,
          item.id,
          item.file
        );
        uploaded.push({ id: item.id, url, storagePath, order: index });
      } else {
        uploaded.push({
          id: item.id,
          url: item.url,
          storagePath: item.storagePath,
          order: index,
        });
      }
    }

    return normalizeImageOrder(uploaded);
  };

  const saveProduct = async (saveOptions: {
    publish?: boolean;
    stayOnPage?: boolean;
  }) => {
    if (!initializedRef.current) return;

    const values = getValues();
    const parsedSpecs = parseSpecsText(specsText);
    const tags = parseProductTags(tagsText);

    if (saveOptions.publish) {
      const parsed = publishSchema.safeParse(values);
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        toast.error(first?.message ?? "Please complete all required fields");
        return;
      }
    }

    const draftProduct: Product = {
      ...(product as Product),
      name: values.name.trim(),
      productType: productType.trim(),
      tags,
      vendorId,
      categoryIds,
      options,
      variants,
      specsText,
      specs: parsedSpecs,
    };

    if (saveOptions.publish) {
      const check = canPublishProduct(draftProduct);
      if (!check.ok) {
        toast.error(check.reason ?? "Cannot publish product");
        return;
      }
    }

    if (saveOptions.publish) {
      setPublishing(true);
    } else {
      setSaving(true);
    }

    try {
      for (const path of removedStoragePaths) {
        await deleteProductImage(path).catch(console.error);
      }
      if (removedStoragePaths.length > 0) {
        setRemovedStoragePaths([]);
      }

      const images = await buildImages();
      const resolvedThumbnail =
        thumbnailId && images.some((img) => img.id === thumbnailId)
          ? thumbnailId
          : images[0]?.id ?? null;

      const name = values.name.trim();
      const preferredSlug = slug.trim() || slugify(name || "draft");

      await updateProduct(
        productId,
        {
          name,
          slug: preferredSlug,
          productType: productType.trim(),
          tags,
          vendorId,
          categoryIds,
          options,
          variants,
          specsText,
          specs: parsedSpecs,
          images,
          thumbnailImageId: resolvedThumbnail,
          ...(saveOptions.publish || isPublished
            ? { status: "published" as const, isActive: true }
            : { status: "draft" as const, isActive: false }),
        },
        user
          ? {
              performedBy: user.uid,
              performedByName: user.displayName || user.email || null,
            }
          : undefined
      );

      const variantIds = new Set(variants.map((variant) => variant.id));
      const priceWrites: Array<Promise<void>> = [];

      // Clearing catalog retail must clear branch retail overrides so POS
      // shows no retail price instead of a sticky per-branch value.
      const inventoryRows = await getInventoryForProduct(productId);
      for (const row of inventoryRows) {
        const catalog = variants.find((variant) => variant.id === row.variantId);
        if (!catalog || normalizeRetailPrice(catalog.retailPrice) != null) {
          continue;
        }
        if (row.retailPrice == null) continue;
        priceWrites.push(
          setBranchVariantPrices({
            branchId: row.branchId,
            productId,
            variantId: row.variantId,
            retailPrice: null,
          })
        );
      }

      for (const [branchId, byVariant] of Object.entries(branchPrices)) {
        for (const [variantId, prices] of Object.entries(byVariant)) {
          if (!variantIds.has(variantId)) continue;
          const catalog = variants.find((variant) => variant.id === variantId);
          const retailPrice =
            catalog && normalizeRetailPrice(catalog.retailPrice) == null
              ? null
              : prices.retailPrice;
          priceWrites.push(
            setBranchVariantPrices({
              branchId,
              productId,
              variantId,
              cashPrice: prices.cashPrice,
              retailPrice,
            })
          );
        }
      }
      const chunkSize = 40;
      for (let i = 0; i < priceWrites.length; i += chunkSize) {
        await Promise.all(priceWrites.slice(i, i + chunkSize));
      }

      if (saveOptions.publish) {
        await publishProduct(productId);
      }

      setGalleryItems(
        images.map((img) => ({
          id: img.id,
          url: img.url,
          storagePath: img.storagePath,
          isPending: false,
        }))
      );
      setProduct((prev) =>
        prev
          ? {
              ...prev,
              name,
              slug: preferredSlug,
              productType: productType.trim(),
              tags,
              vendorId,
              categoryIds,
              options,
              variants,
              specsText,
              specs: parsedSpecs,
              images,
              thumbnailImageId: resolvedThumbnail,
              status: saveOptions.publish || isPublished ? "published" : "draft",
            }
          : prev
      );

      if (saveOptions.publish) {
        toast.success("Product published");
        router.push("/admin/products");
      } else {
        toast.success("Draft saved");
        if (!saveOptions.stayOnPage) {
          router.push("/admin/products");
        }
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save product"
      );
    } finally {
      setSaving(false);
      setPublishing(false);
    }
  };

  const trackRemovedItem = (item: GalleryItem) => {
    if (item.storagePath) {
      setRemovedStoragePaths((prev) => [...prev, item.storagePath]);
    }
  };

  const handleGalleryChange = (items: GalleryItem[]) => {
    const removed = galleryItems.filter(
      (prev) => !items.find((next) => next.id === prev.id)
    );
    removed.forEach(trackRemovedItem);
    setGalleryItems(items);
    if (removed.length > 0) {
      const removedIds = new Set(removed.map((item) => item.id));
      setVariants((prev) =>
        prev.map((variant) =>
          variant.imageId && removedIds.has(variant.imageId)
            ? { ...variant, imageId: null }
            : variant
        )
      );
    }
  };

  if (loading || !product) {
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Loading product...
      </div>
    );
  }

  const statusLabel = productStatusLabel(product);
  const galleryImages = galleryItems.map((item, index) => ({
    id: item.id,
    url: item.url,
    storagePath: item.storagePath,
    order: index,
  }));
  const variantLabelsByImageId: Record<string, string[]> = {};
  for (const variant of variants) {
    if (!variant.imageId) continue;
    const label = formatVariantLabel(variant, options);
    const list = variantLabelsByImageId[variant.imageId] ?? [];
    list.push(label);
    variantLabelsByImageId[variant.imageId] = list;
  }

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <LinkButton
            href="/admin/products"
            variant="ghost"
            size="icon"
            aria-label="Back to products"
          >
            <ArrowLeft className="h-4 w-4" />
          </LinkButton>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">
                {product.name.trim() || "New product"}
              </h1>
              <Badge variant={isDraft ? "secondary" : "default"}>
                {statusLabel}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {isDraft
                ? "Draft created — use Save draft or Publish when ready"
                : "Update and publish when ready"}
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void saveProduct({ publish: true });
        }}
        className="space-y-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="name">Name</Label>
            <Input
              id="name"
              {...register("name", {
                onChange: (e) => {
                  if (isDraft) syncSlugFromName(e.target.value);
                },
              })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="productType">Product type</Label>
            <Input
              id="productType"
              value={productType}
              onChange={(e) => setProductType(e.target.value)}
              placeholder="e.g. Shirt, Accessory"
              disabled={saving || publishing}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="vendor">Supplier</Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                disabled={saving || publishing || creatingVendor}
                onClick={openVendorDialog}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add supplier
              </Button>
            </div>
            <Select
              value={vendorId ?? "none"}
              onValueChange={(v) =>
                setVendorId(!v || v === "none" ? null : v)
              }
            >
              <SelectTrigger id="vendor" disabled={saving || publishing}>
                <SelectValue placeholder="Select supplier">
                  {(value) => {
                    if (!value || value === "none") return "No supplier";
                    return (
                      vendors.find((vendor) => vendor.id === value)?.name ??
                      "Select supplier"
                    );
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No supplier</SelectItem>
                {vendors.map((vendor) => (
                  <SelectItem key={vendor.id} value={vendor.id}>
                    {vendor.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Categories</Label>
          <CategoryMultiSelect
            categories={categories}
            selectedIds={categoryIds}
            onChange={setCategoryIds}
          />
        </div>

        <ProductOptionsEditor
          options={options}
          onChange={handleOptionsChange}
          disabled={saving || publishing}
        />

        <ProductVariantsEditor
          productId={productId}
          variants={variants}
          options={options}
          images={galleryImages}
          onOptionsChange={setOptions}
          onChange={(next) => {
            setVariants(next);
            setBranchPrices((prev) => {
              let changed = false;
              const updated: BranchPriceOverrides = { ...prev };
              for (const variant of next) {
                if (normalizeRetailPrice(variant.retailPrice) != null) continue;
                for (const branchId of Object.keys(updated)) {
                  const entry = updated[branchId]?.[variant.id];
                  if (entry == null || entry.retailPrice == null) continue;
                  changed = true;
                  updated[branchId] = {
                    ...updated[branchId],
                    [variant.id]: { ...entry, retailPrice: null },
                  };
                }
              }
              return changed ? updated : prev;
            });
          }}
          disabled={saving || publishing}
          branches={branches}
          priceScope={priceScope}
          onPriceScopeChange={setPriceScope}
          branchPrices={branchPrices}
          onBranchPriceChange={(variantId, patch, branchIds) => {
            if (branchIds.length === 0) return;
            setBranchPrices((prev) => {
              const next: BranchPriceOverrides = { ...prev };
              for (const branchId of branchIds) {
                const current = next[branchId]?.[variantId] ?? {
                  cashPrice: null,
                  retailPrice: null,
                };
                next[branchId] = {
                  ...(next[branchId] ?? {}),
                  [variantId]: { ...current, ...patch },
                };
              }
              return next;
            });
          }}
        />

        <div className="space-y-2">
          <Label htmlFor="specsText">Specifications</Label>
          <Textarea
            id="specsText"
            value={specsText}
            onChange={(e) => setSpecsText(e.target.value)}
            placeholder="Material: Cotton, Weight: 200g"
            rows={4}
            disabled={saving || publishing}
          />
          <p className="text-xs text-muted-foreground">
            Format: Label: value, Label: value
          </p>
        </div>

        <p className="text-sm text-muted-foreground">
          Stock is managed per variant in Inventory.
        </p>

        <ProductImageGallery
          items={galleryItems}
          thumbnailId={thumbnailId}
          onChange={handleGalleryChange}
          onThumbnailChange={setThumbnailId}
          variantLabelsByImageId={variantLabelsByImageId}
        />

        <div className="flex flex-col gap-2 border-t pt-6 sm:flex-row sm:justify-end">
          <LinkButton href="/admin/products" variant="outline">
            Back to list
          </LinkButton>
          <Button
            type="button"
            variant="secondary"
            disabled={saving || publishing}
            onClick={() => saveProduct({ stayOnPage: true })}
          >
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save draft
          </Button>
          <Button type="submit" disabled={saving || publishing}>
            {publishing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isDraft ? "Publish product" : "Save & publish"}
          </Button>
        </div>
      </form>

      <Dialog
        open={vendorDialogOpen}
        onOpenChange={(open) => {
          setVendorDialogOpen(open);
          if (!open) setNewVendorName("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add supplier</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateVendor(e)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-vendor-name">Name</Label>
              <Input
                id="new-vendor-name"
                value={newVendorName}
                onChange={(e) => setNewVendorName(e.target.value)}
                placeholder="e.g. Acme Co"
                autoFocus
                disabled={creatingVendor}
              />
            </div>
            <Button type="submit" className="w-full" disabled={creatingVendor}>
              {creatingVendor && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Create supplier
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
