// Relatório "Lançamentos por categoria" (PDF via impressão do navegador).
//
// Pega os lançamentos do Caixa no período (pela data do lançamento no
// Caixa), ignora transferências entre contas, e agrupa em
// Entradas/Saídas → categoria → subcategoria, com uma coluna por mês,
// total, média mensal e % do total. No fim, a lista completa de
// lançamentos de cada categoria. Função pura: só monta o HTML.
import type { CashFlowEntry } from "../types";

const money = (v: number) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: number) =>
  `${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const toNum = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const formatBR = (ymd?: string) => {
  if (!ymd) return "-";
  const [y, m, d] = String(ymd).slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : String(ymd);
};
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Meses (YYYY-MM) cobertos pelo período, em ordem. */
export const monthsInRange = (fromYmd: string, toYmd: string): string[] => {
  const [fy, fm] = fromYmd.slice(0, 7).split("-").map(Number);
  const [ty, tm] = toYmd.slice(0, 7).split("-").map(Number);
  const out: string[] = [];
  let y = fy;
  let m = fm;
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (out.length > 60) break;
  }
  return out;
};
const monthLabel = (key: string) => `${MESES[Number(key.slice(5, 7)) - 1]}/${key.slice(2, 4)}`;

type SubData = { total: number; byMonth: Record<string, number>; entries: CashFlowEntry[] };
type CatData = SubData & { subs: Map<string, SubData> };
export type SideData = { total: number; byMonth: Record<string, number>; count: number; cats: Map<string, CatData> };

const emptySub = (): SubData => ({ total: 0, byMonth: {}, entries: [] });

export function groupCashFlowByCategory(entries: CashFlowEntry[], fromYmd: string, toYmd: string) {
  const inPeriod = entries.filter((e) => {
    const d = String(e.date || "").slice(0, 10);
    return d >= fromYmd && d <= toYmd;
  });
  const transfers = inPeriod.filter((e) => e.isTransfer);
  const real = inPeriod.filter((e) => !e.isTransfer);

  const build = (type: CashFlowEntry["type"]): SideData => {
    const side: SideData = { total: 0, byMonth: {}, count: 0, cats: new Map() };
    real
      .filter((e) => e.type === type)
      .forEach((e) => {
        const v = toNum(e.amount);
        const month = String(e.date).slice(0, 7);
        const catName = (e.category || "").trim() || "(sem categoria)";
        const subName = (e.subcategory || "").trim() || "(sem subcategoria)";
        const cat = side.cats.get(catName) || { ...emptySub(), subs: new Map<string, SubData>() };
        const sub = cat.subs.get(subName) || emptySub();
        for (const t of [side, cat, sub] as Array<{ total: number; byMonth: Record<string, number> }>) {
          t.total += v;
          t.byMonth[month] = (t.byMonth[month] || 0) + v;
        }
        sub.entries.push(e);
        cat.entries.push(e);
        side.count += 1;
        cat.subs.set(subName, sub);
        side.cats.set(catName, cat);
      });
    return side;
  };

  return {
    entradas: build("Entrada"),
    saidas: build("Saída"),
    transfers: { count: transfers.length, total: transfers.reduce((s, e) => s + toNum(e.amount), 0) / 2 },
  };
}

export function buildCashFlowCategoryReportHtml(opts: {
  entries: CashFlowEntry[];
  fromYmd: string;
  toYmd: string;
  companyName?: string;
}): string {
  const { fromYmd, toYmd } = opts;
  const months = monthsInRange(fromYmd, toYmd);
  const nMonths = Math.max(1, months.length);
  const { entradas, saidas, transfers } = groupCashFlowByCategory(opts.entries, fromYmd, toYmd);
  const saldo = entradas.total - saidas.total;

  const monthCells = (byMonth: Record<string, number>) =>
    months.map((m) => `<td class="num">${byMonth[m] ? money(byMonth[m]) : "–"}</td>`).join("");

  const sideTable = (title: string, side: SideData, color: string) => {
    const cats = Array.from(side.cats.entries()).sort((a, b) => b[1].total - a[1].total);
    const rows = cats
      .map(([catName, cat]) => {
        const subs = Array.from(cat.subs.entries()).sort((a, b) => b[1].total - a[1].total);
        const subRows = subs
          .map(
            ([subName, sub]) => `
          <tr class="sub">
            <td>${esc(subName)} <span class="muted">(${sub.entries.length})</span></td>
            ${monthCells(sub.byMonth)}
            <td class="num">${money(sub.total)}</td>
            <td class="num">${money(sub.total / nMonths)}</td>
            <td class="num muted">${side.total ? pct((sub.total / side.total) * 100) : "–"}</td>
          </tr>`
          )
          .join("");
        return `
          <tr class="cat">
            <td>${esc(catName)}</td>
            ${monthCells(cat.byMonth)}
            <td class="num">${money(cat.total)}</td>
            <td class="num">${money(cat.total / nMonths)}</td>
            <td class="num">${side.total ? pct((cat.total / side.total) * 100) : "–"}</td>
          </tr>${subRows}`;
      })
      .join("");
    return `
      <h2 style="color:${color}">${title} <span class="muted small">(${side.count} lançamentos)</span></h2>
      <table>
        <thead><tr>
          <th style="text-align:left">Categoria / subcategoria</th>
          ${months.map((m) => `<th class="num">${monthLabel(m)}</th>`).join("")}
          <th class="num">Total</th><th class="num">Média/mês</th><th class="num">% do total</th>
        </tr></thead>
        <tbody>
          ${rows || `<tr><td colspan="${months.length + 4}" class="muted">Nenhum lançamento no período.</td></tr>`}
          <tr class="total">
            <td>TOTAL ${title.toUpperCase()}</td>
            ${monthCells(side.byMonth)}
            <td class="num">${money(side.total)}</td>
            <td class="num">${money(side.total / nMonths)}</td>
            <td class="num">100,0%</td>
          </tr>
        </tbody>
      </table>`;
  };

  const detailSection = (title: string, side: SideData) => {
    const cats = Array.from(side.cats.entries()).sort((a, b) => b[1].total - a[1].total);
    return `
      <h2 class="page-break">Anexo — ${title}: lançamentos por categoria</h2>
      ${cats
        .map(
          ([catName, cat]) => `
        <h3>${esc(catName)} — ${money(cat.total)}</h3>
        <table class="detail">
          <thead><tr><th style="width:70px">Data</th><th style="text-align:left">Subcategoria</th><th style="text-align:left">Descrição</th><th style="text-align:left">Pagamento</th><th class="num">Valor</th></tr></thead>
          <tbody>
            ${[...cat.entries]
              .sort((a, b) => String(a.date).localeCompare(String(b.date)))
              .map(
                (e) => `<tr>
                  <td>${formatBR(e.date)}</td>
                  <td>${esc(e.subcategory || "-")}</td>
                  <td>${esc(e.description || "-")}</td>
                  <td>${esc(e.paymentMethod || "-")}${e.installments ? ` (${e.installments}x)` : ""}</td>
                  <td class="num">${money(toNum(e.amount))}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>`
        )
        .join("")}`;
  };

  const summaryMonths = months
    .map(
      (m) => `<tr>
        <td>${monthLabel(m)}</td>
        <td class="num">${money(entradas.byMonth[m] || 0)}</td>
        <td class="num">${money(saidas.byMonth[m] || 0)}</td>
        <td class="num ${(entradas.byMonth[m] || 0) - (saidas.byMonth[m] || 0) < 0 ? "neg" : ""}">${money(
          (entradas.byMonth[m] || 0) - (saidas.byMonth[m] || 0)
        )}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"/>
<title>Lançamentos por categoria ${formatBR(fromYmd)} a ${formatBR(toYmd)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm 10mm; }
  body { font-family: Arial, sans-serif; font-size: 11px; color: #111; }
  h1 { font-size: 18px; color: #1e3a5f; margin: 0 0 2px; }
  h2 { font-size: 14px; margin: 18px 0 6px; }
  h3 { font-size: 12px; margin: 12px 0 4px; color: #1e3a5f; }
  .muted { color: #6b7280; } .small { font-size: 11px; font-weight: normal; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
  th { background: #1e3a5f; color: #fff; padding: 5px 6px; font-size: 10px; }
  td { padding: 3px 6px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  .num { text-align: right; white-space: nowrap; }
  tr.cat td { font-weight: 700; background: #f3f4f6; }
  tr.sub td:first-child { padding-left: 18px; }
  tr.total td { font-weight: 700; border-top: 2px solid #1e3a5f; background: #e8eef7; }
  .neg { color: #dc2626; }
  .cards { display: flex; gap: 10px; margin: 10px 0; }
  .card { flex: 1; border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px 10px; }
  .card b { display: block; font-size: 15px; margin-top: 2px; }
  table.detail td { font-size: 10px; }
  .page-break { page-break-before: always; }
  .note { font-size: 10px; color: #6b7280; margin-top: 4px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style></head><body>
  <h1>${esc(opts.companyName || "Lançamentos do Caixa")} — por categoria</h1>
  <div class="muted">Período: ${formatBR(fromYmd)} a ${formatBR(toYmd)} (${nMonths} ${nMonths === 1 ? "mês" : "meses"}) · gerado em ${new Date().toLocaleDateString("pt-BR")}</div>

  <div class="cards">
    <div class="card">Entradas<b style="color:#047857">${money(entradas.total)}</b><span class="muted">média ${money(entradas.total / nMonths)}/mês</span></div>
    <div class="card">Saídas<b style="color:#b91c1c">${money(saidas.total)}</b><span class="muted">média ${money(saidas.total / nMonths)}/mês</span></div>
    <div class="card">Saldo do período<b class="${saldo < 0 ? "neg" : ""}">${money(saldo)}</b><span class="muted">média ${money(saldo / nMonths)}/mês</span></div>
  </div>

  <table style="width:60%">
    <thead><tr><th style="text-align:left">Mês</th><th class="num">Entradas</th><th class="num">Saídas</th><th class="num">Saldo</th></tr></thead>
    <tbody>${summaryMonths}</tbody>
  </table>
  <p class="note">
    Valores pela data do lançamento no Caixa (regime de caixa). Transferências entre contas próprias ficam fora
    (${transfers.count} lançamento(s), ${money(transfers.total)} movimentados). "Média/mês" = total ÷ ${nMonths} —
    é o número para a coluna "Valor médio por mês" da planilha.
  </p>

  ${sideTable("Saídas", saidas, "#b91c1c")}
  ${sideTable("Entradas", entradas, "#047857")}
  ${detailSection("Saídas", saidas)}
  ${detailSection("Entradas", entradas)}
  <script>window.onload = function () { window.print(); };<\/script>
</body></html>`;
}

/** Abre o relatório numa aba nova e chama a impressão (Salvar como PDF). */
export function openCashFlowCategoryReport(opts: Parameters<typeof buildCashFlowCategoryReportHtml>[0]) {
  const win = window.open("", "_blank");
  if (!win) {
    alert("Permita pop-ups para gerar o PDF.");
    return;
  }
  win.document.write(buildCashFlowCategoryReportHtml(opts));
  win.document.close();
}
