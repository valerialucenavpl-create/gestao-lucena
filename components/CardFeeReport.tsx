import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../services/supabase";
import { getCashFlowSettings } from "../services/cashflowSettingsServices";
import { CashFlowEntry, Quote, Sale } from "../types";
import { cancelledQuoteIdsFrom, isCancelledSale } from "../utils/salesReport";
import {
  computeCardFee,
  embeddedCardRate,
  receiptsFromCashFlow,
  type CardFeeRates,
} from "../utils/cardFee";

// Relatório (só leitura, Admin) do efeito da regra nova de taxa de cartão
// (utils/cardFee.ts) nas vendas já registradas: lucro com a taxa antiga
// (machineFee salvo = taxa embutida − desconto) × lucro com a taxa real
// (pela forma de pagamento de cada recebimento). Nada é gravado — o lucro
// do pedido é calculado na hora, então a mudança no código já vale pra todos.

type Props = { quotes: Quote[]; sales: Sale[]; cashFlow: CashFlowEntry[] };

const money = (n: number) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const norm = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

type Row = {
  number: string;
  customer: string;
  method: string;
  oldProfit: number;
  newProfit: number;
  diff: number;
  estimated: boolean;
};

const CardFeeReport: React.FC<Props> = ({ quotes, sales, cashFlow }) => {
  const [variableExpenses, setVariableExpenses] = useState<{ name: string; value: number }[]>([]);
  const [rates, setRates] = useState<CardFeeRates | undefined>(undefined);
  const [onlyChanged, setOnlyChanged] = useState(true);

  useEffect(() => {
    supabase
      .from("variable_expenses")
      .select("*")
      .then(({ data }) => setVariableExpenses((data ?? []).map((e: any) => ({ name: e.name || "", value: Number(e.value || 0) }))));
    getCashFlowSettings().then((r) => r.ok && setRates(r.data.cardFeeRates));
  }, []);

  const embeddedRate = embeddedCardRate(variableExpenses);
  const commissionRate =
    variableExpenses.find((e) => norm(e.name).includes("comissao"))?.value || 0;

  const rows = useMemo<Row[]>(() => {
    if (!variableExpenses.length) return [];
    const cancelled = cancelledQuoteIdsFrom(sales);
    return quotes
      .filter((q) => q.status === "Aprovado" && !isCancelledSale(q, cancelled))
      .map((q) => {
        const totalPrice = Number(q.totalPrice || 0);
        const discount = Number(q.discount || 0);
        const entries = cashFlow.filter(
          (e: any) => String(e.orcamentoId ?? "") === String(q.id) || e.subcategory === `quote:${q.id}`
        );
        const receipts = receiptsFromCashFlow(entries);
        const fee = computeCardFee({
          grossTotal: totalPrice - Number(q.referralCommissionValue || 0) + discount,
          discount,
          totalPrice,
          embeddedRate,
          receipts,
          quotePaymentMethod: String(q.paymentMethod || ""),
          rates,
        });
        // Mesma conta do card "Total do Orçamento (Admin)" — só a taxa muda.
        const installation = (q.installationCostItems || []).reduce((s, i) => s + (Number(i.value) || 0), 0);
        const base =
          totalPrice -
          Number(q.costOfGoods || 0) -
          installation -
          totalPrice * (commissionRate / 100) -
          Number(q.taxes || 0) -
          Number(q.fixedCosts || 0);
        const oldProfit = base - Number(q.machineFee || 0);
        const newProfit = base - fee.realFee;
        const methods = Array.from(new Set(receipts.map((r) => r.methodLabel.replace(/^venda\s+/i, "") || "—")));
        const method =
          (methods.length ? methods.join(" + ") : "") +
          (fee.pendingAmount > 0 ? `${methods.length ? " + " : ""}pendente: ${q.paymentMethod || "A Definir"}` : "");
        return {
          number: String(q.quoteNumber ?? ""),
          customer: q.customerName || "",
          method,
          oldProfit,
          newProfit,
          diff: newProfit - oldProfit,
          estimated: fee.estimated,
        };
      })
      .sort((a, b) => Number(b.number) - Number(a.number));
  }, [quotes, sales, cashFlow, variableExpenses, rates, embeddedRate, commissionRate]);

  const shown = onlyChanged ? rows.filter((r) => Math.abs(r.diff) >= 0.01) : rows;
  const totalDiff = rows.reduce((s, r) => s + r.diff, 0);
  const totalUp = rows.filter((r) => r.diff >= 0.01).reduce((s, r) => s + r.diff, 0);
  const totalDown = rows.filter((r) => r.diff <= -0.01).reduce((s, r) => s + r.diff, 0);

  const exportPdf = () => {
    const win = window.open("", "_blank");
    if (!win) return alert("Permita pop-ups para gerar o PDF.");
    const tr = shown
      .map(
        (r) => `<tr><td>${esc(r.number)}</td><td>${esc(r.customer)}</td><td>${esc(r.method)}${r.estimated ? " *" : ""}</td>
        <td class="n">${money(r.oldProfit)}</td><td class="n">${money(r.newProfit)}</td>
        <td class="n" style="color:${r.diff >= 0 ? "#15803d" : "#b91c1c"}">${money(r.diff)}</td></tr>`
      )
      .join("");
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Taxa de cartão — antes e depois</title>
      <style>body{font-family:Arial,sans-serif;font-size:11px;margin:24px}h1{font-size:16px}table{width:100%;border-collapse:collapse}
      th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}td.n,th.n{text-align:right}tfoot td{font-weight:bold;border-top:2px solid #333}</style>
      </head><body><h1>Taxa de cartão — lucro antes e depois da regra nova</h1>
      <p>Vendas aprovadas e não canceladas. Taxa embutida (Financeiro): ${embeddedRate}%. * = parte da taxa estimada (saldo pendente).</p>
      <table><thead><tr><th>Nº</th><th>Cliente</th><th>Forma de pagamento</th><th class="n">Lucro antigo</th><th class="n">Lucro novo</th><th class="n">Diferença</th></tr></thead>
      <tbody>${tr}</tbody><tfoot><tr><td colspan="5">Total da diferença (${rows.length} pedidos)</td><td class="n">${money(totalDiff)}</td></tr></tfoot></table>
      <script>window.onload=()=>window.print()</script></body></html>`);
    win.document.close();
  };

  if (!variableExpenses.length) return <p className="text-sm text-gray-500 p-4">Carregando…</p>;

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-800 dark:text-white">Taxa de cartão — lucro antes e depois</h2>
          <p className="text-xs text-gray-500 max-w-3xl">
            Só leitura — nada é gravado. O lucro do pedido é calculado na hora, então a regra nova já vale para todas as
            vendas. Taxa embutida (Financeiro): <b>{embeddedRate}%</b>. Vendas aprovadas e não canceladas. * = parte da
            taxa é estimada (saldo ainda pendente).
          </p>
        </div>
        <button onClick={exportPdf} className="bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold rounded-lg px-4 py-2">
          Exportar PDF
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border p-3"><p className="text-xs text-gray-500">Pedidos</p><p className="text-lg font-bold">{rows.length}</p></div>
        <div className="rounded-lg border p-3"><p className="text-xs text-gray-500">Lucro sobe (PIX/dinheiro)</p><p className="text-lg font-bold text-green-600">{money(totalUp)}</p></div>
        <div className="rounded-lg border p-3"><p className="text-xs text-gray-500">Lucro cai (cartão c/ desconto)</p><p className="text-lg font-bold text-red-600">{money(totalDown)}</p></div>
        <div className="rounded-lg border p-3"><p className="text-xs text-gray-500">Diferença total</p><p className={`text-lg font-bold ${totalDiff >= 0 ? "text-green-600" : "text-red-600"}`}>{money(totalDiff)}</p></div>
      </div>

      <label className="flex items-center gap-2 text-sm text-gray-600">
        <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
        Mostrar só pedidos com diferença
      </label>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-200">
            <tr>
              <th className="p-2 text-left">Nº</th>
              <th className="p-2 text-left">Cliente</th>
              <th className="p-2 text-left">Forma de pagamento</th>
              <th className="p-2 text-right">Lucro antigo</th>
              <th className="p-2 text-right">Lucro novo</th>
              <th className="p-2 text-right">Diferença</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.number + r.customer} className="border-t dark:border-gray-700">
                <td className="p-2">{r.number}</td>
                <td className="p-2">{r.customer}</td>
                <td className="p-2 text-gray-600 dark:text-gray-300">{r.method}{r.estimated ? " *" : ""}</td>
                <td className="p-2 text-right">{money(r.oldProfit)}</td>
                <td className="p-2 text-right">{money(r.newProfit)}</td>
                <td className={`p-2 text-right font-semibold ${r.diff >= 0 ? "text-green-600" : "text-red-600"}`}>{money(r.diff)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 font-bold">
              <td className="p-2" colSpan={5}>Total da diferença ({rows.length} pedidos)</td>
              <td className={`p-2 text-right ${totalDiff >= 0 ? "text-green-600" : "text-red-600"}`}>{money(totalDiff)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};

export default CardFeeReport;
