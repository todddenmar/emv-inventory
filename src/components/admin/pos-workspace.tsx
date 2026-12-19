"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  PosCartPanel,
  emptyPosCustomerDraft,
  type PosCartLine,
  type PosCustomerDraft,
} from "@/components/admin/pos-cart";
import { PosCatalogVariantCard } from "@/components/admin/pos-catalog-cards";
import {
  AssignVariantStockDialog,
  type AssignVariantStockTarget,
} from "@/components/admin/assign-variant-stock-dialog";
import {
  FreebieShortfallDialog,
  type FreebieShortfall,
} from "@/components/admin/freebie-shortfall-dialog";
import {
  VariantSearchDialog,
} from "@/components/admin/variant-search-dialog";
import { useBranchAccess } from "@/hooks/use-branch-access";
import { useAuthStore } from "@/stores/auth-store";
import { getBranches } from "@/lib/firestore/branches";
import { getCategories } from "@/lib/firestore/categories";
import { getBranchInventory } from "@/lib/firestore/inventory";
import {
  getProducts,
  getProductsByCategoryId,
} from "@/lib/firestore/products";
import {
  buildActivePromotionPriceMap,
  getActivePricePromotions,
} from "@/lib/firestore/price-promotions";
import {
  mergePosCatalogVariantsWithInventory,
  mergeSellingVariantsWithInventory,
  type VariantWithStock,
} from "@/lib/inventory";
import {
  createAssortmentRequest,
  subscribeAssortmentRequests,
} from "@/lib/firestore/assortment-requests";
import { formatVariantLabel } from "@/lib/product-variants";
import { isProductPublished } from "@/lib/products-catalog";
import {
  normalizeRetailPrice,
  normalizeWholesalePrice,
  resolveEffectivePrices,
  unitPriceForPaymentMethod,
  type EffectiveSalePrices,
} from "@/lib/product-pricing";
import {
  computeDesiredFreebies,
  type DesiredFreebie,
} from "@/lib/pos-freebies";
import {
  clearPosCheckoutDraft,
  loadPosCheckoutDraft,
  posCheckoutPath,
  savePosCheckoutDraft,
} from "@/lib/pos-checkout-draft";
import {
  dailySalesReportPath,
  lockedPosCheckoutPath,
  type PosSaleLock,
} from "@/lib/pos-sale-lock";
import { formatDateInputLabel } from "@/lib/dates";
import { LinkButton } from "@/components/ui/link-button";
import {
  defaultCartLinePayment,
  defaultItemPayments,
  defaultPaymentGroupsForLines,
  ensureCartLinePaymentFields,
  syncPaymentsToLineTotal,
} from "@/lib/pos-payments";
import { formatCurrency } from "@/lib/format";
import { paginateItems } from "@/lib/pagination";
import { TablePagination } from "@/components/admin/table-pagination";
import { useAppSettings } from "@/hooks/use-app-settings";
import type {
  Branch,
  BranchInventory,
  Category,
  PosCustomerType,
  PosPaymentMethod,
  PosSaleChannel,
  PricePromotion,
  Product,
  Voucher,
} from "@/types";

const ALL_CATEGORIES_ID = "all";
const POS_PAGE_SIZE_DESKTOP = 20;
const POS_PAGE_SIZE_MOBILE = 10;

function usePosPageSize() {
  const [pageSize, setPageSize] = useState(POS_PAGE_SIZE_DESKTOP);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const sync = () =>
      setPageSize(query.matches ? POS_PAGE_SIZE_MOBILE : POS_PAGE_SIZE_DESKTOP);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return pageSize;
}

function resolveUnitPrice(
  cashPrice: number,
  retailPrice: number | null,
  method: PosPaymentMethod
): number {
  if (method === "cash") return cashPrice;
  return normalizeRetailPrice(retailPrice) ?? 0;
}

function resolveWholesaleUnitPrice(
  wholesalePrice: number | null | undefined
): number {
  return normalizeWholesalePrice(wholesalePrice) ?? 0;
}

export function PosWorkspace({
  saleChannel = "shop",
  saleLock = null,
}: {
  saleChannel?: PosSaleChannel;
  saleLock?: PosSaleLock | null;
}) {
  const isWholesale = saleChannel === "wholesale";
  const { isElevatedAdmin, assignedBranchId, isCashier, canAccessBranch, canEditStock } =
    useBranchAccess();
  const user = useAuthStore((s) => s.user);
  const { catalogImageSource } = useAppSettings();
  const router = useRouter();
  const pageSize = usePosPageSize();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState(
    () => saleLock?.branchId ?? ""
  );
  const [inventory, setInventory] = useState<BranchInventory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] =
    useState(ALL_CATEGORIES_ID);
  const [categoryCache, setCategoryCache] = useState<Record<string, Product[]>>(
    {}
  );
  const [loadingBootstrap, setLoadingBootstrap] = useState(true);
  const [loadingCategory, setLoadingCategory] = useState(false);
  const [search, setSearch] = useState("");
  const [catalogSort, setCatalogSort] = useState<
    "default" | "stock-asc" | "stock-desc" | "price-asc" | "price-desc"
  >("default");
  const [page, setPage] = useState(1);
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const productListRef = useRef<HTMLDivElement>(null);
  const [paymentMethod, setPaymentMethod] =
    useState<PosPaymentMethod>("cash");
  const [customerType, setCustomerType] =
    useState<PosCustomerType>("walk_in");
  const [isDelivery, setIsDelivery] = useState(false);
  const [customer, setCustomer] = useState<PosCustomerDraft>(emptyPosCustomerDraft);
  const [appliedVoucher, setAppliedVoucher] = useState<Voucher | null>(null);
  const [voucherCodeInput, setVoucherCodeInput] = useState("");
  const [ignoredFreebieVariantIds, setIgnoredFreebieVariantIds] = useState<
    Set<string>
  >(() => new Set());
  const [resolvedFreebieShortfalls, setResolvedFreebieShortfalls] = useState<
    Set<string>
  >(() => new Set());
  const [alternateFreebies, setAlternateFreebies] = useState<PosCartLine[]>(
    []
  );
  const [freebieShortfall, setFreebieShortfall] =
    useState<FreebieShortfall | null>(null);
  const [freebiePickerOpen, setFreebiePickerOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [activePromotions, setActivePromotions] = useState<PricePromotion[]>(
    []
  );
  const [imagePreview, setImagePreview] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [pendingAssortmentVariantIds, setPendingAssortmentVariantIds] =
    useState<Set<string>>(() => new Set());
  const [requestingVariantId, setRequestingVariantId] = useState<string | null>(
    null
  );
  const [assignTarget, setAssignTarget] =
    useState<AssignVariantStockTarget | null>(null);

  const lockDenied = Boolean(
    saleLock && !canAccessBranch(saleLock.branchId)
  );

  const activeBranchId = saleLock
    ? lockDenied
      ? ""
      : saleLock.branchId
    : isElevatedAdmin
      ? selectedBranchId
      : assignedBranchId ?? "";

  const activeBranch = branches.find((b) => b.id === activeBranchId);

  const promoMap = useMemo<Map<string, EffectiveSalePrices>>(
    () => buildActivePromotionPriceMap(activePromotions, activeBranchId),
    [activePromotions, activeBranchId]
  );

  useEffect(() => {
    async function bootstrap() {
      try {
        const [branchListRaw, cats, promotions] = await Promise.all([
          getBranches(true),
          getCategories(),
          getActivePricePromotions(),
        ]);
        const branchList = isWholesale
          ? branchListRaw.filter((b) => b.supportsWholesale)
          : branchListRaw;
        setBranches(branchList);
        setActivePromotions(promotions);
        const activeCats = cats.filter((c) => !c.isArchived);
        setCategories(activeCats);

        const initialBranch =
          saleLock && branchList.some((b) => b.id === saleLock.branchId)
            ? saleLock.branchId
            : isElevatedAdmin
              ? branchList[0]?.id ?? ""
              : assignedBranchId &&
                  branchList.some((b) => b.id === assignedBranchId)
                ? assignedBranchId
                : branchList[0]?.id ?? "";
        setSelectedBranchId(initialBranch);
        setSelectedCategoryId(ALL_CATEGORIES_ID);
        // Warm all-products cache for freebie alternate picking.
        getProducts(true)
          .then((products) => {
            setCategoryCache((prev) => ({
              ...prev,
              [ALL_CATEGORIES_ID]: products,
            }));
          })
          .catch(console.error);
      } catch (err) {
        console.error(err);
        toast.error(isWholesale ? "Failed to load wholesale POS" : "Failed to load POS");
      } finally {
        setLoadingBootstrap(false);
      }
    }

    bootstrap();
  }, [isElevatedAdmin, assignedBranchId, isWholesale, saleLock?.branchId]);

  useEffect(() => {
    if (!activeBranchId) {
      setInventory([]);
      return;
    }

    getBranchInventory(activeBranchId)
      .then(setInventory)
      .catch((err) => {
        console.error(err);
        toast.error("Failed to load branch stock");
      });

    setCategoryCache({});
    setIgnoredFreebieVariantIds(new Set());
    setResolvedFreebieShortfalls(new Set());
    setAlternateFreebies([]);
    setFreebieShortfall(null);

    const draft = loadPosCheckoutDraft(saleChannel, saleLock);
    if (draft && draft.branchId === activeBranchId && draft.lines.length > 0) {
      setCart(draft.lines);
      setPaymentMethod(draft.paymentMethod);
      setCustomerType(draft.customerType);
      setIsDelivery(draft.isDelivery === true);
      setCustomer(draft.customer);
      setAppliedVoucher(draft.appliedVoucher);
      setVoucherCodeInput(draft.voucherCodeInput);
    } else {
      setCart([]);
      setPaymentMethod("cash");
      setCustomerType("walk_in");
      setIsDelivery(false);
      setCustomer(emptyPosCustomerDraft());
      setAppliedVoucher(null);
      setVoucherCodeInput("");
    }
  }, [activeBranchId, saleChannel, saleLock?.branchId, saleLock?.saleDate]);

  const reloadInventory = useCallback(() => {
    if (!activeBranchId) {
      setInventory([]);
      return;
    }
    getBranchInventory(activeBranchId)
      .then(setInventory)
      .catch((err) => {
        console.error(err);
        toast.error("Failed to load branch stock");
      });
  }, [activeBranchId]);

  useEffect(() => {
    return subscribeAssortmentRequests(
      (rows) => {
        setPendingAssortmentVariantIds(
          new Set(rows.map((row) => row.variantId))
        );
      },
      (err) => console.error(err),
      "requested"
    );
  }, []);

  const resetSaleExtras = () => {
    setCustomer(emptyPosCustomerDraft());
    setCustomerType("walk_in");
    setAppliedVoucher(null);
    setVoucherCodeInput("");
    setPaymentMethod("cash");
    setIgnoredFreebieVariantIds(new Set());
    setResolvedFreebieShortfalls(new Set());
    setAlternateFreebies([]);
    setFreebieShortfall(null);
  };

  const loadCategory = useCallback(
    async (categoryId: string) => {
      if (!categoryId || categoryCache[categoryId]) return;
      setLoadingCategory(true);
      try {
        const products =
          categoryId === ALL_CATEGORIES_ID
            ? await getProducts(true)
            : (await getProductsByCategoryId(categoryId, false)).filter((p) =>
                isProductPublished(p)
              );
        setCategoryCache((prev) => ({
          ...prev,
          [categoryId]: products,
        }));
      } catch (err) {
        console.error(err);
        toast.error("Failed to load category products");
      } finally {
        setLoadingCategory(false);
      }
    },
    [categoryCache]
  );

  useEffect(() => {
    if (!selectedCategoryId) return;
    loadCategory(selectedCategoryId).catch(console.error);
  }, [selectedCategoryId, loadCategory]);

  const categoryProducts = categoryCache[selectedCategoryId] ?? [];

  const catalogVariants = useMemo(
    () => mergePosCatalogVariantsWithInventory(categoryProducts, inventory),
    [categoryProducts, inventory]
  );
  const sellingVariants = useMemo(
    () => catalogVariants.filter((row) => row.isSelling),
    [catalogVariants]
  );

  const productsById = useMemo(() => {
    const map = new Map<string, (typeof categoryProducts)[number]>();
    for (const product of categoryProducts) {
      map.set(product.id, product);
    }
    return map;
  }, [categoryProducts]);

  const filteredVariants = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = !q
      ? catalogVariants
      : catalogVariants.filter((row) => {
          const product = productsById.get(row.productId);
          const label = formatVariantLabel(row, product?.options ?? []);
          return (
            row.productName.toLowerCase().includes(q) ||
            row.sku.toLowerCase().includes(q) ||
            label.toLowerCase().includes(q)
          );
        });

    const variantName = (row: VariantWithStock) => {
      const product = productsById.get(row.productId);
      const label = formatVariantLabel(row, product?.options ?? []);
      return label === "Default"
        ? row.productName
        : `${row.productName} ${label}`;
    };

    const inStockFirst = (a: VariantWithStock, b: VariantWithStock) => {
      const aInStock = a.stock > 0 ? 0 : 1;
      const bInStock = b.stock > 0 ? 0 : 1;
      return aInStock - bInStock;
    };

    if (catalogSort === "default") {
      return [...matched].sort((a, b) => {
        const stockRank = inStockFirst(a, b);
        if (stockRank !== 0) return stockRank;
        return variantName(a).localeCompare(variantName(b), undefined, {
          sensitivity: "base",
        });
      });
    }

    const sortPrice = (row: VariantWithStock): number | null => {
      if (isWholesale) {
        return normalizeWholesalePrice(row.wholesalePrice);
      }
      const effective = resolveEffectivePrices(row, promoMap, row.id);
      return unitPriceForPaymentMethod(
        {
          price: effective.price,
          retailPrice: effective.retailPrice,
        },
        paymentMethod
      );
    };

    const dir = catalogSort.endsWith("-asc") ? 1 : -1;
    const byStock = catalogSort.startsWith("stock-");

    return [...matched].sort((a, b) => {
      if (catalogSort !== "stock-asc") {
        const stockRank = inStockFirst(a, b);
        if (stockRank !== 0) return stockRank;
      }
      if (byStock) {
        const diff = (a.stock - b.stock) * dir;
        if (diff !== 0) return diff;
      } else {
        const priceA = sortPrice(a);
        const priceB = sortPrice(b);
        if (priceA == null && priceB == null) {
          // keep name tie-break
        } else if (priceA == null) {
          return 1;
        } else if (priceB == null) {
          return -1;
        } else {
          const diff = (priceA - priceB) * dir;
          if (diff !== 0) return diff;
        }
      }
      return variantName(a).localeCompare(variantName(b), undefined, {
        sensitivity: "base",
      });
    });
  }, [
    catalogVariants,
    search,
    productsById,
    catalogSort,
    isWholesale,
    promoMap,
    paymentMethod,
  ]);

  useEffect(() => {
    setPage(1);
  }, [selectedCategoryId, search, catalogSort, activeBranchId, pageSize]);

  const {
    page: safePage,
    totalPages,
    pagedItems: pagedVariants,
    total,
  } = useMemo(
    () => paginateItems(filteredVariants, page, pageSize),
    [filteredVariants, page, pageSize]
  );

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  useEffect(() => {
    productListRef.current?.scrollTo({ top: 0 });
  }, [safePage, selectedCategoryId, search, catalogSort]);

  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  const catalogProducts = categoryCache[ALL_CATEGORIES_ID] ?? categoryProducts;

  const productCategoryIds = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const product of catalogProducts) {
      map.set(product.id, product.categoryIds ?? []);
    }
    for (const products of Object.values(categoryCache)) {
      for (const product of products) {
        if (!map.has(product.id)) {
          map.set(product.id, product.categoryIds ?? []);
        }
      }
    }
    for (const row of sellingVariants) {
      if (!map.has(row.productId)) {
        map.set(row.productId, row.categoryIds ?? []);
      }
    }
    return map;
  }, [catalogProducts, categoryCache, sellingVariants]);

  const allBranchVariants = useMemo(
    () =>
      mergeSellingVariantsWithInventory(
        catalogProducts.length > 0 ? catalogProducts : categoryProducts,
        inventory,
        categories
      ),
    [catalogProducts, categoryProducts, inventory, categories]
  );

  const stockForVariant = (variantId: string) =>
    inventory.find((row) => row.variantId === variantId)?.stock ??
    allBranchVariants.find((row) => row.id === variantId)?.stock ??
    sellingVariants.find((row) => row.id === variantId)?.stock ??
    0;

  const buildFreebieLine = (
    desired: DesiredFreebie,
    quantity: number
  ): PosCartLine => {
    const stock = stockForVariant(desired.variantId);
    return {
      productId: desired.productId,
      variantId: desired.variantId,
      productName: desired.productName,
      variantLabel: desired.variantLabel,
      cashPrice: 0,
      retailPrice: 0,
      retailFromCatalog: true,
      unitPrice: 0,
      quantity,
      maxStock: stock,
      isFreebie: true,
      freebieSourceCategoryIds: desired.sourceCategoryIds,
      ...defaultCartLinePayment(),
      payments: [],
    };
  };

  const mergePaidWithFreebies = (
    paidLines: PosCartLine[],
    ignored: Set<string> = ignoredFreebieVariantIds,
    resolved: Set<string> = resolvedFreebieShortfalls,
    alternates: PosCartLine[] = alternateFreebies
  ): { nextCart: PosCartLine[]; shortfalls: FreebieShortfall[] } => {
    const desired = computeDesiredFreebies(
      categories,
      paidLines,
      productCategoryIds,
      ignored
    );
    const shortfalls: FreebieShortfall[] = [];
    const freebieLines: PosCartLine[] = [];

    for (const item of desired) {
      const stock = stockForVariant(item.variantId);
      const paidSame = paidLines
        .filter((l) => l.variantId === item.variantId)
        .reduce((sum, l) => sum + l.quantity, 0);
      const availableForFreebie = Math.max(0, stock - paidSame);
      const qty = Math.min(item.quantity, availableForFreebie);
      if (qty < item.quantity && !resolved.has(item.variantId)) {
        shortfalls.push({
          productId: item.productId,
          variantId: item.variantId,
          productName: item.productName,
          variantLabel: item.variantLabel,
          sourceCategoryIds: item.sourceCategoryIds,
          needed: item.quantity,
          available: availableForFreebie,
        });
      }
      if (qty > 0) {
        freebieLines.push(buildFreebieLine(item, qty));
      }
    }

    const alternateLines: PosCartLine[] = [];
    for (const line of alternates) {
      const stock = stockForVariant(line.variantId);
      const paidSame = paidLines
        .filter((l) => l.variantId === line.variantId)
        .reduce((sum, l) => sum + l.quantity, 0);
      const alreadyFree = freebieLines
        .filter((l) => l.variantId === line.variantId)
        .reduce((sum, l) => sum + l.quantity, 0);
      const maxQty = Math.max(0, stock - paidSame - alreadyFree);
      const quantity = Math.min(line.quantity, maxQty);
      if (quantity <= 0) continue;
      alternateLines.push({
        ...line,
        quantity,
        maxStock: stock,
        cashPrice: 0,
        retailPrice: 0,
        unitPrice: 0,
        isFreebie: true,
      });
    }

    return {
      nextCart: [...paidLines, ...freebieLines, ...alternateLines],
      shortfalls,
    };
  };

  const applyCartWithFreebies = (
    paidLines: PosCartLine[],
    ignored: Set<string> = ignoredFreebieVariantIds,
    resolved: Set<string> = resolvedFreebieShortfalls,
    alternates: PosCartLine[] = alternateFreebies
  ) => {
    const { nextCart, shortfalls } = mergePaidWithFreebies(
      paidLines,
      ignored,
      resolved,
      alternates
    );
    setCart(nextCart);
    if (shortfalls.length > 0) {
      setFreebieShortfall((current) => current ?? shortfalls[0]);
    }
  };

  const addVariant = (row: VariantWithStock) => {
    if (!row.isSelling) {
      toast.error("This variant is not assigned to this branch yet");
      return;
    }
    const stock = stockForVariant(row.id);
    if (stock <= 0) {
      toast.error("Out of stock");
      return;
    }

    const product = categoryProducts.find((p) => p.id === row.productId);
    const variantLabel = formatVariantLabel(row, product?.options ?? []);
    const effective = resolveEffectivePrices(row, promoMap, row.id);
    const retailPrice = effective.retailPrice;

    setCart((prev) => {
      const paid = prev.filter((line) => !line.isFreebie);
      const existing = paid.find((line) => line.variantId === row.id);
      let nextPaid: PosCartLine[];
      if (existing) {
        if (existing.quantity >= stock) {
          toast.error("Not enough stock");
          return prev;
        }
        nextPaid = paid.map((line) =>
          line.variantId === row.id
            ? (() => {
                const quantity = line.quantity + 1;
                const lineTotal =
                  Math.round(line.unitPrice * quantity * 100) / 100;
                return {
                  ...line,
                  quantity,
                  maxStock: stock,
                  payments: syncPaymentsToLineTotal(line.payments ?? [], lineTotal, { resizeSingle: true }),
                };
              })()
            : line
        );
      } else {
        nextPaid = [
          ...paid,
          (() => {
            const unitPrice = isWholesale
              ? resolveWholesaleUnitPrice(row.wholesalePrice)
              : resolveUnitPrice(
                  effective.price,
                  retailPrice,
                  paymentMethod
                );
            return {
              productId: row.productId,
              variantId: row.id,
              productName: row.productName,
              variantLabel,
              cashPrice: effective.price,
              retailPrice,
              retailFromCatalog: retailPrice != null,
              wholesalePrice: normalizeWholesalePrice(row.wholesalePrice),
              unitPrice,
              quantity: 1,
              maxStock: stock,
              isFreebie: false,
              promotionId: effective.promotionId,
              promotionName: effective.promotionName,
              baseCashPrice: effective.onSale ? row.price : null,
              ...defaultCartLinePayment(),
              priceList: isWholesale ? ("cash" as const) : paymentMethod,
              payments: defaultItemPayments(unitPrice),
            };
          })(),
        ];
      }

      const { nextCart, shortfalls } = mergePaidWithFreebies(nextPaid);
      if (shortfalls.length > 0) {
        queueMicrotask(() => {
          setFreebieShortfall((current) => current ?? shortfalls[0]);
        });
      }
      return nextCart;
    });
  };

  const requestAssignment = async (row: VariantWithStock) => {
    if (!activeBranchId || !activeBranch) {
      toast.error("Select a branch first");
      return;
    }
    if (!user?.uid) {
      toast.error("Sign in to request assignment");
      return;
    }
    const product = productsById.get(row.productId);
    const variantLabel = formatVariantLabel(row, product?.options ?? []);
    setRequestingVariantId(row.id);
    try {
      await createAssortmentRequest({
        productId: row.productId,
        productName: row.productName,
        variantId: row.id,
        variantLabel,
        sku: row.sku,
        requestedBranchId: activeBranchId,
        requestedBranchName: activeBranch.name,
        requestedBy: user.uid,
        requestedByName: user.displayName ?? user.email ?? null,
      });
      toast.success("Assignment requested");
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof Error ? err.message : "Failed to request assignment"
      );
    } finally {
      setRequestingVariantId(null);
    }
  };

  const openAssign = (row: VariantWithStock) => {
    const product = productsById.get(row.productId);
    setAssignTarget({
      productId: row.productId,
      productName: row.productName,
      variantId: row.id,
      variantLabel: formatVariantLabel(row, product?.options ?? []),
      sku: row.sku,
      requestedBranchId: activeBranchId || null,
    });
  };

  const incrementLine = (variantId: string) => {
    setCart((prev) => {
      const paid = prev.filter((line) => !line.isFreebie);
      const target = paid.find((line) => line.variantId === variantId);
      if (!target) return prev;
      const stock = stockForVariant(variantId);
      if (target.quantity >= stock) {
        toast.error("Not enough stock");
        return prev;
      }
      const nextPaid = paid.map((line) =>
        line.variantId === variantId
          ? (() => {
              const quantity = line.quantity + 1;
              const lineTotal =
                Math.round(line.unitPrice * quantity * 100) / 100;
              return {
                ...line,
                quantity,
                maxStock: stock,
                payments: syncPaymentsToLineTotal(line.payments ?? [], lineTotal, { resizeSingle: true }),
              };
            })()
          : line
      );
      const { nextCart, shortfalls } = mergePaidWithFreebies(nextPaid);
      if (shortfalls.length > 0) {
        queueMicrotask(() => {
          setFreebieShortfall((current) => current ?? shortfalls[0]);
        });
      }
      return nextCart;
    });
  };

  const decrementLine = (variantId: string) => {
    setCart((prev) => {
      const paid = prev.filter((line) => !line.isFreebie);
      const nextPaid = paid.map((line) =>
        line.variantId === variantId
          ? (() => {
              const quantity = Math.max(1, line.quantity - 1);
              const lineTotal =
                Math.round(line.unitPrice * quantity * 100) / 100;
              return {
                ...line,
                quantity,
                payments: syncPaymentsToLineTotal(line.payments ?? [], lineTotal, { resizeSingle: true }),
              };
            })()
          : line
      );
      const { nextCart } = mergePaidWithFreebies(nextPaid);
      return nextCart;
    });
  };

  const setLineQuantity = (variantId: string, quantity: number) => {
    setCart((prev) => {
      const paid = prev.filter((line) => !line.isFreebie);
      const target = paid.find((line) => line.variantId === variantId);
      if (!target) return prev;
      const stock = stockForVariant(variantId);
      const nextQty = Math.max(
        1,
        Math.min(Math.floor(quantity), stock > 0 ? stock : 1)
      );
      if (quantity > stock) {
        toast.error("Not enough stock");
      }
      if (nextQty === target.quantity && target.maxStock === stock) {
        return prev;
      }
      const nextPaid = paid.map((line) =>
        line.variantId === variantId
          ? (() => {
              const lineTotal =
                Math.round(line.unitPrice * nextQty * 100) / 100;
              return {
                ...line,
                quantity: nextQty,
                maxStock: stock,
                payments: syncPaymentsToLineTotal(line.payments ?? [], lineTotal, { resizeSingle: true }),
              };
            })()
          : line
      );
      const { nextCart, shortfalls } = mergePaidWithFreebies(nextPaid);
      if (shortfalls.length > 0) {
        queueMicrotask(() => {
          setFreebieShortfall((current) => current ?? shortfalls[0]);
        });
      }
      return nextCart;
    });
  };

  const removeLine = (variantId: string, isFreebie = false) => {
    if (isFreebie) {
      const nextIgnored = new Set(ignoredFreebieVariantIds);
      nextIgnored.add(variantId);
      const nextAlternates = alternateFreebies.filter(
        (l) => l.variantId !== variantId
      );
      setIgnoredFreebieVariantIds(nextIgnored);
      setAlternateFreebies(nextAlternates);
      const paid = cart.filter((l) => !l.isFreebie);
      applyCartWithFreebies(
        paid,
        nextIgnored,
        resolvedFreebieShortfalls,
        nextAlternates
      );
      return;
    }

    setCart((prev) => {
      const paidOnly = prev.filter(
        (line) => !(line.variantId === variantId && !line.isFreebie)
      );
      const { nextCart } = mergePaidWithFreebies(paidOnly);
      return nextCart;
    });
  };

  const clearCart = () => {
    setCart([]);
    resetSaleExtras();
    clearPosCheckoutDraft(saleChannel, saleLock);
  };

  const handleContinueWithoutFreebie = () => {
    if (!freebieShortfall) return;
    const nextIgnored = new Set(ignoredFreebieVariantIds);
    nextIgnored.add(freebieShortfall.variantId);
    const nextResolved = new Set(resolvedFreebieShortfalls);
    nextResolved.add(freebieShortfall.variantId);
    setIgnoredFreebieVariantIds(nextIgnored);
    setResolvedFreebieShortfalls(nextResolved);
    setFreebieShortfall(null);
    const paid = cart.filter((line) => !line.isFreebie);
    applyCartWithFreebies(
      paid,
      nextIgnored,
      nextResolved,
      alternateFreebies
    );
  };

  const handleChooseAlternateFreebie = () => {
    setFreebiePickerOpen(true);
  };

  const handleSelectAlternateFreebie = (row: VariantWithStock) => {
    if (!freebieShortfall) return;
    const missing = Math.max(
      0,
      freebieShortfall.needed - freebieShortfall.available
    );
    const stock = stockForVariant(row.id);
    if (stock <= 0) {
      toast.error("Selected variant is out of stock");
      return;
    }
    const product = catalogProducts.find((p) => p.id === row.productId);
    const variantLabel = formatVariantLabel(row, product?.options ?? []);
    const qty = Math.min(
      missing > 0 ? missing : freebieShortfall.needed,
      stock
    );

    const nextResolved = new Set(resolvedFreebieShortfalls);
    nextResolved.add(freebieShortfall.variantId);
    const alternateLine: PosCartLine = {
      productId: row.productId,
      variantId: row.id,
      productName: row.productName,
      variantLabel,
      cashPrice: 0,
      retailPrice: 0,
      retailFromCatalog: true,
      unitPrice: 0,
      quantity: qty,
      maxStock: stock,
      isFreebie: true,
      freebieSourceCategoryIds: freebieShortfall.sourceCategoryIds,
      ...defaultCartLinePayment(),
      payments: [],
    };
    const nextAlternates = [
      ...alternateFreebies.filter((l) => l.variantId !== row.id),
      alternateLine,
    ];
    setResolvedFreebieShortfalls(nextResolved);
    setAlternateFreebies(nextAlternates);
    setFreebieShortfall(null);
    setFreebiePickerOpen(false);
    const paid = cart.filter((line) => !line.isFreebie);
    applyCartWithFreebies(
      paid,
      ignoredFreebieVariantIds,
      nextResolved,
      nextAlternates
    );
  };

  const branchSelectLabel = (value: string | null) => {
    if (!value) return null;
    const branch = branches.find((b) => b.id === value);
    return branch ? `${branch.name} (${branch.code})` : null;
  };

  if (loadingBootstrap) {
    return (
      <p className="text-muted-foreground">
        {isWholesale
          ? "Loading wholesale point of sale..."
          : "Loading point of sale..."}
      </p>
    );
  }

  if (branches.length === 0) {
    return (
      <p className="text-muted-foreground">
        {isWholesale
          ? "No wholesale-capable branch found. Enable Supports wholesale on a branch first."
          : "Create a branch before using POS."}
      </p>
    );
  }

  if (
    isWholesale &&
    !isElevatedAdmin &&
    assignedBranchId &&
    !branches.some((b) => b.id === assignedBranchId)
  ) {
    return (
      <p className="text-muted-foreground">
        Your assigned branch does not support wholesale sales.
      </p>
    );
  }

  if (saleLock && (lockDenied || !activeBranch)) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {lockDenied
            ? "You cannot record a sale for this branch."
            : "That branch is not available."}
        </p>
        <LinkButton
          href={dailySalesReportPath(saleLock, saleChannel)}
          variant="outline"
        >
          Back to daily {isWholesale ? "wholesale" : "sales"}
        </LinkButton>
      </div>
    );
  }

  const openCheckout = () => {
    if (cart.length === 0 || !activeBranch) return;
    const lines = cart.map((line) => ensureCartLinePaymentFields(line));
    savePosCheckoutDraft(
      {
        saleChannel,
        branchId: activeBranch.id,
        branchName: activeBranch.name,
        lines,
        paymentMethod,
        customerType,
        isDelivery,
        customer,
        appliedVoucher,
        voucherAppliedOverride: null,
        voucherCodeInput,
        paymentGroups: defaultPaymentGroupsForLines(lines),
        savedAt: Date.now(),
      },
      saleLock
    );
    setMobileCartOpen(false);
    router.push(
      saleLock
        ? lockedPosCheckoutPath(saleLock, saleChannel)
        : posCheckoutPath(saleChannel)
    );
  };

  const cartPanel = (
    <PosCartPanel
      lines={cart}
      charging={false}
      saleChannel={saleChannel}
      onIncrement={incrementLine}
      onDecrement={decrementLine}
      onQuantityChange={isWholesale ? setLineQuantity : undefined}
      onRemove={removeLine}
      onClear={clearCart}
      onContinue={openCheckout}
      className="h-full"
    />
  );

  const mobileCartPanel = (
    <PosCartPanel
      lines={cart}
      charging={false}
      saleChannel={saleChannel}
      onIncrement={incrementLine}
      onDecrement={decrementLine}
      onQuantityChange={isWholesale ? setLineQuantity : undefined}
      onRemove={removeLine}
      onClear={clearCart}
      onContinue={openCheckout}
      onClose={() => setMobileCartOpen(false)}
      className="h-full"
    />
  );

  return (
    <div
      className={
        isCashier
          ? "-m-4 flex h-[calc(100dvh-3.5rem-4rem)] flex-col md:-m-6 sm:h-[calc(100dvh-4rem-4rem)] lg:h-[calc(100dvh-4rem)]"
          : "-m-4 flex h-[calc(100dvh-3.5rem-4rem)] flex-col md:-m-6 lg:h-[calc(100dvh-4rem)]"
      }
    >
      <div className="flex items-center justify-between gap-3 border-b bg-background px-4 py-2 sm:py-3">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-bold sm:text-xl">
            {isWholesale ? "Wholesale POS" : "Point of sale"}
          </h1>
          {saleLock ? (
            <p className="truncate text-xs text-muted-foreground sm:text-sm">
              {formatDateInputLabel(saleLock.saleDate)}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {saleLock ? (
            <LinkButton
              href={dailySalesReportPath(saleLock, saleChannel)}
              variant="outline"
              size="sm"
            >
              <span className="sm:hidden">Back</span>
              <span className="hidden sm:inline">
                Back to daily {isWholesale ? "wholesale" : "sales"}
              </span>
            </LinkButton>
          ) : isElevatedAdmin ? (
            <Select
              value={selectedBranchId}
              onValueChange={(v) => setSelectedBranchId(v ?? "")}
            >
              <SelectTrigger className="h-8 w-[9.5rem] sm:h-9 sm:w-56">
                <SelectValue placeholder="Select branch">
                  {(value) => branchSelectLabel(value as string | null)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={branch.id}>
                    {branch.name} ({branch.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="max-w-[10rem] truncate text-sm font-medium text-muted-foreground sm:max-w-none">
              {activeBranch?.name ?? "No branch"}
            </p>
          )}
        </div>
      </div>
      {saleLock ? (
        <div className="border-b bg-muted/40 px-4 py-2 text-sm">
          This sale is recorded for{" "}
          <span className="font-medium">
            {formatDateInputLabel(saleLock.saleDate)}
          </span>{" "}
          at{" "}
          <span className="font-medium">
            {activeBranch?.name ?? "this branch"}
          </span>
          . Date and branch cannot be changed.
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="space-y-2 border-b px-4 py-2 sm:space-y-3 sm:py-3">
            <div className="flex gap-2 overflow-x-auto pb-0.5">
              <Button
                type="button"
                size="sm"
                variant={
                  selectedCategoryId === ALL_CATEGORIES_ID
                    ? "default"
                    : "outline"
                }
                className="shrink-0"
                onClick={() => {
                  setSelectedCategoryId(ALL_CATEGORIES_ID);
                  setSearch("");
                }}
              >
                All categories
              </Button>
              {categories.length === 0 ? null : (
                categories.map((category) => {
                  const active = category.id === selectedCategoryId;
                  return (
                    <Button
                      key={category.id}
                      type="button"
                      size="sm"
                      variant={active ? "default" : "outline"}
                      className="shrink-0"
                      onClick={() => {
                        setSelectedCategoryId(category.id);
                        setSearch("");
                      }}
                    >
                      {category.name}
                    </Button>
                  );
                })
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1 max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder={
                    selectedCategoryId === ALL_CATEGORIES_ID
                      ? "Search products..."
                      : "Search in this category..."
                  }
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Select
                value={catalogSort}
                onValueChange={(value) => {
                  if (
                    value === "default" ||
                    value === "stock-asc" ||
                    value === "stock-desc" ||
                    value === "price-asc" ||
                    value === "price-desc"
                  ) {
                    setCatalogSort(value);
                  }
                }}
              >
                <SelectTrigger
                  className="w-full sm:w-[11.5rem]"
                  aria-label="Sort products"
                >
                  <SelectValue>
                    {(value) => {
                      switch (value) {
                        case "stock-asc":
                          return "Stock: low → high";
                        case "stock-desc":
                          return "Stock: high → low";
                        case "price-asc":
                          return "Price: low → high";
                        case "price-desc":
                          return "Price: high → low";
                        default:
                          return "In stock, then name";
                      }
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="default">In stock, then name</SelectItem>
                  <SelectItem value="stock-desc">Stock: high → low</SelectItem>
                  <SelectItem value="stock-asc">Stock: low → high</SelectItem>
                  <SelectItem value="price-desc">Price: high → low</SelectItem>
                  <SelectItem value="price-asc">Price: low → high</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div
            ref={productListRef}
            className="min-h-0 flex-1 overflow-y-auto p-4"
          >
            {loadingCategory && !categoryCache[selectedCategoryId] ? (
              <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
                Loading products...
              </div>
            ) : filteredVariants.length === 0 ? (
              <p className="py-16 text-center text-muted-foreground">
                {selectedCategoryId === ALL_CATEGORIES_ID
                  ? "No selling variants for the selected branch."
                  : "No selling variants in this category for the selected branch."}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {pagedVariants.map((row) => (
                  <PosCatalogVariantCard
                    key={row.id}
                    row={row}
                    product={productsById.get(row.productId)}
                    catalogImageSource={catalogImageSource}
                    cart={cart}
                    findStockBasePath={
                      isCashier
                        ? "/admin/cashier/find-stock"
                        : isElevatedAdmin
                          ? "/admin/find-stock"
                          : null
                    }
                    isWholesale={isWholesale}
                    paymentMethod={paymentMethod}
                    promoMap={promoMap}
                    onAdd={addVariant}
                    onPreviewImage={(url, title) =>
                      setImagePreview({ url, title })
                    }
                    pendingRequest={pendingAssortmentVariantIds.has(row.id)}
                    requesting={requestingVariantId === row.id}
                    canRequest={canEditStock && !isElevatedAdmin}
                    canAssign={isElevatedAdmin}
                    onRequest={(item) => {
                      void requestAssignment(item);
                    }}
                    onAssign={openAssign}
                  />
                ))}
              </div>
            )}
          </div>

          {filteredVariants.length > 0 ? (
            <div className="shrink-0 border-t bg-background px-3 py-1.5 sm:px-4 sm:py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-xs tabular-nums text-muted-foreground sm:text-sm">
                  {`${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, total)} of ${total}`}
                </p>
                <TablePagination
                  page={safePage}
                  totalPages={totalPages}
                  total={total}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  compact
                  className="shrink-0 sm:[&_button]:h-8"
                />
              </div>
            </div>
          ) : null}

          {cartCount > 0 ? (
            <div className="shrink-0 border-t bg-background px-3 py-2 lg:hidden">
              <Button
                type="button"
                className="h-10 w-full text-sm"
                onClick={() => setMobileCartOpen(true)}
              >
                Cart · {cartCount} ·{" "}
                {formatCurrency(
                  cart.reduce(
                    (sum, line) =>
                      sum +
                      (isWholesale ? line.unitPrice : line.cashPrice) *
                        line.quantity,
                    0
                  )
                )}
              </Button>
            </div>
          ) : null}
        </div>

        <aside className="hidden w-[360px] shrink-0 border-l lg:block xl:w-[400px]">
          {cartPanel}
        </aside>
      </div>

      <Sheet open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <SheetContent
          side="bottom"
          className="flex h-[85dvh] flex-col gap-0 p-0 sm:max-w-none"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Current sale</SheetTitle>
          </SheetHeader>
          {mobileCartPanel}
        </SheetContent>
      </Sheet>

      <FreebieShortfallDialog
        open={Boolean(freebieShortfall) && !freebiePickerOpen}
        shortfall={freebieShortfall}
        onContinueWithout={handleContinueWithoutFreebie}
        onChooseAnother={handleChooseAlternateFreebie}
      />

      <VariantSearchDialog
        open={freebiePickerOpen}
        onOpenChange={(open) => {
          setFreebiePickerOpen(open);
          if (!open && freebieShortfall) {
            // Keep shortfall dialog available if they cancel picker
          }
        }}
        variants={allBranchVariants.filter((row) => stockForVariant(row.id) > 0)}
        products={catalogProducts}
        title="Choose freebie variant"
        description="Pick another in-stock variant to give as the freebie"
        stockLabel={(stock) => `Stock ${stock}`}
        onSelect={handleSelectAlternateFreebie}
      />

      <Dialog
        open={Boolean(imagePreview)}
        onOpenChange={(open) => {
          if (!open) setImagePreview(null);
        }}
      >
        <DialogContent className="gap-3 sm:max-w-3xl">
          <DialogHeader className="pr-8 text-left">
            <DialogTitle className="truncate text-base sm:text-lg">
              {imagePreview?.title ?? "Product image"}
            </DialogTitle>
          </DialogHeader>
          {imagePreview ? (
            <div className="flex max-h-[min(80vh,40rem)] items-center justify-center overflow-hidden rounded-lg bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imagePreview.url}
                alt={imagePreview.title}
                className="max-h-[min(80vh,40rem)] w-full object-contain"
              />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <AssignVariantStockDialog
        open={assignTarget != null}
        onOpenChange={(open) => {
          if (!open) setAssignTarget(null);
        }}
        target={assignTarget}
        branches={branches}
        onAssigned={reloadInventory}
      />
    </div>
  );
}
