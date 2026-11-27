// Relatório de Contas a Receber em PDF (impressão do navegador → "Salvar
// como PDF"). Recebe as linhas já filtradas pela tela (status + período de
// prazo) e monta: resumo por situação, lista ordenada por prazo e total por
// cliente. Função pura: só gera o HTML.

export type ReceivableReportRow = {
  osNumber: string;
  customerName: string;
  paymentMethod: string;
  dueDate: string; // YYYY-MM-DD
  amount: number;
  status: "pending" | "received";
  awaitingDelivery?: boolean;
  receivedAt?: string;
};

export type ReceivableSituation = "vencido" | "a_vencer" | "na_entrega" | "recebido";

const money = (n: number) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fmt = (ymd?: string) => {
  if (!ymd) return "—";
  const [y, m, d] = String(ymd).slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : String(ymd);
};
const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);

export const situationOf = (r: ReceivableReportRow, todayYmd: string): ReceivableSituation => {
  if (r.status === "received") return "recebido";
  if (r.awaitingDelivery) return "na_entrega";
  if (r.dueDate && r.dueDate < todayYmd) return "vencido";
  return "a_vencer";
};

const SITUATION_LABEL: Record<ReceivableSituation, string> = {
  vencido: "Vencido",
  a_vencer: "A vencer",
  na_entrega: "A receber na entrega",
  recebido: "Recebido",
};

export function buildReceivablesReportHtml(opts: {
  rows: ReceivableReportRow[];
  statusLabel: string;
  dateFrom?: string;
  dateTo?: string;
  todayYmd: string;
}): string {
  const { todayYmd } = opts;
  const rows = [...opts.rows].sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""));

  const bySituation: Record<ReceivableSituation, { total: number; count: number }> = {
    vencido: { total: 0, count: 0 },
    a_vencer: { total: 0, count: 0 },
    na_entrega: { total: 0, count: 0 },
    recebido: { total: 0, count: 0 },
  };
  rows.forEach((r) => {
    const s = situationOf(r, todayYmd);
    bySituation[s].total += r.amount;
    bySituation[s].count += 1;
  });
  const totalGeral = rows.reduce((s, r) => s + r.amount, 0);
  const totalAReceber = bySituation.vencido.total + bySituation.a_vencer.total + bySituation.na_entrega.total;

  const byClient = new Map<string, { total: number; count: number; vencido: number }>();
  rows.forEach((r) => {
    if (r.status === "received") return;
    const c = byClient.get(r.customerName) || { total: 0, count: 0, vencido: 0 };
    c.total += r.amount;
    c.count += 1;
    if (situationOf(r, todayYmd) === "vencido") c.vencido += r.amount;
    byClient.set(r.customerName, c);
  });
  const clients = Array.from(byClient.entries()).sort((a, b) => b[1].total - a[1].total);

  const periodo =
    opts.dateFrom || opts.dateTo
      ? `Prazo de ${opts.dateFrom ? fmt(opts.dateFrom) : "início"} até ${opts.dateTo ? fmt(opts.dateTo) : "hoje em diante"}`
      : "Todos os prazos";

  const lines = rows
    .map((r) => {
      const s = situationOf(r, todayYmd);
      const detalhe =
        s === "vencido"
          ? `Vencido há ${daysBetween(r.dueDate, todayYmd)} dia(s)`
          : s === "recebido"
          ? `Recebido${r.receivedAt ? ` em ${fmt(r.receivedAt)}` : ""}`
          : s === "na_entrega"
          ? "A receber na entrega"
          : `Vence em ${daysBetween(todayYmd, r.dueDate)} dia(s)`;
      return `<tr class="${s}">
        <td>#${esc(r.osNumber)}</td>
        <td>${esc(r.customerName)}</td>
        <td>${esc(r.paymentMethod || "—")}</td>
        <td>${fmt(r.dueDate)}</td>
        <td>${detalhe}</td>
        <td class="num">${money(r.amount)}</td>
      </tr>`;
    })
    .join("");

  const card = (s: ReceivableSituation, color: string) =>
    bySituation[s].count
      ? `<div class="card"><span>${SITUATION_LABEL[s]} (${bySituation[s].count})</span><b style="color:${color}">${money(
          bySituation[s].total
        )}</b></div>`
      : "";

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"/>
<title>Contas a Receber — ${esc(periodo)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  body { font-family: Arial, sans-serif; font-size: 11px; color: #111; }
  h1 { font-size: 18px; color: #1e3a5f; margin: 0 0 2px; }
  h2 { font-size: 13px; margin: 16px 0 6px; color: #1e3a5f; }
  .muted { color: #6b7280; }
  .cards { display: flex; gap: 8px; margin: 10px 0 4px; flex-wrap: wrap; }
  .card { flex: 1; min-width: 120px; border: 1px solid #e5e7eb; border-radius: 6px; padding: 7px 9px; }
  .card span { display: block; font-size: 10px; color: #6b7280; }
  .card b { font-size: 14px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #1e3a5f; color: #fff; padding: 5px 6px; font-size: 10px; text-align: left; }
  td { padding: 4px 6px; border-bottom: 1px solid #e5e7eb; }
  .num { text-align: right; white-space: nowrap; }
  tr.vencido td { color: #b91c1c; }
  tr.recebido td { color: #047857; }
  tr.total td { font-weight: 700; border-top: 2px solid #1e3a5f; background: #e8eef7; color: #111; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style></head><body>
  <h1>Contas a Receber</h1>
  <div class="muted">${esc(opts.statusLabel)} · ${esc(periodo)} · ${rows.length} título(s) · gerado em ${fmt(todayYmd)}</div>

  <div class="cards">
    <div class="card"><span>Total a receber</span><b style="color:#b91c1c">${money(totalAReceber)}</b></div>
    ${card("vencido", "#b91c1c")}
    ${card("a_vencer", "#047857")}
    ${card("na_entrega", "#0369a1")}
    ${card("recebido", "#047857")}
  </div>

  <h2>Títulos (por prazo)</h2>
  <table>
    <thead><tr><th>OS</th><th>Cliente</th><th>Pagamento</th><th>Prazo</th><th>Situação</th><th class="num">Valor</th></tr></thead>
    <tbody>
      ${lines || `<tr><td colspan="6" class="muted">Nenhum título no filtro escolhido.</td></tr>`}
      <tr class="total"><td colspan="5">TOTAL</td><td class="num">${money(totalGeral)}</td></tr>
    </tbody>
  </table>

  ${
    clients.length
      ? `<h2>A receber por cliente</h2>
  <table>
    <thead><tr><th>Cliente</th><th class="num">Títulos</th><th class="num">Vencido</th><th class="num">Total a receber</th></tr></thead>
    <tbody>
      ${clients
        .map(
          ([name, c]) => `<tr><td>${esc(name)}</td><td class="num">${c.count}</td><td class="num">${
            c.vencido ? money(c.vencido) : "—"
          }</td><td class="num">${money(c.total)}</td></tr>`
        )
        .join("")}
      <tr class="total"><td colspan="3">TOTAL</td><td class="num">${money(totalAReceber)}</td></tr>
    </tbody>
  </table>`
      : ""
  }
  <p class="muted" style="margin-top:10px">Valores refletem o Caixa: para títulos com pagamento parcial aparece só o que ainda falta receber.</p>
  <script>window.onload = function () { window.print(); };<\/script>
</body></html>`;
}

export function openReceivablesReport(opts: Parameters<typeof buildReceivablesReportHtml>[0]) {
  const win = window.open("", "_blank");
  if (!win) {
    alert("Permita pop-ups para gerar o PDF.");
    return;
  }
  win.document.write(buildReceivablesReportHtml(opts));
  win.document.close();
}
