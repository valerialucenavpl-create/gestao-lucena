// Gravação de produtos no Supabase — usada pelo catálogo (Produtos) e pelo
// "Produto único" criado direto no orçamento.
import type { Product, ProductCompositionItem } from "../types";
import { supabase } from "../services/supabase";

const normalizeComposition = (value: unknown): ProductCompositionItem[] => {
  if (Array.isArray(value)) return value as ProductCompositionItem[];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as ProductCompositionItem[]) : [];
    } catch {
      return [];
    }
  }
  return [];
};

const normalizeMarginByColor = (value: unknown): Record<string, number> | undefined => {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const result: Record<string, number> = {};
  Object.entries(parsed as Record<string, unknown>).forEach(([key, val]) => {
    const num = Number(val);
    if (key && Number.isFinite(num)) result[key] = num;
  });
  return Object.keys(result).length > 0 ? result : undefined;
};

export const normalizeProductRow = (row: Record<string, unknown>): Product => ({
  ...(row as unknown as Product),
  id: String(row?.id ?? ""),
  name: String(row?.name ?? ""),
  category: String(row?.category || (row as any)?.productCategory || (row as any)?.productcategory || row?.product_category || ""),
  productCategory: String(row?.productCategory ?? (row as any)?.productcategory ?? row?.product_category ?? ""),
  productType: String(row?.productType ?? (row as any)?.producttype ?? row?.product_type ?? ""),
  productSubCategory1: String(
    row?.productSubCategory1 ?? (row as any)?.productsubcategory1 ?? row?.product_sub_category_1 ?? ""
  ),
  productSubCategory2: String(
    row?.productSubCategory2 ?? (row as any)?.productsubcategory2 ?? row?.product_sub_category_2 ?? ""
  ),
  image: String(row?.image ?? (row as any)?.photo_url ?? ""),
  composition: normalizeComposition(row?.composition),
  desiredProfitMargin: Number(
    row?.desiredProfitMargin ?? (row as any)?.desiredprofitmargin ?? row?.desired_profit_margin ?? 0
  ),
  marginByColor: normalizeMarginByColor(
    (row as any)?.marginByColor ?? (row as any)?.marginbycolor ?? (row as any)?.margin_by_color
  ),
  minProfitValue: Number(
    row?.minProfitValue ?? (row as any)?.minprofitvalue ?? row?.min_profit_value ?? 0
  ),
  fixedSalePrice: Number(
    row?.fixedSalePrice ?? (row as any)?.fixedsaleprice ?? row?.fixed_sale_price ?? 0
  ),
  fixedSalePriceByColor: normalizeMarginByColor(
    (row as any)?.fixedSalePriceByColor ?? (row as any)?.fixedsalepricebycolor ?? (row as any)?.fixed_sale_price_by_color
  ),
  pricePerSqmByColor: normalizeMarginByColor(
    (row as any)?.pricePerSqmByColor ?? (row as any)?.pricepersqmbycolor ?? (row as any)?.price_per_sqm_by_color
  ),
  laborCost: Number(row?.laborCost ?? (row as any)?.laborcost ?? row?.labor_cost ?? 0),
  productionHours: Number(row?.productionHours ?? (row as any)?.productionhours ?? row?.production_hours ?? 0),
  assemblyHours: Number(row?.assemblyHours ?? (row as any)?.assemblyhours ?? row?.assembly_hours ?? 0),
  hourlyRate: Number(row?.hourlyRate ?? (row as any)?.hourlyrate ?? row?.hourly_rate ?? 0),
  fixedCostRate: Number(row?.fixedCostRate ?? (row as any)?.fixedcostrate ?? row?.fixed_cost_rate ?? 0),
  quantityReference: Number(row?.quantityReference ?? (row as any)?.quantityreference ?? row?.quantity_reference ?? 1),
  selectedCategoryColor: String(
    row?.selectedCategoryColor ?? (row as any)?.selectedcategorycolor ?? row?.selected_category_color ?? ""
  ),
  referenceWidthMm: Number(row?.referenceWidthMm ?? (row as any)?.referencewidthmm ?? row?.reference_width_mm ?? 0),
  referenceHeightMm: Number(row?.referenceHeightMm ?? (row as any)?.referenceheightmm ?? row?.reference_height_mm ?? 0),
  widthIncrement: Number(row?.widthIncrement ?? (row as any)?.widthincrement ?? row?.width_increment ?? 0),
  heightIncrement: Number(row?.heightIncrement ?? (row as any)?.heightincrement ?? row?.height_increment ?? 0),
  professionalCount: Number(row?.professionalCount ?? (row as any)?.professionalcount ?? 0),
  professionalHours: Number(row?.professionalHours ?? (row as any)?.professionalhours ?? 0),
  professionalRate: Number(row?.professionalRate ?? (row as any)?.professionalrate ?? 0),
  helperCount: Number(row?.helperCount ?? (row as any)?.helpercount ?? 0),
  helperHours: Number(row?.helperHours ?? (row as any)?.helperhours ?? 0),
  helperRate: Number(row?.helperRate ?? (row as any)?.helperrate ?? 0),
  instProfCount: Number(row?.instProfCount ?? (row as any)?.instprofcount ?? 0),
  instProfInstHours: Number(row?.instProfInstHours ?? (row as any)?.instprofinsthours ?? 0),
  instProfRate: Number(row?.instProfRate ?? (row as any)?.instprofrate ?? 0),
  instHelpCount: Number(row?.instHelpCount ?? (row as any)?.insthelpcount ?? 0),
  instHelpInstHours: Number(row?.instHelpInstHours ?? (row as any)?.insthelpinsthours ?? 0),
  instHelpRate: Number(row?.instHelpRate ?? (row as any)?.insthelprate ?? 0),
  laborSector: String(row?.laborSector ?? (row as any)?.laborsector ?? ""),
  isUnique: Boolean((row as any)?.is_unique ?? (row as any)?.isUnique ?? false),
} as Product);

const PRODUCTS_BAD_COLS_KEY = "products_bad_columns_v4";

const getCachedBadColumns = (): Set<string> => {
  try {
    const raw = sessionStorage.getItem(PRODUCTS_BAD_COLS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch { return new Set(); }
};

const cacheBadColumns = (cols: Set<string>) => {
  try { sessionStorage.setItem(PRODUCTS_BAD_COLS_KEY, JSON.stringify(Array.from(cols))); } catch {}
};

export const saveProductWithFallback = async (
  mode: "insert" | "update",
  payload: Record<string, unknown>,
  productId?: string
) => {
  const removedColumns = new Set<string>(getCachedBadColumns());
  let safePayload = { ...payload };
  removedColumns.forEach((col) => delete safePayload[col]);

  for (let attempt = 0; attempt < 25; attempt++) {
    const result =
      mode === "update"
        ? await supabase
            .from("products")
            .update(safePayload)
            .eq("id", productId as any)
            .select()
            .single()
        : await supabase.from("products").insert(safePayload).select().single();

    if (!result.error) {
      // is_unique nunca vai pro cache: depois de rodar o SQL tem que voltar a valer.
      cacheBadColumns(new Set(Array.from(removedColumns).filter((c) => c !== "is_unique")));
      return {
        ok: true as const,
        data: (result as any).data,
        removedColumns: Array.from(removedColumns),
      };
    }

    const message = String(result.error.message || "");
    const unknownColumnMatch =
      message.match(/Could not find the '([^']+)' column/i) ||
      message.match(/column "([^"]+)" does not exist/i);

    if (unknownColumnMatch?.[1]) {
      const invalidColumn = String(unknownColumnMatch[1]);
      removedColumns.add(invalidColumn);
      delete safePayload[invalidColumn];
      continue;
    }

    return {
      ok: false as const,
      error: result.error,
      removedColumns: Array.from(removedColumns),
    };
  }

  return {
    ok: false as const,
    error: { message: "Não foi possível salvar o produto após várias tentativas." },
    removedColumns: Array.from(removedColumns),
  };
};

export const showProductPersistenceWarning = (removedColumns: string[]) => {
  const criticalColumns = removedColumns.filter((column) =>
    [
      "composition",
      "image",
      "productCategory",
      "product_category",
      "productType",
      "product_type",
      "productSubCategory1",
      "product_sub_category_1",
      "productSubCategory2",
      "product_sub_category_2",
      "desiredProfitMargin",
      "desired_profit_margin",
      "marginByColor",
      "margin_by_color",
      "minProfitValue",
      "min_profit_value",
      "fixedSalePrice",
      "fixed_sale_price",
      "fixedSalePriceByColor",
      "fixed_sale_price_by_color",
      "pricePerSqmByColor",
      "price_per_sqm_by_color",
      "unavailableColors",
      "referenceWidthMm",
      "reference_width_mm",
      "referenceHeightMm",
      "reference_height_mm",
      "widthIncrement",
      "heightIncrement",
      "professionalCount",
      "professionalHours",
      "professionalRate",
      "helperCount",
      "helperHours",
      "helperRate",
      "instProfCount",
      "instProfInstHours",
      "instProfRate",
      "instHelpCount",
      "instHelpInstHours",
      "instHelpRate",
      "laborSector",
    ].includes(column)
  );

  if (criticalColumns.length === 0) return;

  alert(
    `O Supabase salvou o produto, mas ignorou estes campos porque a tabela products ainda não tem essas colunas: ${criticalColumns.join(", ")}. Por isso foto, composição e medidas podem sumir ao recarregar.`
  );
};

// Payload do insert/update — mesmas chaves que a tabela products já usa.
export const buildProductPayload = (productData: Omit<Product, "id">): Record<string, unknown> => ({
  name: productData.name,
  category: productData.category || "",
  productCategory: productData.productCategory || "",
  productType: productData.productType || "",
  productSubCategory1: productData.productSubCategory1 || "",
  productSubCategory2: productData.productSubCategory2 || "",
  composition: productData.composition || [],
  image: productData.image || "",
  desiredProfitMargin: Number(productData.desiredProfitMargin || 0),
  marginByColor: productData.marginByColor && Object.keys(productData.marginByColor).length > 0
    ? productData.marginByColor
    : null,
  minProfitValue: Number(productData.minProfitValue || 0),
  fixedSalePrice: Number(productData.fixedSalePrice || 0),
  fixedSalePriceByColor: productData.fixedSalePriceByColor && Object.keys(productData.fixedSalePriceByColor).length > 0
    ? productData.fixedSalePriceByColor
    : null,
  pricePerSqmByColor: productData.pricePerSqmByColor && Object.keys(productData.pricePerSqmByColor).length > 0
    ? productData.pricePerSqmByColor
    : null,
  unavailableColors: productData.unavailableColors && productData.unavailableColors.length > 0
    ? productData.unavailableColors
    : null,
  laborCost: Number(productData.laborCost || 0),
  productionHours: Number(productData.productionHours || 0),
  assemblyHours: Number(productData.assemblyHours || 0),
  hourlyRate: Number(productData.hourlyRate || 0),
  professionalCount: Number((productData as any).professionalCount || 0),
  professionalHours: Number((productData as any).professionalHours || 0),
  professionalRate: Number((productData as any).professionalRate || 0),
  helperCount: Number((productData as any).helperCount || 0),
  helperHours: Number((productData as any).helperHours || 0),
  helperRate: Number((productData as any).helperRate || 0),
  instProfCount: Number((productData as any).instProfCount || 0),
  instProfInstHours: Number((productData as any).instProfInstHours || 0),
  instProfRate: Number((productData as any).instProfRate || 0),
  instHelpCount: Number((productData as any).instHelpCount || 0),
  instHelpInstHours: Number((productData as any).instHelpInstHours || 0),
  instHelpRate: Number((productData as any).instHelpRate || 0),
  laborSector: String((productData as any).laborSector || ""),
  fixedCostRate: Number(productData.fixedCostRate || 0),
  quantityReference: Number(productData.quantityReference || 1),
  selectedCategoryColor: productData.selectedCategoryColor || "",
  referenceWidthMm: Number(productData.referenceWidthMm || 0),
  referenceHeightMm: Number(productData.referenceHeightMm || 0),
  widthIncrement: Number((productData as any).widthIncrement || 0),
  heightIncrement: Number((productData as any).heightIncrement || 0),
});

// Produto único (criado no orçamento). Sem a coluna is_unique o fallback
// gravaria um produto comum na grade fixa — nesse caso desfaz o insert.
export const createUniqueProduct = async (
  productData: Omit<Product, "id">
): Promise<{ ok: true; product: Product } | { ok: false; message: string }> => {
  const result = await saveProductWithFallback("insert", { ...buildProductPayload(productData), is_unique: true });
  if (!result.ok) {
    return { ok: false, message: String((result.error as any)?.message || "Erro desconhecido") };
  }
  if (result.removedColumns.includes("is_unique")) {
    if (result.data?.id != null) await supabase.from("products").delete().eq("id", result.data.id);
    return {
      ok: false,
      message: "Falta rodar no Supabase o SQL supabase/2026-11-04_produto_unico.sql (coluna is_unique).",
    };
  }
  showProductPersistenceWarning(result.removedColumns);
  return { ok: true, product: { ...normalizeProductRow(result.data as Record<string, unknown>), isUnique: true } };
};
