import React, { useMemo, useState } from "react";
import { CashFlowEntry, Quote, Sale } from "../types";
import { cancelledQuoteIdsFrom } from "../utils/salesReport";

const money = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: number) =>
  `${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const toNum = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const toISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ymdToTime = (ymd?: string) => {
  if (!ymd) return NaN;
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map((x) => Number(x));
  if (!y || !m || !d) return NaN;
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
};
const formatBR = (ymd?: string) => {
  if (!ymd) return "-";
  const [y, m, d] = String(ymd).slice(0, 10).split("-");
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
};

type Props = {
  quotes?: Quote[] | null;
  sales?: Sale[] | null;
  cashFlow?: CashFlowEntry[] | null;
};

// Pedidos ainda em andamento: aguardando entrega ou entregues com saldo a
// receber. Fica de fora: venda cancelada em Vendas (o orçamento continua
// "Aprovado", só a venda é marcada Cancelado), venda concluída e pedido
// entregue que já foi pago por inteiro (na prática, concluído).
// Não segue o filtro de período — mostra tudo que está em aberto hoje.
const OpenOrders: React.FC<Props> = ({ quotes, sales, cashFlow }) => {
  const [clienteFilter, setClienteFilter] = useState("");
  const [daysFilter, setDaysFilter] = useState<"todos" | "0-30" | "31-60" | "61-90" | "90+">("todos");

  const qs = Array.isArray(quotes) ? quotes : [];
  const cf = Array.isArray(cashFlow) ? cashFlow : [];
  const cancelledQuoteIds = useMemo(() => cancelledQuoteIdsFrom(sales), [sales]);
  const todayStr = toISO(new Date());

  const all = useMemo(() => {
    return qs
      .filter((q) => q.status === "Aprovado" && !q.saleCompleted && !cancelledQuoteIds.has(String(q.id)))
      .map((q) => {
        const recebido = cf
          .filter((e) => e.type === "Entrada" && !e.isTransfer && String(e.orcamentoId) === String(q.id))
          .reduce((s, e) => s + toNum(e.amount), 0);
        const approvalT = ymdToTime((q as any).approvedAt) || ymdToTime((q as any).date);
        const days = Number.isNaN(approvalT) ? 0 : Math.max(0, Math.round((Date.now() - approvalT) / 86400000));
        const totalPrice = toNum(q.totalPrice);
        const pctRecebido = totalPrice > 0 ? (recebido / totalPrice) * 100 : 0;
        const deliveryDate = (q as any).deliveryDate || "";
        const isLate = Boolean(deliveryDate) && deliveryDate < todayStr;
        return {
          id: q.id, quoteNumber: q.quoteNumber, customerName: q.customerName || "",
          approvalDate: (q as any).approvedAt || q.date, totalPrice,
          recebido, days, pctRecebido, deliveryDate, isLate,
          entregue: Boolean((q as any).deliveredAt),
        };
      })
      .filter((p) => !(p.entregue && p.recebido >= p.totalPrice - 0.005))
      .sort((a, b) => b.days - a.days);
  }, [qs, cf, todayStr, cancelledQuoteIds]);

  const pedidos = useMemo(() => {
    const term = clienteFilter.trim().toLowerCase();
    return all.filter((p) => {
      if (term && !p.customerName.toLowerCase().includes(term)) return false;
      if (daysFilter === "0-30" && !(p.days <= 30)) return false;
      if (daysFilter === "31-60" && !(p.days >= 31 && p.days <= 60)) return false;
      if (daysFilter === "61-90" && !(p.days >= 61 && p.days <= 90)) return false;
      if (daysFilter === "90+" && !(p.days > 90)) return false;
      return true;
    });
  }, [all, clienteFilter, daysFilter]);
  const totalRecebido = pedidos.reduce((s, p) => s + p.recebido, 0);

  return (
    <div className="bg-white rounded-xl p-5 shadow-sm overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="font-semibold text-gray-700">Pedidos em Aberto (aguardando entrega ou pagamento)</h3>
          <p className="text-xs text-gray-500">{pedidos.length} pedido(s) — total já recebido: {money(totalRecebido)} · não segue o filtro de período</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            placeholder="Filtrar por cliente..."
            value={clienteFilter}
            onChange={(e) => setClienteFilter(e.target.value)}
            className="border rounded-lg px-2 py-1 text-sm"
          />
          <select value={daysFilter} onChange={(e) => setDaysFilter(e.target.value as any)} className="border rounded-lg px-2 py-1 text-sm">
            <option value="todos">Todos os dias em aberto</option>
            <option value="0-30">Até 30 dias</option>
            <option value="31-60">31–60 dias</option>
            <option value="61-90">61–90 dias</option>
            <option value="90+">Mais de 90 dias</option>
          </select>
        </div>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-gray-400 border-b">
            <th className="text-left py-1 px-2">Nº</th>
            <th className="text-left py-1 px-2">Cliente</th>
            <th className="text-left py-1 px-2">Situação</th>
            <th className="text-left py-1 px-2">Aprovado em</th>
            <th className="text-left py-1 px-2">Prazo prometido</th>
            <th className="text-right py-1 px-2">Valor total</th>
            <th className="text-right py-1 px-2">Recebido</th>
            <th className="text-right py-1 px-2">% recebido</th>
            <th className="text-right py-1 px-2">Dias em aberto</th>
          </tr>
        </thead>
        <tbody>
          {pedidos.map((p) => (
            <tr key={p.id} className={p.pctRecebido > 100 ? "bg-red-50" : p.pctRecebido === 0 ? "bg-orange-50" : p.pctRecebido >= 100 ? "bg-blue-50" : p.days > 30 ? "bg-yellow-50" : ""}>
              <td className="py-1.5 px-2">{p.quoteNumber ?? p.id}</td>
              <td className="py-1.5 px-2">{p.customerName}</td>
              <td className="py-1.5 px-2 whitespace-nowrap">
                {p.entregue
                  ? <span className="px-2 py-0.5 text-xs rounded-full border bg-orange-50 text-orange-700 border-orange-200">Entregue – a receber</span>
                  : <span className="px-2 py-0.5 text-xs rounded-full border bg-amber-50 text-amber-700 border-amber-200">Aguardando entrega</span>}
              </td>
              <td className="py-1.5 px-2">{formatBR(p.approvalDate)}</td>
              <td className={`py-1.5 px-2 ${p.isLate && !p.entregue ? "text-red-600 font-semibold" : ""}`}>{p.deliveryDate ? formatBR(p.deliveryDate) : "-"}</td>
              <td className="py-1.5 px-2 text-right">{money(p.totalPrice)}</td>
              <td className="py-1.5 px-2 text-right">{money(p.recebido)}</td>
              <td className={`py-1.5 px-2 text-right font-semibold ${p.pctRecebido > 100 ? "text-red-600" : p.pctRecebido === 0 ? "text-orange-600" : ""}`} title={
                p.pctRecebido > 100 ? "Recebido maior que o valor da venda — verificar crédito do cliente ou vínculo errado" :
                p.pctRecebido === 0 ? "Em produção sem sinal registrado" : undefined
              }>
                {pct(p.pctRecebido)}
              </td>
              <td className="py-1.5 px-2 text-right font-semibold">{p.days}</td>
            </tr>
          ))}
          {pedidos.length === 0 && (
            <tr><td colSpan={9} className="text-center text-gray-400 py-4">Nenhum pedido em aberto.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

export default OpenOrders;
