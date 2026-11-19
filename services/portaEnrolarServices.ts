// Porta de Enrolar — leitura/gravação da configuração, do frete de
// fornecedor e o cadastro inicial (matérias-primas + produto do catálogo).
import { supabase } from "./supabase";
import type { Product } from "../types";
import {
  PortaEnrolarConfig,
  getPortaCatalogo,
  mergePortaConfig,
  extraKey,
} from "../utils/portaEnrolar";
import { buildProductPayload, normalizeProductRow, saveProductWithFallback } from "../utils/productPersistence";
import { resolveMaterialPurchaseLengthMeters } from "../utils/materialPurchaseLength";

const MISSING_TABLE = /relation .* does not exist|could not find the table|schema cache/i;
export const SQL_PORTA = "supabase/2026-11-13_porta_enrolar.sql";

// ─────────────────────────── Configuração ───────────────────────────

export type LoadPortaConfigResult = {
  config: PortaEnrolarConfig;
  rowId: number | null;
  tableMissing: boolean;
  /** Quando as regras foram salvas pela última vez (ISO). */
  updatedAt?: string;
};

export const loadPortaConfig = async (): Promise<LoadPortaConfigResult> => {
  const { data, error } = await supabase
    .from("porta_enrolar_config")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error) {
    return { config: mergePortaConfig(null), rowId: null, tableMissing: MISSING_TABLE.test(error.message || "") };
  }
  const row = data?.[0];
  return {
    config: mergePortaConfig(row?.config || null),
    rowId: row?.id ?? null,
    tableMissing: false,
    updatedAt: row?.updated_at || undefined,
  };
};

export const savePortaConfig = async (config: PortaEnrolarConfig, rowId: number | null) => {
  const payload = { config, updated_at: new Date().toISOString() };
  const query = rowId
    ? supabase.from("porta_enrolar_config").update(payload).eq("id", rowId).select().single()
    : supabase.from("porta_enrolar_config").insert([payload]).select().single();
  const { data, error } = await query;
  if (error) return { ok: false as const, message: error.message };
  return { ok: true as const, rowId: Number(data.id) };
};

// ─────────────────────────── Preços (Matéria Prima) ───────────────────────────

export interface PortaMaterial {
  id: string;
  name: string;
  unit: string;
  /** Custo por unidade de uso (m, m², un) — já dividido pela barra, se houver. */
  cost: number;
  /** Valor gravado em Matéria Prima (variação "Padrão"), sem dividir pela barra. */
  rawCost: number;
  /** Metragem de compra (barra), se houver. */
  purchaseLengthMeters: number;
}

/** Custo de uma linha de inventory (variação "Padrão" ou a primeira). */
const rawCostFromRow = (row: any): number => {
  const variants: any[] = Array.isArray(row?.inventory_variants) ? row.inventory_variants : [];
  const variantName = (v: any) => String(v?.color_name ?? v?.name ?? v?.variant_name ?? v?.color ?? "").trim();
  const v = variants.find((x) => variantName(x).toUpperCase() === "PADRÃO") || variants[0];
  const raw = Number(v?.cost_price ?? v?.cost ?? v?.price ?? v?.value ?? 0);
  return raw > 0 ? raw : 0;
};

const materialCostFromRow = (row: any): number => {
  const variants: any[] = Array.isArray(row?.inventory_variants) ? row.inventory_variants : [];
  const variantName = (v: any) => String(v?.color_name ?? v?.name ?? v?.variant_name ?? v?.color ?? "").trim();
  const v = variants.find((x) => variantName(x).toUpperCase() === "PADRÃO") || variants[0];
  const raw = Number(v?.cost_price ?? v?.cost ?? v?.price ?? v?.value ?? 0);
  if (!(raw > 0)) return 0;
  // Mesma regra do orçamento: material comprado em barra (ex.: 6 m) tem o
  // custo da barra dividido pela metragem.
  const len = resolveMaterialPurchaseLengthMeters(row as Record<string, unknown>);
  const unit = String(row?.unit || "").trim().toLowerCase();
  if (len > 0 && unit === "m") return raw / len;
  return raw;
};

export const loadPortaMaterials = async (): Promise<PortaMaterial[]> => {
  const { data, error } = await supabase.from("inventory").select("*, inventory_variants(*)");
  if (error || !Array.isArray(data)) return [];
  return data
    .map((row: any) => ({
      id: String(row?.id ?? ""),
      name: String(row?.name ?? row?.material_name ?? "").trim(),
      unit: String(row?.unit ?? "un"),
      cost: materialCostFromRow(row),
      rawCost: rawCostFromRow(row),
      purchaseLengthMeters: resolveMaterialPurchaseLengthMeters(row as Record<string, unknown>),
    }))
    .filter((m) => m.id && m.name);
};

/** Preço por item da porta (key), conforme o vínculo item → matéria-prima. */
export const portaPrecosPorItem = (
  config: PortaEnrolarConfig,
  materials: PortaMaterial[]
): Record<string, number | undefined> => {
  const byId = new Map(materials.map((m) => [m.id, m]));
  const out: Record<string, number | undefined> = {};
  Object.entries(config.materiais).forEach(([key, id]) => {
    out[key] = byId.get(String(id))?.cost;
  });
  // Insumos extras: preço direto da matéria-prima escolhida.
  (config.extras || []).forEach((x) => {
    out[extraKey(x.id)] = byId.get(String(x.materialId))?.cost;
  });
  return out;
};

// ─────────────────────────── Taxa média da instalação ───────────────────────────
// Mesma conta do cadastro de Produto (ProductModal → "taxa média"): custo
// mensal médio por pessoa da função ÷ horas do mês, a partir da view
// v_custo_pessoal.
const normRole = (v: unknown) =>
  String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

export const loadInstallerHourlyRates = async (): Promise<{ professional: number; helper: number }> => {
  const [settingsRes, empRes] = await Promise.all([
    supabase.from("billing_settings").select("work_days, hours_per_day").order("updated_at", { ascending: false }).limit(1),
    supabase.from("v_custo_pessoal").select("total_monthly_cost, monthly_hours, role, headcount"),
  ]);
  const workDays = Number(settingsRes.data?.[0]?.work_days || 22);
  const hoursPerDay = Number(settingsRes.data?.[0]?.hours_per_day || 8);
  const rows = (empRes.data || []) as any[];
  const avgFor = (roles: string[]) => {
    const wanted = roles.map(normRole);
    const list = rows.filter((e) => wanted.includes(normRole(e.role)));
    const people = list.reduce((s, e) => s + (Number(e.headcount) || 1), 0);
    if (!people) return 0;
    const cost = list.reduce((s, e) => s + Number(e.total_monthly_cost || 0), 0);
    const hours = Number(list[0].monthly_hours || workDays * hoursPerDay || 176);
    return Number((cost / people / hours).toFixed(2));
  };
  return {
    professional: avgFor(["SERRALHEIRO DE PRODUÇÃO", "INSTALADOR"]),
    helper: avgFor(["AUXILIAR DE PRODUÇÃO", "AUXILIAR DE INSTALAÇÃO"]),
  };
};

// ─────────────────────────── Custos da empresa (para simular o preço) ───────────────────────────
// Mesmas fontes que o orçamento usa (NewQuote): despesas variáveis em % de
// Financeiro e o custo fixo geral = (despesas fixas + pessoal) ÷ meta de
// faturamento mensal.
export const loadCompanyCostRates = async (): Promise<{
  variable: { name: string; pct: number }[];
  globalFixedPct: number;
}> => {
  const [varRes, settingsRes, fixedRes, empRes] = await Promise.all([
    supabase.from("variable_expenses").select("*"),
    supabase.from("billing_settings").select("monthly_revenue_target").order("updated_at", { ascending: false }).limit(1),
    supabase.from("fixed_expenses").select("value"),
    supabase.from("v_custo_pessoal").select("total_monthly_cost"),
  ]);
  const variable = ((varRes.data as any[]) || [])
    // O banco grava "Percentual" (tela de Despesas Variáveis); o App aceita
    // também "percent" — mesma regra aqui.
    .filter((e) => {
      const t = String(e?.type || "").toLowerCase();
      return (t.includes("percent") || e?.type === "Percentual") && Number(e?.value) > 0;
    })
    .map((e) => ({ name: String(e.name || "Despesa variável"), pct: Number(e.value) }));
  const revenue = Number(settingsRes.data?.[0]?.monthly_revenue_target || 0);
  const fixed = ((fixedRes.data as any[]) || []).reduce((s, f) => s + Number(f.value || 0), 0);
  const emp = ((empRes.data as any[]) || []).reduce((s, e) => s + Number(e.total_monthly_cost || 0), 0);
  const globalFixedPct = revenue > 0 ? Number((((fixed + emp) / revenue) * 100).toFixed(2)) : 20;
  return { variable, globalFixedPct };
};

// ─────────────────────────── Frete de fornecedor ───────────────────────────

export interface SupplierFreight {
  id: string;
  supplier: string;
  city: string;
  carrier: string;
  valuePerKg: number;
  notes: string;
}

const normalizeSupplierFreight = (row: any): SupplierFreight => ({
  id: String(row.id),
  supplier: row.supplier || "",
  city: row.city || "",
  carrier: row.carrier || "",
  valuePerKg: Number(row.value_per_kg || 0),
  notes: row.notes || "",
});

export const loadSupplierFreights = async () => {
  const { data, error } = await supabase.from("supplier_freight").select("*").order("supplier");
  if (error) return { ok: false as const, tableMissing: MISSING_TABLE.test(error.message || ""), message: error.message };
  return { ok: true as const, data: (data || []).map(normalizeSupplierFreight) };
};

export const saveSupplierFreight = async (item: Omit<SupplierFreight, "id">, id?: string) => {
  const payload = {
    supplier: item.supplier.trim(),
    city: item.city.trim() || null,
    carrier: item.carrier.trim() || null,
    value_per_kg: Number(item.valuePerKg) || 0,
    notes: item.notes.trim() || null,
    updated_at: new Date().toISOString(),
  };
  const query = id
    ? supabase.from("supplier_freight").update(payload).eq("id", id).select().single()
    : supabase.from("supplier_freight").insert([payload]).select().single();
  const { data, error } = await query;
  if (error) return { ok: false as const, message: error.message };
  return { ok: true as const, data: normalizeSupplierFreight(data) };
};

export const deleteSupplierFreight = async (id: string) => {
  const { error } = await supabase.from("supplier_freight").delete().eq("id", id);
  return error ? { ok: false as const, message: error.message } : { ok: true as const };
};

// ─────────────────────────── Cadastro inicial ───────────────────────────
// Cria em Matéria Prima os itens da porta que ainda não estão vinculados,
// com o preço bruto inicial do fornecedor (variação "Padrão"). Usa o mesmo
// "tenta, e se a coluna não existir tira e tenta de novo" do InventoryForm,
// porque a tabela inventory tem nomes de coluna diferentes entre ambientes.

export const PORTA_MATERIAL_CATEGORY = "PORTA DE ENROLAR";

const unknownColumn = (message: string) =>
  message.match(/Could not find the '([^']+)' column/i)?.[1] || message.match(/column "([^"]+)" does not exist/i)?.[1];

const insertWithFallback = async (table: string, payload: Record<string, unknown>) => {
  const safe = { ...payload };
  for (let attempt = 0; attempt < 30; attempt++) {
    const { data, error } = await supabase.from(table).insert(safe).select().single();
    if (!error) return { ok: true as const, data };
    const col = unknownColumn(String(error.message || ""));
    if (col && col in safe) {
      delete safe[col];
      continue;
    }
    return { ok: false as const, message: error.message };
  }
  return { ok: false as const, message: `Não foi possível gravar em ${table}.` };
};

const ensureMaterialCategory = async (): Promise<number | null> => {
  const { data } = await supabase.from("material_categories").select("*");
  const found = (data || []).find(
    (c: any) => String(c.name || "").trim().toUpperCase() === PORTA_MATERIAL_CATEGORY
  );
  if (found) return Number(found.id);
  const r = await insertWithFallback("material_categories", { name: PORTA_MATERIAL_CATEGORY });
  return r.ok ? Number((r.data as any).id) : null;
};

// Cor "Padrão" na categoria PORTA DE ENROLAR — sem ela, a tela de Matéria
// Prima não mostra nenhuma cor pra clicar e adicionar o custo à mão.
const ensureCategoryColor = async (categoryId: number | null) => {
  if (!categoryId) return;
  const { data } = await supabase.from("category_colors").select("*").eq("category_id", categoryId);
  const has = (data || []).some((c: any) => String(c.color_name ?? c.name ?? "").trim().toUpperCase() === "PADRÃO");
  if (!has) await insertWithFallback("category_colors", { category_id: categoryId, color_name: "Padrão" });
};

// Mesmo payload e mesma ordem de tentativas do InventoryForm (array, sem
// .select()), que é o caminho que já funciona na tela de Matéria Prima.
const insertVariant = async (inventoryId: number, cost: number): Promise<{ ok: true } | { ok: false; message: string }> => {
  const strategies: Array<[string, string | null]> = [
    ["color_name", "cost_price"],
    ["name", "cost_price"],
    ["variant_name", "cost_price"],
    ["color", "cost_price"],
    ["color_name", "cost"],
    ["name", "cost"],
    ["color_name", null],
    ["name", null],
  ];
  let lastMessage = "erro desconhecido";
  for (const [colorCol, costCol] of strategies) {
    const row: Record<string, unknown> = { inventory_id: inventoryId, [colorCol]: "Padrão" };
    if (costCol) row[costCol] = cost;
    const { error } = await supabase.from("inventory_variants").insert([row]);
    if (!error) return { ok: true };
    lastMessage = String(error.message || lastMessage);
    if (!/column|schema cache/i.test(lastMessage)) break;
  }
  return { ok: false, message: lastMessage };
};

/**
 * Grava o custo de uma matéria-prima (variação "Padrão", ou a primeira que
 * existir). É o mesmo dado que aparece em Matéria Prima → Custos por cor,
 * então editar aqui ou lá dá no mesmo.
 */
export const setPortaMaterialCost = async (
  inventoryId: string,
  cost: number
): Promise<{ ok: true } | { ok: false; message: string }> => {
  const id = Number(inventoryId);
  const { data, error } = await supabase.from("inventory_variants").select("*").eq("inventory_id", id);
  if (error) return { ok: false, message: error.message };
  const rows = (data || []) as any[];
  const nameOf = (v: any) => String(v?.color_name ?? v?.name ?? v?.variant_name ?? v?.color ?? "").trim().toUpperCase();
  const target = rows.find((v) => nameOf(v) === "PADRÃO") || rows[0];
  if (!target) return insertVariant(id, cost);

  let lastMessage = "erro desconhecido";
  for (const col of ["cost_price", "cost", "price", "value"]) {
    if (!(col in target)) continue;
    const { error: upErr } = await supabase.from("inventory_variants").update({ [col]: cost }).eq("id", target.id);
    if (!upErr) return { ok: true };
    lastMessage = String(upErr.message || lastMessage);
  }
  return { ok: false, message: lastMessage };
};

/**
 * Itens da porta já vinculados que estão SEM nenhuma variação de custo
 * (ex.: cadastrados por uma versão anterior que não conseguiu gravar o preço):
 * grava a variação "Padrão" com o preço bruto inicial do fornecedor.
 */
export const fillMissingPortaPrices = async (
  config: PortaEnrolarConfig
): Promise<{ preenchidos: string[]; semPrecoInicial: string[]; erros: string[] }> => {
  const preenchidos: string[] = [];
  const semPrecoInicial: string[] = [];
  const erros: string[] = [];
  await ensureCategoryColor(await ensureMaterialCategory());

  const linked = getPortaCatalogo(config).filter((i) => config.materiais[i.key]);
  const ids = linked.map((i) => Number(config.materiais[i.key])).filter((n) => Number.isFinite(n));
  if (ids.length === 0) return { preenchidos, semPrecoInicial, erros };

  const { data, error } = await supabase.from("inventory_variants").select("inventory_id").in("inventory_id", ids);
  if (error) return { preenchidos, semPrecoInicial, erros: [`Não foi possível ler as variações: ${error.message}`] };
  const comVariacao = new Set((data || []).map((v: any) => Number(v.inventory_id)));

  for (const item of linked) {
    const id = Number(config.materiais[item.key]);
    if (comVariacao.has(id)) continue;
    if (!(Number(item.precoInicial) > 0)) {
      semPrecoInicial.push(item.nome);
      continue;
    }
    const r = await insertVariant(id, Number(item.precoInicial));
    if (r.ok) {
      preenchidos.push(item.nome);
      comVariacao.add(id);
    } else {
      erros.push(`${item.nome}: ${(r as { message: string }).message}`);
    }
  }
  return { preenchidos, semPrecoInicial, erros };
};

const UNIT_MAP: Record<string, string> = { "M²": "m²", MT: "m", UN: "un" };

export const seedPortaMaterials = async (
  config: PortaEnrolarConfig,
  existingMaterials: { id: string; name: string }[]
): Promise<{ materiais: Record<string, string>; criados: string[]; vinculados: string[]; erros: string[] }> => {
  const materiais = { ...config.materiais };
  const criados: string[] = [];
  const vinculados: string[] = [];
  const erros: string[] = [];
  const byName = new Map(existingMaterials.map((m) => [m.name.trim().toUpperCase(), m.id]));
  const categoryId = await ensureMaterialCategory();
  await ensureCategoryColor(categoryId);

  for (const item of getPortaCatalogo(config)) {
    if (materiais[item.key]) continue;
    const existing = byName.get(item.nome.trim().toUpperCase());
    if (existing) {
      materiais[item.key] = existing;
      vinculados.push(item.nome);
      continue;
    }
    const r = await insertWithFallback("inventory", {
      name: item.nome,
      unit: UNIT_MAP[item.unidade] || "un",
      category_id: categoryId,
      material_category_id: categoryId,
      usage_category: PORTA_MATERIAL_CATEGORY,
      category: PORTA_MATERIAL_CATEGORY,
      category_name: PORTA_MATERIAL_CATEGORY,
    });
    if (!r.ok) {
      erros.push(`${item.nome}: ${r.message}`);
      continue;
    }
    const id = Number((r.data as any).id);
    materiais[item.key] = String(id);
    criados.push(item.nome);
    const v = await insertVariant(id, Number(item.precoInicial || 0));
    if (!v.ok) erros.push(`${item.nome} (preço não gravado): ${(v as { message: string }).message}`);
  }
  return { materiais, criados, vinculados, erros };
};

export const PORTA_PRODUCT_NAME = "Porta de Enrolar Automática";

/** Cria o produto do catálogo que guarda margem / custo fixo / lucro mínimo da porta. */
export const createPortaProduct = async (): Promise<{ ok: true; product: Product } | { ok: false; message: string }> => {
  const productData: Omit<Product, "id"> = {
    name: PORTA_PRODUCT_NAME,
    category: PORTA_MATERIAL_CATEGORY,
    desiredProfitMargin: 20,
    composition: [],
    laborSector: "PORTAO",
  };
  const r = await saveProductWithFallback("insert", buildProductPayload(productData));
  if (!r.ok) return { ok: false, message: String((r.error as any)?.message || "Erro desconhecido") };
  return { ok: true, product: normalizeProductRow(r.data as Record<string, unknown>) };
};
