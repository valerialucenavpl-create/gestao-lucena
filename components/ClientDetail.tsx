import React, { useMemo } from "react";
import { CashFlowEntry, Quote, Sale } from "../types";
import { getSaleStatus, SaleStatus } from "../utils/saleStatus";
import { resolveQuoteUUID } from "../utils/resolveQuoteUUID";

type ClientLite = { id: string; name: string; phone?: string | null; address?: string | null };

type Props = {
  client: ClientLite;
  quotes?: Quote[] | null;
  sales?: Sale[] | null;
  /** Lançamentos do Caixa — pra saber quanto de cada venda já foi pago. */
  cashFlow?: CashFlowEntry[] | null;
  onOpenQuote: (quoteId: string) => void;
  onBack: () => void;
};

const money = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const formatDateBR = (value: unknown): string => {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(String(value));
  if (isNaN(d.getTime())) return "—";
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
};

const STATUS_STYLES: Record<SaleStatus, string> = {
  Aguardando: "bg-amber-50 text-amber-700 border-amber-200",
  "Pendente em aprovação": "bg-sky-50 text-sky-700 border-sky-200",
  "Entregue – a receber": "bg-orange-50 text-orange-700 border-orange-200",
  Cancelado: "bg-rose-50 text-rose-700 border-rose-200",
  Concluído: "bg-green-50 text-green-700 border-green-200",
};

const ClientDetail: React.FC<Props> = ({ client, quotes, sales, cashFlow, onOpenQuote, onBack }) => {
  const safeQuotes = Array.isArray(quotes) ? quotes : [];
  const safeSales = Array.isArray(sales) ? sales : [];

  const getQuote = (quoteId: string) => safeQuotes.find((q) => String(q.id) === String(quoteId));

  // Vendas ligadas a esse cliente — por client_id do orçamento de origem
  // (fallback por nome, pra cadastros antigos sem o vínculo estruturado).
  const clientSales = useMemo(() => {
    const normalizedName = (client.name || "").toLowerCase().trim();
    return safeSales
      .map((sale) => {
        const quoteId = resolveQuoteUUID(sale, safeQuotes);
        const quote = getQuote(quoteId);
        const matchesById = quote && String(quote.clientId) === String(client.id);
        const matchesByName = !quote && (sale.customerName || "").toLowerCase().trim() === normalizedName;
        if (!matchesById && !matchesByName) return null;
        return {
          sale,
          quote,
          quoteId,
          status: getSaleStatus(quote),
          amount: Number((sale as any).amount ?? quote?.totalPrice ?? 0),
          date: (sale as any).saleDate ?? quote?.date,
          quoteNumber: quote?.quoteNumber,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => {
        const ta = a.date ? new Date(a.date).getTime() : 0;
        const tb = b.date ? new Date(b.date).getTime() : 0;
        return tb - ta;
      }) as {
        sale: Sale; quote?: Quote; quoteId: string; status: SaleStatus; amount: number; date: unknown; quoteNumber?: number;
      }[];
  }, [safeSales, safeQuotes, client.id, client.name]);

  const totalComprado = clientSales
    .filter((s) => s.status !== "Cancelado")
    .reduce((sum, s) => sum + s.amount, 0);

  // ── Pago / em aberto por venda ──
  // Pago = entradas do Caixa ligadas ao pedido − devoluções ao cliente.
  // Conta TODAS as vendas ativas, inclusive as ainda não entregues
  // ("Aguardando"): o cliente já deve o valor. Venda concluída = quitada.
  const safeCash = Array.isArray(cashFlow) ? cashFlow : [];
  const paidByQuote = useMemo(() => {
    const m = new Map<string, number>();
    safeCash.forEach((e) => {
      if (!e.orcamentoId || e.isTransfer) return;
      const k = String(e.orcamentoId);
      const v = Number(e.amount || 0);
      if (e.type === "Entrada") m.set(k, (m.get(k) || 0) + v);
      else if ((e as any).movementKind === "devolucao") m.set(k, (m.get(k) || 0) - v);
    });
    return m;
  }, [safeCash]);

  const financeOf = (row: (typeof clientSales)[number]) => {
    const active = row.status !== "Cancelado" && row.status !== "Pendente em aprovação";
    if (!active) return { active: false, paid: 0, open: 0 };
    const paidRaw = Math.max(0, paidByQuote.get(String(row.quoteId)) || 0);
    if (row.status === "Concluído") return { active: true, paid: row.amount, open: 0 };
    const open = Math.max(0, row.amount - paidRaw);
    return { active: true, paid: Math.min(paidRaw, row.amount), open: open < 0.01 ? 0 : open };
  };

  const resumo = clientSales.reduce(
    (acc, row) => {
      const f = financeOf(row);
      if (!f.active) return acc;
      acc.total += row.amount;
      acc.paid += f.paid;
      acc.open += f.open;
      if (f.open > 0) {
        acc.openCount += 1;
        if (row.status === "Aguardando") acc.openNotDelivered += f.open;
      }
      return acc;
    },
    { total: 0, paid: 0, open: 0, openCount: 0, openNotDelivered: 0 }
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-5 shadow-sm">
        <button onClick={onBack} className="text-primary-700 hover:underline text-sm mb-3 inline-block">
          ← Voltar para Clientes
        </button>
        <h2 className="text-2xl font-bold text-gray-800">{client.name}</h2>
        {client.phone && <p className="text-sm text-gray-500">{client.phone}</p>}
        {client.address && <p className="text-sm text-gray-500">{client.address}</p>}
        {resumo.open > 0.009 && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
            <p className="text-sm font-bold text-red-700">
              ⚠ Cliente com débito em aberto: {money(resumo.open)}
            </p>
            <p className="text-xs text-red-600 mt-0.5">
              {resumo.openCount} venda(s) com saldo a pagar
              {resumo.openNotDelivered > 0.009 &&
                ` — ${money(resumo.openNotDelivered)} de vendas ainda não entregues`}
              .
            </p>
          </div>
        )}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4 max-w-3xl">
          <div className="border rounded-lg p-3">
            <p className="text-xs text-gray-400">Vendas vinculadas</p>
            <p className="text-xl font-bold text-gray-800">{clientSales.length}</p>
          </div>
          <div className="border rounded-lg p-3">
            <p className="text-xs text-gray-400">Total das compras</p>
            <p className="text-xl font-bold text-gray-800">{money(resumo.total)}</p>
          </div>
          <div className="border rounded-lg p-3">
            <p className="text-xs text-gray-400">Valor pago</p>
            <p className="text-xl font-bold text-green-600">{money(resumo.paid)}</p>
          </div>
          <div className={`border rounded-lg p-3 ${resumo.open > 0.009 ? "border-red-300 bg-red-50" : ""}`}>
            <p className="text-xs text-gray-400">Valor restante</p>
            <p className={`text-xl font-bold ${resumo.open > 0.009 ? "text-red-600" : "text-gray-800"}`}>{money(resumo.open)}</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {clientSales.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-500">
            Nenhuma venda encontrada para esse cliente.
          </div>
        ) : (
          clientSales.map((row) => (
            <button
              key={String(row.sale.id)}
              type="button"
              onClick={() => row.quoteId && onOpenQuote(row.quoteId)}
              disabled={!row.quoteId}
              className="w-full text-left rounded-xl border border-gray-200 bg-white p-4 shadow-sm hover:shadow-md hover:border-primary-300 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <p className="text-sm font-semibold text-primary-700">
                    {row.quoteNumber ? `OS #${row.quoteNumber}` : "Venda"}
                  </p>
                  <p className="text-xs text-gray-500">{formatDateBR(row.date)}</p>
                </div>
                <div className="flex items-center gap-3">
                  {(() => {
                    const f = financeOf(row);
                    if (!f.active || f.open <= 0.009) return null;
                    return (
                      <span className="text-xs text-right leading-tight">
                        <span className="block text-gray-500">Pago {money(f.paid)}</span>
                        <span className="block font-bold text-red-600">Falta {money(f.open)}</span>
                      </span>
                    );
                  })()}
                  <span className="text-lg font-bold text-green-600">{money(row.amount)}</span>
                  <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${STATUS_STYLES[row.status]}`}>
                    {row.status}
                  </span>
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};

export default ClientDetail;
