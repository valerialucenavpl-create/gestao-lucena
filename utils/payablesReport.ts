// Relatório de Contas a Pagar em PDF (impressão do navegador → "Salvar como
// PDF"). Recebe as linhas já filtradas pela tela (mês/todo o período +
// Todas/Pendentes/Pagas), uma por parcela, e monta: resumo por situação,
// lista por vencimento e total por categoria. Função pura: só gera o HTML.

export type PayableReportStatus = "overdue" | "pending" | "partial" | "paid";

export type PayableReportRow = {
  name: string;
  supplier: string;
  category: string;
  amount: number; // valor desta parcela (ou da conta à vista)
  totalAmount: number; // valor total da conta
  dueDate: string; // YYYY-MM-DD
  installmentLabel?: string; // "1/3"
  status: PayableReportStatus;
  paidDate?: string;
};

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

const STATUS_LABEL: Record<PayableReportStatus, string> = {
  overdue: "Vencida",
  pending: "A vencer",
  partial: "Parcial",
  paid: "Paga",
};

export function buildPayablesReportHtml(opts: {
  rows: PayableReportRow[];
  periodLabel: string;
  statusLabel: string;
  todayYmd: string;
}): string {
  const { todayYmd } = opts;
  // A pagar primeiro (por vencimento), pagas no fim.
  const rows = [...opts.rows].sort((a, b) => {
    const ap = a.status === "paid";
    const bp = b.status === "paid";
    if (ap !== bp) return ap ? 1 : -1;
    return (a.dueDate || "").localeCompare(b.dueDate || "");
  });

  const sum = (pred: (r: PayableReportRow) => boolean) =>
    rows.filter(pred).reduce((s, r) => s + r.amount, 0);
  const count = (pred: (r: PayableReportRow) => boolean) => rows.filter(pred).length;
  const aPagar = sum((r) => r.status !== "paid");
  const vencido = sum((r) => r.status === "overdue");
  const aVencer = sum((r) => r.status === "pending" || r.status === "partial");
  const pago = sum((r) => r.status === "paid");
  const totalGeral = rows.reduce((s, r) => s + r.amount, 0);

  const byCategory = new Map<string, { aPagar: number; pago: number; count: number }>();
  rows.forEach((r) => {
    const key = r.category || "(sem categoria)";
    const c = byCategory.get(key) || { aPagar: 0, pago: 0, count: 0 };
    if (r.status === "paid") c.pago += r.amount;
    else c.aPagar += r.amount;
    c.count += 1;
    byCategory.set(key, c);
  });
  const categories = Array.from(byCategory.entries()).sort((a, b) => b[1].aPagar + b[1].pago - (a[1].aPagar + a[1].pago));

  const lines = rows
    .map((r) => {
      const situacao =
        r.status === "paid"
          ? `Paga${r.paidDate ? ` em ${fmt(r.paidDate)}` : ""}`
          : r.status === "overdue"
          ? `Vencida há ${daysBetween(r.dueDate, todayYmd)} dia(s)`
          : r.dueDate
          ? `${STATUS_LABEL[r.status]} · vence em ${daysBetween(todayYmd, r.dueDate)} dia(s)`
          : STATUS_LABEL[r.status];
      return `<tr class="${r.status}">
        <td>${esc(r.name)}</td>
        <td>${esc(r.supplier || "—")}</td>
        <td>${esc(r.category || "—")}</td>
        <td>${fmt(r.dueDate)}</td>
        <td>${r.installmentLabel ? `Parcela ${esc(r.installmentLabel)}` : "À vista"}</td>
        <td>${situacao}</td>
        <td class="num">${money(r.amount)}</td>
      </tr>`;
    })
    .join("");

  const card = (label: string, value: number, n: number, color: string) =>
    n ? `<div class="card"><span>${label} (${n})</span><b style="color:${color}">${money(value)}</b></div>` : "";

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"/>
<title>Contas a Pagar — ${esc(opts.periodLabel)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm 10mm; }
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
  td { padding: 4px 6px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  .num { text-align: right; white-space: nowrap; }
  tr.overdue td { color: #b91c1c; }
  tr.paid td { color: #047857; }
  tr.total td { font-weight: 700; border-top: 2px solid #1e3a5f; background: #e8eef7; color: #111; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style></head><body>
  <h1>Contas a Pagar</h1>
  <div class="muted">${esc(opts.periodLabel)} · ${esc(opts.statusLabel)} · ${rows.length} lançamento(s) · gerado em ${fmt(todayYmd)}</div>

  <div class="cards">
    ${card("Total a pagar", aPagar, count((r) => r.status !== "paid"), "#1d4ed8")}
    ${card("Vencidas", vencido, count((r) => r.status === "overdue"), "#b91c1c")}
    ${card("A vencer", aVencer, count((r) => r.status === "pending" || r.status === "partial"), "#0369a1")}
    ${card("Pagas", pago, count((r) => r.status === "paid"), "#047857")}
  </div>

  <h2>Contas (por vencimento)</h2>
  <table>
    <thead><tr><th>Conta</th><th>Fornecedor</th><th>Categoria</th><th>Vencimento</th><th>Parcela</th><th>Situação</th><th class="num">Valor</th></tr></thead>
    <tbody>
      ${lines || `<tr><td colspan="7" class="muted">Nenhuma conta no filtro escolhido.</td></tr>`}
      <tr class="total"><td colspan="6">TOTAL</td><td class="num">${money(totalGeral)}</td></tr>
    </tbody>
  </table>

  ${
    categories.length
      ? `<h2>Por categoria</h2>
  <table>
    <thead><tr><th>Categoria</th><th class="num">Lançamentos</th><th class="num">A pagar</th><th class="num">Pago</th><th class="num">Total</th></tr></thead>
    <tbody>
      ${categories
        .map(
          ([name, c]) => `<tr><td>${esc(name)}</td><td class="num">${c.count}</td><td class="num">${
            c.aPagar ? money(c.aPagar) : "—"
          }</td><td class="num">${c.pago ? money(c.pago) : "—"}</td><td class="num">${money(c.aPagar + c.pago)}</td></tr>`
        )
        .join("")}
      <tr class="total"><td colspan="2">TOTAL</td><td class="num">${money(aPagar)}</td><td class="num">${money(pago)}</td><td class="num">${money(totalGeral)}</td></tr>
    </tbody>
  </table>`
      : ""
  }
  <p class="muted" style="margin-top:10px">Contas parceladas aparecem uma linha por parcela, no vencimento de cada uma.</p>
  <script>window.onload = function () { window.print(); };<\/script>
</body></html>`;
}

export function openPayablesReport(opts: Parameters<typeof buildPayablesReportHtml>[0]) {
  const win = window.open("", "_blank");
  if (!win) {
    alert("Permita pop-ups para gerar o PDF.");
    return;
  }
  win.document.write(buildPayablesReportHtml(opts));
  win.document.close();
}
