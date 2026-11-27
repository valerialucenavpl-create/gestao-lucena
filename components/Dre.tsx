import React, { useEffect, useMemo, useState } from "react";
import { CashFlowCategory, CashFlowEntry, CashFlowSettings, DreGroup, Product, Quote, Sale } from "../types";
import { getCashFlowCategories } from "../services/cashflowCategoriesServices";
import { getCashFlowSettings } from "../services/cashflowSettingsServices";
import { updateCashFlowEntry } from "../services/cashFlowServices";
import UnreliablePeriodBanner, { NotConferredTag } from "./common/UnreliablePeriodBanner";
import {
  Sector, SECTORS, SECTOR_COLORS, inferSector, parseItems, itemRevenue, itemCost, itemMaterialCost,
  cancelledQuoteIdsFrom, isCancelledSale, reliableStartOf, isPeriodUnreliable, timeToYmd,
  previousComparableRange, SECTOR_LABELS,
} from "../utils/salesReport";

// ─── Helpers ────────────────────────────────────────────────
const money = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: number) =>
  `${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const toNum = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const norm = (v: unknown) =>
  String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

const toISO = (d: Date) => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};
const ymdToTime = (ymd?: string) => {
  if (!ymd) return NaN;
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map((x) => Number(x));
  if (!y || !m || !d) return NaN;
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
};
const inRange = (ymd: string | undefined, fromT: number, toT: number) => {
  const t = ymdToTime(ymd);
  if (Number.isNaN(t)) return false;
  return t >= fromT && t <= toT;
};
const daysBetween = (fromT: number, toT: number) => Math.max(1, Math.round((toT - fromT) / 86400000) + 1);
const formatBR = (ymd?: string) => {
  if (!ymd) return "-";
  const [y, m, d] = String(ymd).slice(0, 10).split("-");
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
};

type Props = {
  quotes?: Quote[] | null;
  // Usado só pra saber quais pedidos tiveram a venda cancelada em Vendas
  // (o cancelamento fica em sales.status; o orçamento continua Aprovado).
  sales?: Sale[] | null;
  cashFlow?: CashFlowEntry[] | null;
  products?: Product[] | null;
  onUpdateQuote?: (u: any) => Promise<{ ok: boolean; error?: any }>;
  onCashFlowChanged?: () => Promise<void>;
  // Período único, controlado pela tela de Relatórios (mesmo filtro pras
  // outras abas) — a DRE só mantém internamente o toggle "Mensal".
  fromDate: string;
  toDate: string;
};

type CatKey = string; // `${type}||${category}||${subcategory}`

// Pedido que compõe uma linha da DRE (receita ou material de um setor).
type DetailQuote = { quote: Quote; value: number; date?: string };

const catKey = (type: string, category: string, subcategory: string) =>
  `${type}||${(category || "").trim()}||${(subcategory || "").trim()}`;

// Monta os grupos DRE de um conjunto de lançamentos de Caixa já filtrados
// dentro do período (Saída por competência; Entrada extra sem orcamento_id).
function buildDreGroups(entries: CashFlowEntry[], catMap: Map<CatKey, CashFlowCategory>) {
  const groups = new Map<DreGroup, { total: number; bySub: Map<string, { amount: number; entries: CashFlowEntry[] }> }>();
  const unmapped = new Map<string, { count: number; amount: number }>();

  for (const e of entries) {
    if (e.isTransfer) continue;
    const cat = catMap.get(catKey(e.type, e.category || "", e.subcategory || ""));
    const grupoDre = cat?.grupoDre;
    if (!cat) {
      const k = `${e.type}||${e.category || "(sem categoria)"}||${e.subcategory || "(sem subcategoria)"}`;
      const ex = unmapped.get(k);
      if (ex) { ex.count += 1; ex.amount += toNum(e.amount); }
      else unmapped.set(k, { count: 1, amount: toNum(e.amount) });
      continue;
    }
    if (!grupoDre || grupoDre === "NAO_ENTRA") continue;

    const g = groups.get(grupoDre) || { total: 0, bySub: new Map() };
    g.total += toNum(e.amount);
    const subKey = e.subcategory || "-";
    const sub = g.bySub.get(subKey) || { amount: 0, entries: [] };
    sub.amount += toNum(e.amount);
    sub.entries.push(e);
    g.bySub.set(subKey, sub);
    groups.set(grupoDre, g);
  }

  return { groups, unmapped };
}

const Dre: React.FC<Props> = ({ quotes, sales, cashFlow, products, onUpdateQuote, onCashFlowChanged, fromDate, toDate }) => {
  const now = new Date();
  const [viewMode, setViewMode] = useState<"periodo" | "mensal">("periodo");
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [expandedSub, setExpandedSub] = useState<string | null>(null);
  const [showSemCustoList, setShowSemCustoList] = useState(false);

  const [categoriesDb, setCategoriesDb] = useState<CashFlowCategory[]>([]);
  const [settings, setSettings] = useState<CashFlowSettings>({});
  // Sem o plano de contas nenhum lançamento do Caixa acha sua linha e a DRE
  // inteira mostra zero — por isso avisa em vez de zerar calada.
  const [planLoadFailed, setPlanLoadFailed] = useState(false);
  const [planReloadKey, setPlanReloadKey] = useState(0);

  useEffect(() => {
    const load = async () => {
      const [catRes, setRes] = await Promise.all([getCashFlowCategories(), getCashFlowSettings()]);
      if (catRes.ok && (catRes.data ?? []).length > 0) {
        setCategoriesDb(catRes.data ?? []);
        setPlanLoadFailed(false);
      } else {
        setPlanLoadFailed(true);
      }
      if (setRes.ok) setSettings(setRes.data ?? {});
    };
    load();
  }, [planReloadKey]);

  const catMap = useMemo(() => {
    const m = new Map<CatKey, CashFlowCategory>();
    for (const c of categoriesDb) m.set(catKey(c.type, c.category, c.subcategory), c);
    return m;
  }, [categoriesDb]);

  const qs = Array.isArray(quotes) ? quotes : [];
  const cf = Array.isArray(cashFlow) ? cashFlow : [];
  const ps = Array.isArray(products) ? products : [];
  const byId = useMemo(() => ps.reduce((a, p) => { a[String(p.id)] = p; return a; }, {} as Record<string, any>), [ps]);

  const recognitionField: "approvedAt" | "deliveredAt" =
    settings.saleRecognitionDate === "approval" ? "approvedAt" : "deliveredAt";

  // Venda cancelada não gera receita nem custo — nem a cancelada em Vendas
  // (o orçamento continua "Aprovado", só a venda fica "Cancelado").
  const cancelledQuoteIds = useMemo(() => cancelledQuoteIdsFrom(sales), [sales]);
  const reliableStart = reliableStartOf(settings);

  const buildPeriod = (fromT: number, toT: number) => {
    const recognizedQuotes = qs.filter((q) => {
      if (q.status !== "Aprovado" || isCancelledSale(q, cancelledQuoteIds)) return false;
      const d = (q as any)[recognitionField] as string | undefined;
      return inRange(d, fromT, toT);
    });

    const bySector: Record<Sector, number> = { VIDROS: 0, "ALUMÍNIO": 0, "MÁRMORE": 0, PORTÃO: 0 };
    // Detalhe pra abrir a linha na DRE: quanto cada pedido somou em cada setor.
    const revenueQuotesBySector: Record<Sector, DetailQuote[]> = { VIDROS: [], "ALUMÍNIO": [], "MÁRMORE": [], PORTÃO: [] };
    recognizedQuotes.forEach((q) => {
      const perSector: Partial<Record<Sector, number>> = {};
      parseItems((q as any).items).forEach((item: any) => {
        // item.price já é o total da linha (unitário × quantidade).
        const sec = inferSector(item, byId);
        const v = itemRevenue(item);
        bySector[sec] += v;
        perSector[sec] = (perSector[sec] || 0) + v;
      });
      (Object.entries(perSector) as [Sector, number][]).forEach(([sec, v]) => {
        if (v) revenueQuotesBySector[sec].push({ quote: q, value: v, date: (q as any)[recognitionField] });
      });
    });
    const extrasDetail = {
      frete: recognizedQuotes.reduce((s, q) => s + toNum((q as any).freight), 0),
      instalacao: recognizedQuotes.reduce((s, q) => s + toNum((q as any).installation), 0),
      diferenca: recognizedQuotes.reduce((s, q) => s + toNum((q as any).priceDifference), 0),
    };
    const revenueFromQuoteItems = SECTORS.reduce((s, sec) => s + bySector[sec], 0);
    const revenueExtras = recognizedQuotes.reduce(
      (s, q) => s + toNum((q as any).freight) + toNum((q as any).installation) + toNum((q as any).priceDifference),
      0
    );

    const materialMode = settings.materialCostMode || "budgeted";

    const cfNoQuote = cf.filter((e) => !e.orcamentoId && !e.isTransfer);
    const cfEntradaInPeriod = cfNoQuote.filter((e) => e.type === "Entrada" && inRange(e.date, fromT, toT));
    const cfSaidaInPeriod = cf.filter(
      (e) => e.type === "Saída" && !e.isTransfer && inRange(e.competenciaDate || e.date, fromT, toT)
    );

    // "compra de mercadorias" some da DRE no modo custo orçado (continua na
    // DFC normalmente) — no lugar entra "Material aplicado" pelo custo
    // orçado dos pedidos CONCLUÍDOS no período (não pelos reconhecidos por
    // aprovação, se essa for a regra de receita escolhida).
    const isCompraMercadorias = (e: CashFlowEntry) => (e.subcategory || "").trim().toLowerCase() === "compra de mercadorias";
    const comprasMercadorias = cfSaidaInPeriod.filter(isCompraMercadorias).reduce((s, e) => s + toNum(e.amount), 0);

    const materialQuotes = qs.filter(
      (q) => q.status === "Aprovado" && !isCancelledSale(q, cancelledQuoteIds) && inRange((q as any).deliveredAt, fromT, toT)
    );
    // Sem pedido concluído cadastrado no período (ex.: meses em que só se
    // usava o Caixa direto, antes de existir cadastro de pedidos), custo
    // orçado = zero — nesse caso NÃO tira "compra de mercadorias" do Custo
    // Direto, senão o mês fica com custo zerado escondendo compras reais.
    const useBudgetedMaterial = materialMode === "budgeted" && materialQuotes.length > 0;
    const cfSaidaForDre = useBudgetedMaterial ? cfSaidaInPeriod.filter((e) => !isCompraMercadorias(e)) : cfSaidaInPeriod;
    const materialAplicadoBySector: Record<Sector, number> = { VIDROS: 0, "ALUMÍNIO": 0, "MÁRMORE": 0, PORTÃO: 0 };
    const pedidosSemCustoOrcado: Quote[] = [];
    const materialQuotesBySector: Record<Sector, DetailQuote[]> = { VIDROS: [], "ALUMÍNIO": [], "MÁRMORE": [], PORTÃO: [] };
    materialQuotes.forEach((q) => {
      let quoteCost = 0;
      const perSector: Partial<Record<Sector, number>> = {};
      parseItems((q as any).items).forEach((item: any) => {
        // Só a parte de material — a mão de obra do custo orçado já está
        // nos salários (Despesas com Pessoal); somar aqui contava duas vezes.
        const sec = inferSector(item, byId);
        const m = itemMaterialCost(item);
        materialAplicadoBySector[sec] += m;
        perSector[sec] = (perSector[sec] || 0) + m;
        quoteCost += itemCost(item);
      });
      (Object.entries(perSector) as [Sector, number][]).forEach(([sec, v]) => {
        if (v) materialQuotesBySector[sec].push({ quote: q, value: v, date: (q as any).deliveredAt });
      });
      if (quoteCost === 0) pedidosSemCustoOrcado.push(q);
    });
    const materialAplicadoTotal = SECTORS.reduce((s, sec) => s + materialAplicadoBySector[sec], 0);
    const receitaPedidosSemCusto = pedidosSemCustoOrcado.reduce((s, q) => s + toNum(q.totalPrice), 0);

    const { groups: entradaGroups, unmapped: entradaUnmapped } = buildDreGroups(cfEntradaInPeriod, catMap);
    const { groups: saidaGroups, unmapped: saidaUnmapped } = buildDreGroups(cfSaidaForDre, catMap);

    const cfReceitaBrutaExtra = entradaGroups.get("RECEITA_BRUTA")?.total || 0;
    const outrasReceitas = entradaGroups.get("OUTRAS_RECEITAS")?.total || 0;
    const resultadoFinanceiroEntrada = entradaGroups.get("RESULTADO_FINANCEIRO")?.total || 0;
    const resultadoFinanceiroSaida = saidaGroups.get("RESULTADO_FINANCEIRO")?.total || 0;

    const receitaBruta = revenueFromQuoteItems + revenueExtras + cfReceitaBrutaExtra;
    const deducoes = saidaGroups.get("DEDUCOES")?.total || 0;
    // Devoluções ao cliente (Finanças do Pedido → Registrar devolução) ficam
    // em DEDUÇÕES → "devoluções de vendas": deduzem a receita bruta e saem
    // numa linha própria, nunca como despesa operacional.
    const devolucoes = saidaGroups.get("DEDUCOES")?.bySub.get("devoluções de vendas")?.amount || 0;
    const receitaLiquida = receitaBruta - deducoes;
    const custoDireto = (saidaGroups.get("CUSTO_DIRETO")?.total || 0) + (useBudgetedMaterial ? materialAplicadoTotal : 0);
    const lucroBruto = receitaLiquida - custoDireto;
    const despesaVariavel = saidaGroups.get("DESPESA_VARIAVEL")?.total || 0;
    const margemContribuicao = lucroBruto - despesaVariavel;
    const despesaPessoal = saidaGroups.get("DESPESA_PESSOAL")?.total || 0;
    const despesaFixa = saidaGroups.get("DESPESA_FIXA")?.total || 0;
    const resultadoOperacional = margemContribuicao - despesaPessoal - despesaFixa;
    const resultadoFinanceiro = resultadoFinanceiroEntrada - resultadoFinanceiroSaida;
    const lucroLiquido = resultadoOperacional + outrasReceitas + resultadoFinanceiro;

    const recebidoVendas = cf
      .filter((e) => e.type === "Entrada" && e.orcamentoId && !e.isTransfer && inRange(e.date, fromT, toT))
      .reduce((s, e) => s + toNum(e.amount), 0);

    const unmappedAll = new Map(entradaUnmapped);
    saidaUnmapped.forEach((v, k) => {
      const ex = unmappedAll.get(k);
      if (ex) { ex.count += v.count; ex.amount += v.amount; }
      else unmappedAll.set(k, v);
    });

    return {
      bySector, receitaBruta, revenueFromQuoteItems, revenueExtras, cfReceitaBrutaExtra,
      deducoes, devolucoes, receitaLiquida, custoDireto, lucroBruto, despesaVariavel, margemContribuicao,
      despesaPessoal, despesaFixa, resultadoOperacional, outrasReceitas, resultadoFinanceiro, lucroLiquido,
      entradaGroups, saidaGroups, recebidoVendas, unmappedAll, recognizedQuotesCount: recognizedQuotes.length,
      materialMode, useBudgetedMaterial, materialAplicadoBySector, materialAplicadoTotal, comprasMercadorias,
      pedidosSemCustoOrcado, receitaPedidosSemCusto,
      revenueQuotesBySector, extrasDetail, materialQuotesBySector,
    };
  };

  const fromT = ymdToTime(fromDate);
  const toT = ymdToTime(toDate);
  const current = useMemo(() => buildPeriod(fromT, toT), [fromT, toT, qs, cf, catMap, byId, recognitionField, cancelledQuoteIds]);

  const prevRange = useMemo(
    () => (Number.isNaN(fromT) || Number.isNaN(toT) ? null : previousComparableRange(timeToYmd(fromT), timeToYmd(toT))),
    [fromT, toT]
  );
  const prevFromT = prevRange ? ymdToTime(prevRange.from) : fromT;
  const prevPeriod = useMemo(() => {
    const prevToT = prevRange ? ymdToTime(prevRange.to) : fromT - 86400000;
    return buildPeriod(prevFromT, prevToT);
  }, [fromT, toT, qs, cf, catMap, byId, recognitionField, cancelledQuoteIds]);
  const prevLabel = prevRange ? `${formatBR(prevRange.from).slice(0, 5)} a ${formatBR(prevRange.to)}` : "período anterior";
  // Só compara quando o período anterior inteiro é posterior ao início dos
  // dados confiáveis (Configurações).
  const prevReliable = !isPeriodUnreliable(timeToYmd(prevFromT), reliableStart);

  // Alertas — antes ficavam na aba "Visão Geral" (removida), agora saem
  // direto da DRE e usam a meta única de margem líquida de Configurações.
  const dreAlerts = useMemo(() => {
    if (settings.targetNetMargin == null) return null;

    const despesasTotais = current.deducoes - current.devolucoes + current.custoDireto + current.despesaVariavel + current.despesaPessoal + current.despesaFixa;
    const despesasTotaisPrev = prevPeriod.deducoes - prevPeriod.devolucoes + prevPeriod.custoDireto + prevPeriod.despesaVariavel + prevPeriod.despesaPessoal + prevPeriod.despesaFixa;
    const expenseGrowth = prevReliable && despesasTotaisPrev > 0 ? ((despesasTotais - despesasTotaisPrev) / despesasTotaisPrev) * 100 : null;
    const revenueGrowth = prevReliable && prevPeriod.receitaBruta > 0 ? ((current.receitaBruta - prevPeriod.receitaBruta) / prevPeriod.receitaBruta) * 100 : null;
    const margemLiquidaPctLocal = current.receitaBruta > 0 ? (current.lucroLiquido / current.receitaBruta) * 100 : 0;

    const list: { type: "danger" | "warning"; msg: string }[] = [];
    if (current.lucroLiquido < 0 && current.receitaBruta > 0) {
      list.push({ type: "danger", msg: `Prejuízo no período: ${money(Math.abs(current.lucroLiquido))}.` });
    }
    if (current.receitaBruta > 0 && margemLiquidaPctLocal < settings.targetNetMargin!) {
      list.push({ type: "danger", msg: `Margem líquida abaixo da meta: ${pct(margemLiquidaPctLocal)} (meta: ${settings.targetNetMargin}%).` });
    }
    if (expenseGrowth !== null && expenseGrowth > 20) {
      list.push({ type: "warning", msg: `Despesas subiram ${pct(expenseGrowth)} em relação ao mesmo período anterior (${prevLabel}).` });
    }
    if (revenueGrowth !== null && revenueGrowth < -10) {
      list.push({ type: "warning", msg: `Faturamento caiu ${pct(Math.abs(revenueGrowth))} em relação ao mesmo período anterior (${prevLabel}).` });
    }
    if (current.receitaBruta > 0 && despesasTotais / current.receitaBruta > 0.85) {
      list.push({ type: "warning", msg: `Despesas representam ${pct((despesasTotais / current.receitaBruta) * 100)} da receita bruta. Ideal: abaixo de 85%.` });
    }
    return list;
  }, [current, prevPeriod, prevReliable, settings.targetNetMargin, prevLabel]);

  // Compras x Material aplicado — acumulado dos últimos 3 meses (fixo, não
  // segue o filtro de período escolhido acima).
  const last3Months = useMemo(() => {
    const from3 = new Date(now.getFullYear(), now.getMonth() - 2, 1).getTime();
    return buildPeriod(from3, now.getTime());
  }, [qs, cf, catMap, byId, recognitionField, settings.materialCostMode, cancelledQuoteIds]);

  const margemPorSetorEstimada = useMemo(() => {
    const base: Record<Sector, { revenue: number; cost: number }> = {
      VIDROS: { revenue: 0, cost: 0 }, "ALUMÍNIO": { revenue: 0, cost: 0 },
      "MÁRMORE": { revenue: 0, cost: 0 }, PORTÃO: { revenue: 0, cost: 0 },
    };
    qs.filter((q) => q.status === "Aprovado" && !isCancelledSale(q, cancelledQuoteIds) && inRange((q as any)[recognitionField], fromT, toT)).forEach((q) => {
      parseItems((q as any).items).forEach((item: any) => {
        const sector = inferSector(item, byId);
        base[sector].revenue += itemRevenue(item);
        base[sector].cost += itemCost(item);
      });
    });
    return SECTORS.map((s) => ({
      sector: s, revenue: base[s].revenue, cost: base[s].cost,
      margin: base[s].revenue > 0 ? ((base[s].revenue - base[s].cost) / base[s].revenue) * 100 : 0,
    }));
  }, [qs, byId, fromT, toT, recognitionField, cancelledQuoteIds]);

  const monthly = useMemo(() => {
    if (viewMode !== "mensal") return [];
    const months: { key: string; label: string; fromT: number; toT: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const from = new Date(d.getFullYear(), d.getMonth(), 1);
      const to = new Date(d.getFullYear(), d.getMonth() + 1, 0);
      months.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }),
        fromT: from.getTime(), toT: to.getTime(),
      });
    }
    return months.map((m) => ({
      ...m,
      data: buildPeriod(m.fromT, m.toT),
      notConferred: isPeriodUnreliable(timeToYmd(m.fromT), reliableStart),
    }));
  }, [viewMode, qs, cf, catMap, byId, recognitionField, cancelledQuoteIds, reliableStart]);

  // ── "Sem setor" — checagem de possível duplicidade ──
  // Lançamentos de venda no Caixa sem orcamento_id cuja descrição cite um nº
  // de orçamento ou nome de cliente que bate com um orçamento existente —
  // podem já estar contados via o orçamento em si, então vale checar.
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const semSetorEntries = useMemo(() => {
    const group = current.entradaGroups.get("RECEITA_BRUTA");
    if (!group) return [];
    const entries: CashFlowEntry[] = [];
    group.bySub.forEach((data) => entries.push(...data.entries));
    return entries.map((e) => {
      const desc = norm(e.description || "");
      const numMatch = (e.description || "").match(/n[ºo°]\s*(\d+)/i) || (e.description || "").match(/quote:(\d+)/i);
      let matched: Quote | undefined;
      if (numMatch) {
        const num = numMatch[1];
        matched = qs.find((q) => String(q.quoteNumber) === num || String(q.id) === num);
      }
      if (!matched) {
        matched = qs.find((q) => q.customerName && desc.includes(norm(q.customerName)) && norm(q.customerName).length > 3);
      }
      return { entry: e, matched };
    });
  }, [current, qs]);
  const possibleDuplicates = semSetorEntries.filter((r) => r.matched);

  const handleLinkToQuote = async (entry: CashFlowEntry, quoteId: string) => {
    setLinkingId(entry.id);
    try {
      const { id, ...rest } = entry;
      const r = await updateCashFlowEntry(id, { ...rest, orcamentoId: quoteId });
      if (!r.ok) {
        alert("Não foi possível vincular: " + (r.error?.message ?? "ver console"));
        return;
      }
      await onCashFlowChanged?.();
    } finally {
      setLinkingId(null);
    }
  };

  const pctOfRevenue = (v: number) => (current.receitaBruta > 0 ? pct((v / current.receitaBruta) * 100) : "—");
  const varPct = (curr: number, prev: number) => (prev !== 0 ? ((curr - prev) / Math.abs(prev)) * 100 : curr !== 0 ? 100 : 0);

  const margemContribuicaoPct = current.receitaBruta > 0 ? (current.margemContribuicao / current.receitaBruta) * 100 : 0;
  const margemLiquidaPct = current.receitaBruta > 0 ? (current.lucroLiquido / current.receitaBruta) * 100 : 0;
  const pontoEquilibrio =
    margemContribuicaoPct > 0
      ? (current.despesaPessoal + current.despesaFixa) / (margemContribuicaoPct / 100)
      : null;
  const faltaFaturar = pontoEquilibrio !== null ? Math.max(0, pontoEquilibrio - current.receitaBruta) : null;

  // ── PDF da DRE — completo: indicadores, comparação com o período anterior,
  // detalhamento de cada linha (o mesmo de quando a linha é aberta na tela)
  // e anexos com os pedidos e os lançamentos que formam cada valor.
  const handleExportPdf = () => {
    const esc = (s: unknown) =>
      String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
    const neg = (v: number) => (v < 0 ? ' class="neg"' : "");
    const pRB = (v: number) => (current.receitaBruta ? pct((v / current.receitaBruta) * 100) : "—");
    const varCell = (curr: number, prev: number, higherIsBetter: boolean) => {
      if (!prevReliable) return `<td class="num muted">—</td>`;
      if (!prev && !curr) return `<td class="num muted">—</td>`;
      const v = varPct(curr, prev);
      if (Math.abs(v) < 0.05) return `<td class="num muted">=</td>`;
      const good = higherIsBetter ? v > 0 : v < 0;
      return `<td class="num ${good ? "pos" : "neg"}">${v > 0 ? "▲" : "▼"} ${pct(Math.abs(v))}</td>`;
    };

    // Tabela principal
    const mainLine = (label: string, value: number, prevValue: number, higherIsBetter: boolean, bold = false) => `
      <tr${bold ? ' class="sub"' : ""}>
        <td>${label}</td>
        <td class="num${value < 0 ? " neg" : ""}">${money(value)}</td>
        <td class="num muted">${pRB(value)}</td>
        <td class="num muted">${prevReliable ? money(prevValue) : "—"}</td>
        ${varCell(value, prevValue, higherIsBetter)}
      </tr>`;
    const P = prevPeriod;
    const mainTable = `
      <table>
        <thead><tr><th>Linha</th><th class="num">Valor</th><th class="num">% Receita</th><th class="num">Período anterior</th><th class="num">Variação</th></tr></thead>
        <tbody>
          ${mainLine("RECEITA BRUTA", current.receitaBruta, P.receitaBruta, true, true)}
          ${mainLine("(-) Devoluções de vendas", -current.devolucoes, -P.devolucoes, true)}
          ${mainLine("(-) Deduções", -(current.deducoes - current.devolucoes), -(P.deducoes - P.devolucoes), true)}
          ${mainLine("= RECEITA LÍQUIDA", current.receitaLiquida, P.receitaLiquida, true, true)}
          ${mainLine("(-) Custo Direto", -current.custoDireto, -P.custoDireto, true)}
          ${mainLine("= LUCRO BRUTO", current.lucroBruto, P.lucroBruto, true, true)}
          ${mainLine("(-) Despesas Variáveis", -current.despesaVariavel, -P.despesaVariavel, true)}
          ${mainLine("= MARGEM DE CONTRIBUIÇÃO", current.margemContribuicao, P.margemContribuicao, true, true)}
          ${mainLine("(-) Despesas com Pessoal", -current.despesaPessoal, -P.despesaPessoal, true)}
          ${mainLine("(-) Despesas Fixas", -current.despesaFixa, -P.despesaFixa, true)}
          ${mainLine("= RESULTADO OPERACIONAL", current.resultadoOperacional, P.resultadoOperacional, true, true)}
          ${mainLine("(+) Outras Receitas", current.outrasReceitas, P.outrasReceitas, true)}
          ${mainLine("(+/-) Resultado Financeiro", current.resultadoFinanceiro, P.resultadoFinanceiro, true)}
          ${mainLine("= LUCRO LÍQUIDO", current.lucroLiquido, P.lucroLiquido, true, true)}
        </tbody>
      </table>`;

    // Detalhe de uma linha (subcategorias / setores)
    type PdfRow = { label: string; value: number; prev?: number; count?: number; countLabel?: string };
    const detailTable = (title: string, rows: PdfRow[], lineTotal: number, higherIsBetter: boolean, note?: string) => {
      const vis = rows
        .filter((r) => Math.abs(r.value) > 0.004 || Math.abs(r.prev || 0) > 0.004)
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
      if (vis.length === 0) return "";
      const total = Math.abs(lineTotal);
      return `
        <h3>${title}</h3>${note ? `<p class="note">${esc(note)}</p>` : ""}
        <table class="det">
          <thead><tr><th>Item</th><th class="num">Qtd</th><th class="num">Valor</th><th class="num">% da linha</th><th class="num">% Receita</th><th class="num">Anterior</th><th class="num">Variação</th></tr></thead>
          <tbody>
            ${vis
              .map(
                (r) => `<tr>
                  <td>${esc(r.label)}</td>
                  <td class="num muted">${r.count !== undefined ? `${r.count} ${r.countLabel || "lanç."}` : ""}</td>
                  <td class="num">${money(r.value)}</td>
                  <td class="num muted">${total ? pct((r.value / total) * 100) : "—"}</td>
                  <td class="num muted">${pRB(r.value)}</td>
                  <td class="num muted">${prevReliable && r.prev !== undefined ? money(r.prev) : "—"}</td>
                  ${varCell(r.value, r.prev || 0, higherIsBetter)}
                </tr>`
              )
              .join("")}
          </tbody>
        </table>`;
    };
    const cashPdfRows = (group: DreGroup, side: "entrada" | "saida", opts: { only?: string[]; exclude?: string[] } = {}): PdfRow[] =>
      cashRows(group, side, opts).map((r) => ({ label: r.label, value: r.value, prev: r.prev, count: r.count }));
    const sectorPdfRows = (values: Record<Sector, number>, prevValues: Record<Sector, number>, list: Record<Sector, DetailQuote[]>): PdfRow[] =>
      SECTORS.map((sec) => ({ label: SECTOR_LABELS[sec], value: values[sec] || 0, prev: prevValues[sec] || 0, count: list[sec].length, countLabel: "ped." }));

    const block = (title: string, value: number, inner: string) =>
      inner.trim()
        ? `<div class="block"><h2>${title} <span class="${value < 0 ? "neg" : ""}">${money(value)}</span> <span class="muted small">(${pRB(value)} da receita)</span></h2>${inner}</div>`
        : "";

    const detalhamento = [
      block(
        "Receita Bruta",
        current.receitaBruta,
        detailTable(
          `Pedidos por setor (${current.recognizedQuotesCount} pedido(s))`,
          sectorPdfRows(current.bySector, P.bySector, current.revenueQuotesBySector),
          current.receitaBruta,
          true,
          recognitionField === "approvedAt" ? "Pedidos aprovados no período." : "Pedidos entregues/concluídos no período."
        ) +
          detailTable(
            "Extras cobrados nos pedidos",
            [
              { label: "Frete", value: current.extrasDetail.frete, prev: P.extrasDetail.frete },
              { label: "Instalação", value: current.extrasDetail.instalacao, prev: P.extrasDetail.instalacao },
              { label: "Diferença de orçamento", value: current.extrasDetail.diferenca, prev: P.extrasDetail.diferenca },
            ],
            current.receitaBruta,
            true
          ) +
          detailTable("Entradas no Caixa sem pedido vinculado", cashPdfRows("RECEITA_BRUTA", "entrada"), current.receitaBruta, true)
      ),
      block("(-) Devoluções de vendas", -current.devolucoes, detailTable("Devoluções", cashPdfRows("DEDUCOES", "saida", { only: ["devoluções de vendas"] }), current.devolucoes, false)),
      block("(-) Deduções", -(current.deducoes - current.devolucoes), detailTable("Por subcategoria", cashPdfRows("DEDUCOES", "saida", { exclude: ["devoluções de vendas"] }), current.deducoes - current.devolucoes, false)),
      block(
        "(-) Custo Direto",
        -current.custoDireto,
        (current.useBudgetedMaterial
          ? detailTable(
              "Material aplicado — custo orçado dos pedidos concluídos",
              sectorPdfRows(current.materialAplicadoBySector, P.materialAplicadoBySector, current.materialQuotesBySector),
              current.custoDireto,
              false,
              `"Compra de mercadorias" do Caixa (${money(current.comprasMercadorias)}) fica fora da DRE neste modo — continua na DFC.`
            )
          : `<p class="note">Material pelas compras lançadas no Caixa.</p>`) +
          detailTable("Lançamentos do Caixa", cashPdfRows("CUSTO_DIRETO", "saida"), current.custoDireto, false)
      ),
      block("(-) Despesas Variáveis", -current.despesaVariavel, detailTable("Por subcategoria", cashPdfRows("DESPESA_VARIAVEL", "saida"), current.despesaVariavel, false)),
      block("(-) Despesas com Pessoal", -current.despesaPessoal, detailTable("Por subcategoria", cashPdfRows("DESPESA_PESSOAL", "saida"), current.despesaPessoal, false)),
      block("(-) Despesas Fixas", -current.despesaFixa, detailTable("Por subcategoria", cashPdfRows("DESPESA_FIXA", "saida"), current.despesaFixa, false)),
      block("(+) Outras Receitas", current.outrasReceitas, detailTable("Por subcategoria", cashPdfRows("OUTRAS_RECEITAS", "entrada"), current.outrasReceitas, true)),
      block(
        "(+/-) Resultado Financeiro",
        current.resultadoFinanceiro,
        detailTable("Receitas financeiras", cashPdfRows("RESULTADO_FINANCEIRO", "entrada"), current.resultadoFinanceiro, true) +
          detailTable("Despesas financeiras", cashPdfRows("RESULTADO_FINANCEIRO", "saida"), current.resultadoFinanceiro, false)
      ),
    ].join("");

    // Anexo A — pedidos por setor
    const anexoPedidos = SECTORS.map((sec) => {
      const list = [...current.revenueQuotesBySector[sec]].sort((a, b) => b.value - a.value);
      if (list.length === 0) return "";
      return `<h3>${SECTOR_LABELS[sec]} — ${money(current.bySector[sec])} (${list.length} pedido(s))</h3>
        <table class="det"><thead><tr><th>Data</th><th>Pedido / cliente</th><th class="num">Total do pedido</th><th class="num">Neste setor</th></tr></thead><tbody>
        ${list
          .map(
            (d) => `<tr><td>${formatBR(d.date)}</td><td>Nº ${esc(d.quote.quoteNumber ?? d.quote.id)} — ${esc(d.quote.customerName || "-")}</td>
              <td class="num">${money(toNum((d.quote as any).totalPrice))}</td><td class="num">${money(d.value)}</td></tr>`
          )
          .join("")}
        </tbody></table>`;
    }).join("");

    // Anexo B — lançamentos do Caixa por linha da DRE
    const GROUP_TITLES: [DreGroup, "entrada" | "saida", string][] = [
      ["RECEITA_BRUTA", "entrada", "Receita Bruta (Caixa sem pedido)"],
      ["DEDUCOES", "saida", "Deduções e devoluções"],
      ["CUSTO_DIRETO", "saida", "Custo Direto"],
      ["DESPESA_VARIAVEL", "saida", "Despesas Variáveis"],
      ["DESPESA_PESSOAL", "saida", "Despesas com Pessoal"],
      ["DESPESA_FIXA", "saida", "Despesas Fixas"],
      ["OUTRAS_RECEITAS", "entrada", "Outras Receitas"],
      ["RESULTADO_FINANCEIRO", "entrada", "Receitas financeiras"],
      ["RESULTADO_FINANCEIRO", "saida", "Despesas financeiras"],
    ];
    const anexoLancamentos = GROUP_TITLES.map(([group, side, title]) => {
      const g = (side === "entrada" ? current.entradaGroups : current.saidaGroups).get(group);
      if (!g || g.bySub.size === 0) return "";
      const subs = (Array.from(g.bySub.entries()) as [string, { amount: number; entries: CashFlowEntry[] }][]).sort(
        (a, b) => b[1].amount - a[1].amount
      );
      return `<h3>${title} — ${money(g.total)}</h3>
        <table class="det"><thead><tr><th>Data</th><th>Subcategoria</th><th>Descrição</th><th>Pagamento</th><th class="num">Valor</th></tr></thead><tbody>
        ${subs
          .map(([sub, data]) =>
            [...data.entries]
              .sort((a, b) => String(a.competenciaDate || a.date).localeCompare(String(b.competenciaDate || b.date)))
              .map(
                (e) => `<tr><td>${formatBR(e.competenciaDate || e.date)}</td><td>${esc(sub)}</td><td>${esc(e.description || "-")}</td>
                  <td>${esc(e.paymentMethod || "-")}</td><td class="num">${money(toNum(e.amount))}</td></tr>`
              )
              .join("")
          )
          .join("")}
        </tbody></table>`;
    }).join("");

    const alertas = (dreAlerts || []).map((a) => `<li class="${a.type === "danger" ? "neg" : "warn"}">${esc(a.msg)}</li>`).join("");
    const cards = [
      ["Receita Bruta", money(current.receitaBruta), prevReliable ? `anterior ${money(P.receitaBruta)}` : ""],
      ["Margem de contribuição", pct(margemContribuicaoPct), money(current.margemContribuicao)],
      ["Lucro líquido", money(current.lucroLiquido), `margem ${pct(margemLiquidaPct)}${settings.targetNetMargin != null ? ` (meta ${settings.targetNetMargin}%)` : ""}`],
      [
        "Ponto de equilíbrio",
        pontoEquilibrio !== null ? money(pontoEquilibrio) : "—",
        faltaFaturar !== null ? (faltaFaturar > 0 ? `falta faturar ${money(faltaFaturar)}` : "atingido") : "",
      ],
    ]
      .map(([t, v, s]) => `<div class="card"><span>${t}</span><b>${v}</b><small>${s}</small></div>`)
      .join("");

    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"/><title>DRE Gerencial ${formatBR(fromDate)} a ${formatBR(toDate)}</title>
      <style>
        @page { size: A4; margin: 14mm 12mm; }
        body { font-family: Arial, sans-serif; font-size: 11px; color: #111; }
        h1 { font-size: 19px; color: #1e3a5f; margin: 0 0 2px; }
        h2 { font-size: 13px; color: #1e3a5f; margin: 14px 0 4px; border-bottom: 2px solid #1e3a5f; padding-bottom: 2px; }
        h3 { font-size: 11.5px; margin: 10px 0 3px; color: #374151; }
        .muted { color: #6b7280; } .small { font-size: 10px; font-weight: normal; }
        .neg { color: #b91c1c; } .pos { color: #047857; } .warn { color: #b45309; }
        .note { font-size: 10px; color: #6b7280; margin: 0 0 3px; }
        table { width: 100%; border-collapse: collapse; }
        th { background: #1e3a5f; color: #fff; padding: 4px 6px; font-size: 10px; text-align: left; }
        td { padding: 3px 6px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
        .num { text-align: right; white-space: nowrap; }
        tr.sub td { font-weight: 700; background: #f3f4f6; }
        table.det th { background: #e8eef7; color: #1e3a5f; }
        table.det td { font-size: 10px; }
        .cards { display: flex; gap: 8px; margin: 10px 0; }
        .card { flex: 1; border: 1px solid #e5e7eb; border-radius: 6px; padding: 7px 9px; }
        .card span { display: block; font-size: 10px; color: #6b7280; }
        .card b { display: block; font-size: 14px; margin: 2px 0; }
        .card small { color: #6b7280; font-size: 9.5px; }
        ul { margin: 4px 0 8px 16px; padding: 0; }
        .block { page-break-inside: avoid; }
        .page-break { page-break-before: always; }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; }
      </style></head><body>
      <h1>DRE Gerencial — detalhada</h1>
      <div class="muted">
        Período: ${formatBR(fromDate)} a ${formatBR(toDate)} · comparado com ${esc(prevLabel)}${prevReliable ? "" : " (período anterior não conferido)"} ·
        receita reconhecida ${recognitionField === "approvedAt" ? "pela aprovação" : "pela conclusão/entrega"} · gerado em ${new Date().toLocaleDateString("pt-BR")}
      </div>

      <div class="cards">${cards}</div>
      ${alertas ? `<ul>${alertas}</ul>` : ""}

      <h2>Demonstrativo</h2>
      ${mainTable}

      <div class="page-break"></div>
      <h2 style="border:none;font-size:15px">Detalhamento de cada linha</h2>
      ${detalhamento}

      ${anexoPedidos ? `<div class="page-break"></div><h2>Anexo A — Pedidos por setor (Receita Bruta)</h2>${anexoPedidos}` : ""}
      ${anexoLancamentos ? `<div class="page-break"></div><h2>Anexo B — Lançamentos do Caixa por linha da DRE</h2>${anexoLancamentos}` : ""}
      <script>window.onload=function(){window.print();}<\/script>
      </body></html>`;
    const win = window.open("", "_blank");
    if (!win) { alert("Permita pop-ups para gerar o PDF."); return; }
    win.document.write(html);
    win.document.close();
  };

  // ── Detalhe de cada linha da DRE (abre ao clicar) ──────────────────────
  // Cada linha mostra: de onde vem o valor (subcategorias, setores, pedidos),
  // quantos lançamentos, % da linha, % da receita bruta e a variação contra
  // o período anterior equivalente. Clicando num item, abre os lançamentos
  // ou os pedidos que o compõem.
  type DetailRow = {
    key: string;
    label: string;
    value: number;
    count?: number;
    prev?: number;
    children?: React.ReactNode;
  };

  const toggleSub = (key: string) => setExpandedSub(expandedSub === key ? null : key);

  const Variation = ({ curr, prev, higherIsBetter }: { curr: number; prev?: number; higherIsBetter: boolean }) => {
    if (!prevReliable || prev === undefined) return <span className="text-gray-300">—</span>;
    if (prev === 0 && curr === 0) return <span className="text-gray-300">—</span>;
    const v = varPct(curr, prev);
    if (Math.abs(v) < 0.05) return <span className="text-gray-400">=</span>;
    const good = higherIsBetter ? v > 0 : v < 0;
    return (
      <span className={good ? "text-green-600" : "text-red-600"} title={`Período anterior (${prevLabel}): ${money(prev)}`}>
        {v > 0 ? "▲" : "▼"} {pct(Math.abs(v))}
      </span>
    );
  };

  const EntriesTable = ({ entries }: { entries: CashFlowEntry[] }) => (
    <table className="w-full text-xs my-1">
      <thead>
        <tr className="text-gray-400">
          <th className="text-left font-medium py-1 pr-2 w-24">Data</th>
          <th className="text-left font-medium py-1 pr-2">Descrição</th>
          <th className="text-left font-medium py-1 pr-2 hidden md:table-cell">Categoria</th>
          <th className="text-left font-medium py-1 pr-2 hidden md:table-cell">Pagamento</th>
          <th className="text-right font-medium py-1">Valor</th>
        </tr>
      </thead>
      <tbody>
        {[...entries]
          .sort((a, b) => toNum(b.amount) - toNum(a.amount))
          .map((e) => (
            <tr key={e.id} className="border-t border-gray-100 text-gray-600">
              <td className="py-1 pr-2 whitespace-nowrap">
                {formatBR(e.competenciaDate || e.date)}
                {e.competenciaDate && e.competenciaDate !== e.date && (
                  <span className="block text-[10px] text-gray-400">pago {formatBR(e.date)}</span>
                )}
              </td>
              <td className="py-1 pr-2">{e.description || "-"}</td>
              <td className="py-1 pr-2 hidden md:table-cell">{e.category || "-"}</td>
              <td className="py-1 pr-2 hidden md:table-cell">
                {e.paymentMethod || "-"}
                {e.installments ? ` (${e.installments}x)` : ""}
              </td>
              <td className="py-1 text-right font-semibold text-gray-700 whitespace-nowrap">{money(toNum(e.amount))}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );

  const QuotesTable = ({ list }: { list: DetailQuote[] }) => (
    <table className="w-full text-xs my-1">
      <thead>
        <tr className="text-gray-400">
          <th className="text-left font-medium py-1 pr-2 w-24">Data</th>
          <th className="text-left font-medium py-1 pr-2">Pedido / cliente</th>
          <th className="text-right font-medium py-1 pr-2 hidden md:table-cell">Total do pedido</th>
          <th className="text-right font-medium py-1">Nesta linha</th>
        </tr>
      </thead>
      <tbody>
        {[...list]
          .sort((a, b) => b.value - a.value)
          .map((d) => (
            <tr key={String(d.quote.id)} className="border-t border-gray-100 text-gray-600">
              <td className="py-1 pr-2 whitespace-nowrap">{formatBR(d.date)}</td>
              <td className="py-1 pr-2">
                Nº {d.quote.quoteNumber ?? d.quote.id} — {d.quote.customerName || "-"}
              </td>
              <td className="py-1 pr-2 text-right hidden md:table-cell">{money(toNum((d.quote as any).totalPrice))}</td>
              <td className="py-1 text-right font-semibold text-gray-700 whitespace-nowrap">{money(d.value)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );

  const DetailSection = ({
    title, note, rows, lineTotal, higherIsBetter, countLabel = "lanç.",
  }: {
    title?: string;
    note?: string;
    rows: DetailRow[];
    lineTotal: number;
    higherIsBetter: boolean;
    countLabel?: string;
  }) => {
    const visible = rows.filter((r) => Math.abs(r.value) > 0.004 || Math.abs(r.prev || 0) > 0.004);
    return (
      <div className="mb-2">
        {title && <p className="text-[11px] font-bold uppercase text-gray-500 pt-2 pb-1 pl-6">{title}</p>}
        {note && <p className="text-[11px] text-gray-400 pl-6 pb-1">{note}</p>}
        {visible.length === 0 ? (
          <p className="text-xs text-gray-400 pl-6 py-1">Nada lançado no período.</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-gray-400">
                <th className="text-left font-medium py-1 pl-6">Item</th>
                <th className="text-right font-medium py-1 px-2 w-16">Qtd</th>
                <th className="text-right font-medium py-1 px-2 w-28">Valor</th>
                <th className="text-right font-medium py-1 px-2 w-20 hidden sm:table-cell">% linha</th>
                <th className="text-right font-medium py-1 px-2 w-20 hidden sm:table-cell">% receita</th>
                <th className="text-right font-medium py-1 px-2 w-24" title={`Comparado com ${prevLabel}`}>vs anterior</th>
              </tr>
            </thead>
            <tbody>
              {[...visible]
                .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
                .map((r) => {
                  const open = expandedSub === r.key;
                  const share = lineTotal ? (r.value / lineTotal) * 100 : 0;
                  return (
                    <React.Fragment key={r.key}>
                      <tr
                        className={`border-t border-gray-100 ${r.children ? "cursor-pointer hover:bg-white" : ""}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          if (r.children) toggleSub(r.key);
                        }}
                      >
                        <td className="py-1.5 pl-6 text-gray-700">
                          {r.children && <span className="text-gray-400 mr-1">{open ? "▾" : "▸"}</span>}
                          {r.label}
                          <div className="h-1 mt-1 rounded bg-gray-200 max-w-[220px]">
                            <div
                              className="h-1 rounded bg-primary-400"
                              style={{ width: `${Math.min(100, Math.max(0, share))}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right text-gray-500">
                          {r.count !== undefined ? `${r.count} ${countLabel}` : ""}
                        </td>
                        <td className="py-1.5 px-2 text-right font-semibold text-gray-800 whitespace-nowrap">{money(r.value)}</td>
                        <td className="py-1.5 px-2 text-right text-gray-500 hidden sm:table-cell">{pct(share)}</td>
                        <td className="py-1.5 px-2 text-right text-gray-500 hidden sm:table-cell">{pctOfRevenue(r.value)}</td>
                        <td className="py-1.5 px-2 text-right whitespace-nowrap">
                          <Variation curr={r.value} prev={r.prev} higherIsBetter={higherIsBetter} />
                        </td>
                      </tr>
                      {open && r.children && (
                        <tr>
                          <td colSpan={6} className="pl-10 pr-2 pb-2 bg-white">
                            {r.children}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
            </tbody>
          </table>
        )}
      </div>
    );
  };

  // Subcategorias de um grupo de lançamentos do Caixa.
  const cashRows = (
    group: DreGroup,
    side: "entrada" | "saida",
    opts: { only?: string[]; exclude?: string[] } = {}
  ): DetailRow[] => {
    const pick = (p: typeof current) => (side === "entrada" ? p.entradaGroups : p.saidaGroups).get(group);
    const curr = pick(current);
    const prev = pick(prevPeriod);
    const keep = (sub: string) =>
      (!opts.only || opts.only.includes(sub)) && !(opts.exclude || []).includes(sub);
    const subs = new Set<string>([
      ...(curr ? (Array.from(curr.bySub.keys()) as string[]) : []),
      ...(prev ? (Array.from(prev.bySub.keys()) as string[]) : []),
    ]);
    return Array.from(subs)
      .filter(keep)
      .map((sub) => {
        const data = curr?.bySub.get(sub);
        return {
          key: `${group}-${side}-${sub}`,
          label: sub,
          value: data?.amount || 0,
          count: data?.entries.length || 0,
          prev: prev?.bySub.get(sub)?.amount || 0,
          children: data && data.entries.length > 0 ? <EntriesTable entries={data.entries} /> : undefined,
        };
      });
  };

  const sectorRows = (
    prefix: string,
    values: Record<Sector, number>,
    prevValues: Record<Sector, number>,
    quotesBySector: Record<Sector, DetailQuote[]>
  ): DetailRow[] =>
    SECTORS.map((sec) => ({
      key: `${prefix}-${sec}`,
      label: SECTOR_LABELS[sec],
      value: values[sec] || 0,
      count: quotesBySector[sec].length,
      prev: prevValues[sec] || 0,
      children: quotesBySector[sec].length > 0 ? <QuotesTable list={quotesBySector[sec]} /> : undefined,
    }));

  const renderDetail = (id: string, lineValue: number) => {
    const total = Math.abs(lineValue);
    switch (id) {
      case "RECEITA_BRUTA": {
        const caixa = cashRows("RECEITA_BRUTA", "entrada");
        return (
          <>
            <DetailSection
              title={`Pedidos por setor (${current.recognizedQuotesCount} pedido(s) reconhecido(s))`}
              note={
                recognitionField === "approvedAt"
                  ? "Pedidos aprovados no período (regra de Configurações → Plano de Contas)."
                  : "Pedidos entregues/concluídos no período (regra de Configurações → Plano de Contas)."
              }
              rows={sectorRows("rb", current.bySector, prevPeriod.bySector, current.revenueQuotesBySector)}
              lineTotal={total}
              higherIsBetter
              countLabel="ped."
            />
            <DetailSection
              title="Extras cobrados nos pedidos"
              rows={[
                { key: "rb-frete", label: "Frete", value: current.extrasDetail.frete, prev: prevPeriod.extrasDetail.frete },
                { key: "rb-inst", label: "Instalação", value: current.extrasDetail.instalacao, prev: prevPeriod.extrasDetail.instalacao },
                { key: "rb-dif", label: "Diferença de orçamento", value: current.extrasDetail.diferenca, prev: prevPeriod.extrasDetail.diferenca },
              ]}
              lineTotal={total}
              higherIsBetter
            />
            {caixa.some((r) => r.value || r.prev) && (
              <DetailSection
                title="Entradas no Caixa sem pedido vinculado"
                rows={caixa}
                lineTotal={total}
                higherIsBetter
              />
            )}
          </>
        );
      }
      case "DEVOLUCOES":
        return (
          <DetailSection
            note="Devoluções registradas em Finanças do Pedido → Registrar devolução."
            rows={cashRows("DEDUCOES", "saida", { only: ["devoluções de vendas"] })}
            lineTotal={total}
            higherIsBetter={false}
          />
        );
      case "DEDUCOES":
        return (
          <DetailSection
            rows={cashRows("DEDUCOES", "saida", { exclude: ["devoluções de vendas"] })}
            lineTotal={total}
            higherIsBetter={false}
          />
        );
      case "CUSTO_DIRETO":
        return (
          <>
            {current.useBudgetedMaterial ? (
              <DetailSection
                title="Material aplicado — custo orçado dos pedidos concluídos"
                note={`"Compra de mercadorias" do Caixa (${money(current.comprasMercadorias)}) fica fora da DRE neste modo — continua na DFC.`}
                rows={sectorRows(
                  "cd",
                  current.materialAplicadoBySector,
                  prevPeriod.materialAplicadoBySector,
                  current.materialQuotesBySector
                )}
                lineTotal={total}
                higherIsBetter={false}
                countLabel="ped."
              />
            ) : (
              <p className="text-[11px] text-gray-400 pl-6 pt-2">
                Material entra pelas compras lançadas no Caixa (modo de custo pelo Caixa ou sem pedidos concluídos no período).
              </p>
            )}
            <DetailSection
              title="Lançamentos do Caixa"
              rows={cashRows("CUSTO_DIRETO", "saida")}
              lineTotal={total}
              higherIsBetter={false}
            />
          </>
        );
      case "OUTRAS_RECEITAS":
        return <DetailSection rows={cashRows("OUTRAS_RECEITAS", "entrada")} lineTotal={total} higherIsBetter />;
      case "RESULTADO_FINANCEIRO":
        return (
          <>
            <DetailSection title="Receitas financeiras" rows={cashRows("RESULTADO_FINANCEIRO", "entrada")} lineTotal={total} higherIsBetter />
            <DetailSection title="Despesas financeiras" rows={cashRows("RESULTADO_FINANCEIRO", "saida")} lineTotal={total} higherIsBetter={false} />
          </>
        );
      default:
        return <DetailSection rows={cashRows(id as DreGroup, "saida")} lineTotal={total} higherIsBetter={false} />;
    }
  };

  const Row = ({
    label, value, group, isSubtotal, indent,
  }: { label: string; value: number; group?: string; isSubtotal?: boolean; indent?: boolean }) => {
    const isExpanded = Boolean(group) && expandedGroup === group;
    return (
      <>
        <tr
          className={`${isSubtotal ? "font-bold border-t border-b bg-gray-50" : ""} ${group ? "cursor-pointer hover:bg-gray-50" : ""}`}
          onClick={() => group && setExpandedGroup(isExpanded ? null : group)}
        >
          <td className={`py-2 px-3 ${indent ? "pl-6 text-gray-600" : ""}`}>
            {group && <span className="text-gray-400 mr-1">{isExpanded ? "▾" : "▸"}</span>}
            {label}
          </td>
          <td className={`py-2 px-3 text-right ${value < 0 ? "text-red-600" : ""}`}>{money(value)}</td>
          <td className="py-2 px-3 text-right text-gray-400 text-xs">{pctOfRevenue(value)}</td>
        </tr>
        {isExpanded && group && (
          <tr>
            <td colSpan={3} className="bg-gray-50 px-3 pb-2 font-normal">
              {renderDetail(group, value)}
            </td>
          </tr>
        )}
      </>
    );
  };

  return (
    <div className="space-y-4">
      {/* Filtro de período */}
      <div className="bg-white rounded-xl p-4 shadow-sm flex flex-col md:flex-row md:items-center gap-3 justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-800">DRE Gerencial</h2>
          <p className="text-xs text-gray-500">
            Receita reconhecida por {recognitionField === "approvedAt" ? "aprovação do orçamento" : "conclusão da venda"}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => setViewMode("periodo")} className={`px-3 py-1 text-xs rounded-lg ${viewMode === "periodo" ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700"}`}>Período</button>
          <button onClick={() => setViewMode("mensal")} className={`px-3 py-1 text-xs rounded-lg ${viewMode === "mensal" ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700"}`}>Mensal (12 meses)</button>
          <button onClick={handleExportPdf} className="px-3 py-1 text-xs bg-primary-600 text-white rounded-lg hover:bg-primary-700">Exportar PDF</button>
        </div>
      </div>

      {viewMode === "periodo" && <UnreliablePeriodBanner fromDate={fromDate} reliableStart={reliableStart} />}

      {/* Alertas */}
      {viewMode === "periodo" && (
        dreAlerts === null ? (
          <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium border bg-blue-50 border-blue-200 text-blue-700">
            ℹ️ Defina a meta de margem em Configurações.
          </div>
        ) : dreAlerts.length > 0 ? (
          <div className="space-y-2">
            {dreAlerts.map((a, i) => (
              <div key={i} className={`flex items-start gap-2 px-4 py-3 rounded-xl text-sm font-medium border ${
                a.type === "danger" ? "bg-red-50 border-red-200 text-red-700" : "bg-yellow-50 border-yellow-200 text-yellow-700"
              }`}>
                <span>{a.type === "danger" ? "🚨" : "⚠️"}</span>
                {a.msg}
              </div>
            ))}
          </div>
        ) : null
      )}

      {viewMode === "mensal" ? (
        <div className="bg-white rounded-xl p-4 shadow-sm overflow-x-auto">
          <table className="text-sm min-w-full">
            <thead>
              <tr className="border-b">
                <th className="text-left py-2 px-3">Linha</th>
                {monthly.map((m) => (
                  <th key={m.key} className={`text-right py-2 px-3 whitespace-nowrap ${m.notConferred ? "text-gray-400 bg-gray-50" : ""}`}>
                    {m.label}
                    {m.notConferred && <NotConferredTag />}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                { label: "Receita Bruta", key: "receitaBruta" },
                { label: "Receita Líquida", key: "receitaLiquida" },
                { label: "Lucro Bruto", key: "lucroBruto" },
                { label: "Margem de Contribuição", key: "margemContribuicao" },
                { label: "Resultado Operacional", key: "resultadoOperacional" },
                { label: "Lucro Líquido", key: "lucroLiquido" },
              ].map((row) => (
                <tr key={row.key} className={row.key === "lucroLiquido" ? "font-bold border-t" : ""}>
                  <td className="py-1.5 px-3">{row.label}</td>
                  {monthly.map((m) => {
                    const v = (m.data as any)[row.key] as number;
                    return (
                      <td key={m.key} className={`py-1.5 px-3 text-right ${m.notConferred ? "text-gray-400 bg-gray-50" : v < 0 ? "text-red-600" : ""}`}>
                        {money(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {/* Indicadores */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <p className="text-xs text-gray-500 uppercase">Margem de Contribuição</p>
              <p className="text-xl font-bold text-blue-600">{pct(margemContribuicaoPct)}</p>
            </div>
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <p className="text-xs text-gray-500 uppercase">Lucro Líquido</p>
              <p className={`text-xl font-bold ${current.lucroLiquido >= 0 ? "text-blue-600" : "text-red-600"}`}>{money(current.lucroLiquido)}</p>
              <p className="text-xs text-gray-400">Margem: {pct(margemLiquidaPct)}{settings.targetNetMargin != null && ` (meta: ${settings.targetNetMargin}%)`}</p>
            </div>
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <p className="text-xs text-gray-500 uppercase">Ponto de Equilíbrio</p>
              <p className="text-xl font-bold text-gray-700">{pontoEquilibrio !== null ? money(pontoEquilibrio) : "—"}</p>
              <p className="text-xs text-gray-400">
                {faltaFaturar !== null ? (faltaFaturar > 0 ? `Falta faturar ${money(faltaFaturar)}` : "Atingido ✅") : "Sem margem de contribuição"}
              </p>
            </div>
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <p className="text-xs text-gray-500 uppercase">Meta de Margem Líquida</p>
              <p className="text-xl font-bold text-gray-700">{settings.targetNetMargin != null ? `${settings.targetNetMargin}%` : "Não definida"}</p>
              <p className={`text-xs ${margemLiquidaPct >= (settings.targetNetMargin ?? 0) ? "text-green-600" : "text-red-500"}`}>
                {settings.targetNetMargin != null && (margemLiquidaPct >= settings.targetNetMargin ? "Dentro da meta" : "Abaixo da meta")}
              </p>
            </div>
          </div>

          {/* Receita bruta por setor */}
          <div className="bg-white rounded-xl p-5 shadow-sm">
            <h3 className="font-semibold text-gray-700 mb-3">Receita Bruta por Setor</h3>
            <div className="space-y-2">
              {SECTORS.map((s) => (
                <div key={s} className="flex justify-between text-sm">
                  <span style={{ color: SECTOR_COLORS[s] }} className="font-semibold">{SECTOR_LABELS[s]}</span>
                  <span className="font-bold">{money(current.bySector[s])}</span>
                </div>
              ))}
              {(current.revenueExtras > 0 || current.cfReceitaBrutaExtra > 0) && (
                <div className="border-t pt-2">
                  <div
                    className="flex justify-between text-sm text-gray-500 cursor-pointer hover:text-primary-600"
                    onClick={() => setExpandedSub(expandedSub === "sem-setor" ? null : "sem-setor")}
                  >
                    <span>
                      <span className="text-gray-400 mr-1">{expandedSub === "sem-setor" ? "▾" : "▸"}</span>
                      Frete / instalação / ajustes / vendas de balcão (sem setor)
                      {possibleDuplicates.length > 0 && (
                        <span className="ml-2 text-xs bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full">{possibleDuplicates.length} possível(is) duplicidade(s)</span>
                      )}
                    </span>
                    <span className="font-medium">{money(current.revenueExtras + current.cfReceitaBrutaExtra)}</span>
                  </div>
                  {expandedSub === "sem-setor" && (
                    <div className="mt-2 pl-5 space-y-1">
                      {semSetorEntries.length === 0 && current.revenueExtras > 0 && (
                        <p className="text-xs text-gray-400">Frete/instalação/ajustes de orçamentos — {money(current.revenueExtras)} (sem lançamento avulso no Caixa).</p>
                      )}
                      {semSetorEntries.map(({ entry, matched }) => (
                        <div key={entry.id} className={`flex items-center justify-between text-xs py-1 ${matched ? "bg-amber-50" : ""} rounded px-1.5`}>
                          <span className={matched ? "text-amber-800" : "text-gray-500"}>
                            {formatBR(entry.date)} — {entry.description || "-"}
                            {matched && ` (possível: Nº ${matched.quoteNumber ?? matched.id} — ${matched.customerName})`}
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="font-semibold">{money(toNum(entry.amount))}</span>
                            {matched && (
                              <button
                                type="button"
                                onClick={() => handleLinkToQuote(entry, matched!.id)}
                                disabled={linkingId === entry.id}
                                className="px-2 py-0.5 text-xs bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-60"
                              >
                                {linkingId === entry.id ? "Vinculando..." : "Vincular"}
                              </button>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="flex justify-between text-sm font-bold border-t pt-2">
                <span>Total</span>
                <span>{money(current.receitaBruta)}</span>
              </div>
            </div>
          </div>

          {/* Aviso: sem pedido cadastrado no período, caiu pro modo Caixa */}
          {current.materialMode === "budgeted" && !current.useBudgetedMaterial && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <p className="text-sm text-blue-800">
                ℹ Nenhum pedido concluído cadastrado neste período — o Custo Direto usou "compra de mercadorias" do Caixa (modo padrão só funciona a partir de quando os pedidos passaram a ser cadastrados no sistema).
              </p>
            </div>
          )}

          {/* Alerta: pedidos concluídos sem custo orçado */}
          {current.useBudgetedMaterial && current.pedidosSemCustoOrcado.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <div
                className="flex items-center justify-between cursor-pointer"
                onClick={() => setShowSemCustoList((v) => !v)}
              >
                <p className="text-sm font-semibold text-amber-800">
                  ⚠ {current.pedidosSemCustoOrcado.length} pedido(s) concluído(s) sem custo orçado no período (R$ {money(current.receitaPedidosSemCusto)} de receita)
                </p>
                <span className="text-amber-600 text-xs">{showSemCustoList ? "ocultar" : "ver lista"}</span>
              </div>
              {showSemCustoList && (
                <div className="mt-3 space-y-1">
                  {current.pedidosSemCustoOrcado.map((q) => (
                    <div key={q.id} className="flex justify-between text-xs text-amber-800 py-1 border-t border-amber-100">
                      <span>Nº {q.quoteNumber ?? q.id} — {q.customerName}</span>
                      <span className="font-semibold">{money(toNum(q.totalPrice))}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Material aplicado por setor (custo orçado) */}
          {current.useBudgetedMaterial && (
            <div className="bg-white rounded-xl p-5 shadow-sm">
              <h3 className="font-semibold text-gray-700 mb-1">Material Aplicado (Custo Orçado) por Setor</h3>
              <p className="text-xs text-gray-500 mb-3">Custo orçado de material (sem mão de obra, que já está em Despesas com Pessoal) dos itens dos pedidos entregues no período — entra como Custo Direto na DRE no lugar de "compra de mercadorias".</p>
              <div className="space-y-2">
                {SECTORS.map((s) => (
                  <div key={s} className="flex justify-between text-sm">
                    <span style={{ color: SECTOR_COLORS[s] }} className="font-semibold">{SECTOR_LABELS[s]}</span>
                    <span className="font-bold">{money(current.materialAplicadoBySector[s])}</span>
                  </div>
                ))}
                <div className="flex justify-between text-sm font-bold border-t pt-2">
                  <span>Total</span>
                  <span>{money(current.materialAplicadoTotal)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Compras x Material aplicado */}
          {current.useBudgetedMaterial && (
            <div className="bg-white rounded-xl p-5 shadow-sm">
              <h3 className="font-semibold text-gray-700 mb-3">Compras x Material Aplicado</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-400 mb-2">No período selecionado</p>
                  <div className="grid grid-cols-3 gap-3 text-sm">
                    <div><p className="text-xs text-gray-500">Compras</p><p className="font-bold">{money(current.comprasMercadorias)}</p></div>
                    <div><p className="text-xs text-gray-500">Material aplicado</p><p className="font-bold">{money(current.materialAplicadoTotal)}</p></div>
                    <div><p className="text-xs text-gray-500">Diferença</p><p className={`font-bold ${current.comprasMercadorias - current.materialAplicadoTotal >= 0 ? "text-blue-600" : "text-red-600"}`}>{money(current.comprasMercadorias - current.materialAplicadoTotal)}</p></div>
                  </div>
                </div>
                <div>
                  <p className="text-xs text-gray-400 mb-2">Acumulado — últimos 3 meses</p>
                  <div className="grid grid-cols-3 gap-3 text-sm">
                    <div><p className="text-xs text-gray-500">Compras</p><p className="font-bold">{money(last3Months.comprasMercadorias)}</p></div>
                    <div><p className="text-xs text-gray-500">Material aplicado</p><p className="font-bold">{money(last3Months.materialAplicadoTotal)}</p></div>
                    <div><p className="text-xs text-gray-500">Diferença</p><p className={`font-bold ${last3Months.comprasMercadorias - last3Months.materialAplicadoTotal >= 0 ? "text-blue-600" : "text-red-600"}`}>{money(last3Months.comprasMercadorias - last3Months.materialAplicadoTotal)}</p></div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Estrutura da DRE */}
          <div className="bg-white rounded-xl p-5 shadow-sm overflow-x-auto">
            <h3 className="font-semibold text-gray-700 mb-3">Estrutura</h3>
            {planLoadFailed && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <span>O plano de contas não carregou — os lançamentos do Caixa estão aparecendo como zero.</span>
                <button
                  type="button"
                  onClick={() => setPlanReloadKey((k) => k + 1)}
                  className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Tentar de novo
                </button>
              </div>
            )}
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-gray-400 border-b">
                  <th className="text-left py-1 px-3">Linha</th>
                  <th className="text-right py-1 px-3">Valor</th>
                  <th className="text-right py-1 px-3">% Receita Bruta</th>
                </tr>
              </thead>
              <tbody>
                <Row label="RECEITA BRUTA" value={current.receitaBruta} group="RECEITA_BRUTA" isSubtotal />
                <Row label="(-) Devoluções de vendas" value={-current.devolucoes} group="DEVOLUCOES" indent />
                <Row label="(-) Deduções" value={-(current.deducoes - current.devolucoes)} group="DEDUCOES" indent />
                <Row label="= RECEITA LÍQUIDA" value={current.receitaLiquida} isSubtotal />
                <Row label="(-) Custo Direto" value={-current.custoDireto} group="CUSTO_DIRETO" indent />
                <Row label="= LUCRO BRUTO" value={current.lucroBruto} isSubtotal />
                <Row label="(-) Despesas Variáveis" value={-current.despesaVariavel} group="DESPESA_VARIAVEL" indent />
                <Row label="= MARGEM DE CONTRIBUIÇÃO" value={current.margemContribuicao} isSubtotal />
                <Row label="(-) Despesas com Pessoal" value={-current.despesaPessoal} group="DESPESA_PESSOAL" indent />
                <Row label="(-) Despesas Fixas" value={-current.despesaFixa} group="DESPESA_FIXA" indent />
                <Row label="= RESULTADO OPERACIONAL" value={current.resultadoOperacional} isSubtotal />
                <Row label="(+) Outras Receitas" value={current.outrasReceitas} group="OUTRAS_RECEITAS" indent />
                <Row label="(+/-) Resultado Financeiro" value={current.resultadoFinanceiro} group="RESULTADO_FINANCEIRO" indent />
                <Row label="= LUCRO LÍQUIDO" value={current.lucroLiquido} isSubtotal />
              </tbody>
            </table>
          </div>

          {/* Comparação com período anterior equivalente */}
          <div className="bg-white rounded-xl p-5 shadow-sm">
            <h3 className="font-semibold text-gray-700 mb-3">Comparação com Período Anterior Equivalente</h3>
            {!prevReliable ? (
              <p className="text-sm text-gray-500">Sem comparação: período anterior não conferido</p>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              {[
                { label: "Receita Bruta", curr: current.receitaBruta, prev: prevPeriod.receitaBruta },
                { label: "Resultado Operacional", curr: current.resultadoOperacional, prev: prevPeriod.resultadoOperacional },
                { label: "Lucro Líquido", curr: current.lucroLiquido, prev: prevPeriod.lucroLiquido },
              ].map((r) => {
                const v = varPct(r.curr, r.prev);
                return (
                  <div key={r.label} className="border rounded-lg p-3">
                    <p className="text-xs text-gray-500">{r.label}</p>
                    <p className="text-lg font-bold">{money(r.curr)}</p>
                    <p className={`text-xs ${v >= 0 ? "text-green-600" : "text-red-600"}`}>
                      {v >= 0 ? "▲" : "▼"} {pct(Math.abs(v))} ({money(r.curr - r.prev)}) vs anterior
                    </p>
                  </div>
                );
              })}
            </div>
            )}
          </div>

          {/* Conferência Receita x Recebimentos */}
          <div className="bg-white rounded-xl p-5 shadow-sm">
            <h3 className="font-semibold text-gray-700 mb-3">Receita x Recebimentos</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div><p className="text-xs text-gray-500">Receita reconhecida (DRE)</p><p className="text-lg font-bold">{money(current.receitaBruta)}</p></div>
              <div><p className="text-xs text-gray-500">Recebido de vendas no Caixa</p><p className="text-lg font-bold">{money(current.recebidoVendas)}</p></div>
              <div><p className="text-xs text-gray-500">Diferença</p><p className={`text-lg font-bold ${current.receitaBruta - current.recebidoVendas >= 0 ? "text-blue-600" : "text-red-600"}`}>{money(current.receitaBruta - current.recebidoVendas)}</p></div>
            </div>
          </div>

          {/* Margem bruta estimada por setor */}
          <div className="bg-white rounded-xl p-5 shadow-sm">
            <h3 className="font-semibold text-gray-700 mb-1">Margem Bruta Estimada por Setor</h3>
            <p className="text-xs text-gray-500 mb-3">Estimativa com base no custo orçado (não é o custo real lançado no Caixa).</p>
            <div className="space-y-3">
              {margemPorSetorEstimada.map((r) => (
                <div key={r.sector} className="border rounded-lg p-3">
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-semibold text-sm" style={{ color: SECTOR_COLORS[r.sector] }}>{SECTOR_LABELS[r.sector]}</span>
                    <span className={`font-bold text-sm ${r.margin >= 0 ? "text-blue-600" : "text-red-600"}`}>{pct(r.margin)}</span>
                  </div>
                  <div className="grid grid-cols-2 text-xs gap-2">
                    <div><span className="text-gray-400">Receita: </span><span className="text-green-600 font-medium">{money(r.revenue)}</span></div>
                    <div><span className="text-gray-400">Custo orçado: </span><span className="text-red-500 font-medium">{money(r.cost)}</span></div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Subcategorias sem grupo_dre */}
          {current.unmappedAll.size > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-5">
              <h3 className="font-semibold text-amber-800 mb-2">Subcategorias sem classificação de DRE no período</h3>
              <div className="space-y-1 text-sm">
                {Array.from(current.unmappedAll.entries()).map(([k, v]) => (
                  <div key={k} className="flex justify-between text-amber-700">
                    <span>{k.replace(/\|\|/g, " / ")}</span>
                    <span>{v.count} lançamento(s) — {money(v.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

    </div>
  );
};

export default Dre;
