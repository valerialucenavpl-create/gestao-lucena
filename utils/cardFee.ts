// Taxa de cartão REAL do pedido (card "Total do Orçamento (Admin)" e cards
// por segmento). Sem dependência de execução, pra rodar também no Node.
//
// Formação de preço (não muda): o preço de tabela já embute a taxa de cartão
// do Financeiro (despesa variável "maquininha"/"cartão" — hoje 10,38%, a do
// parcelamento máximo), pra o preço não subir se o cliente parcelar.
//
// Regra:
//   • Cada recebimento lançado no pedido paga a taxa da SUA modalidade
//     (Configurações → Taxas da maquininha). PIX, dinheiro, transferência e
//     boleto: 0. Link de pagamento: taxa de crédito à vista.
//   • A maquininha cobra sobre o valor passado — o desconto não reduz a taxa;
//     desconto em pagamento no cartão sai do lucro.
//   • Saldo ainda pendente: estimado pela forma de pagamento do pedido
//     ("Cartão"/"A Definir" → taxa cheia do Financeiro, pior caso).
//   • "Ganho pagamento à vista" (informativo): a sobra da taxa embutida
//     (taxa embutida − desconto) na parte paga sem taxa. Não é somado de
//     novo ao lucro — o lucro já sobe porque a taxa real é menor.

export type CardFeeRates = {
  debito?: number;
  credito_vista?: number;
  // chave = nº de parcelas ("2" a "12")
  parcelado?: Record<string, number>;
};

export const PARCELAS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const norm = (s: unknown) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

// Taxa embutida no preço: a mesma despesa variável que o orçamento usa.
export const embeddedCardRate = (variableExpenses: { name?: string; value?: number }[] = []) =>
  num(
    variableExpenses.find((e) => {
      const n = norm(e?.name);
      return n.includes("maquininha") || n.includes("cartao");
    })?.value
  );

// Taxa (%) de um recebimento, pela forma de pagamento gravada nele.
// Modalidade sem taxa configurada usa a taxa embutida (conservador).
export const rateForReceipt = (
  methodLabel: string,
  installments: number | undefined,
  rates: CardFeeRates | undefined,
  embeddedRate: number
): number => {
  const m = norm(methodLabel).replace(/^venda\s+/, "");
  const pick = (v: number | undefined) => (v == null || !Number.isFinite(Number(v)) ? embeddedRate : Number(v));
  if (!m) return embeddedRate;
  if (m.includes("pix") || m.includes("dinheiro") || m.includes("transfer") || m.includes("boleto")) return 0;
  if (m.includes("debito")) return pick(rates?.debito);
  if (m.includes("parcelado")) {
    const n = Math.min(12, Math.max(2, Math.round(num(installments)) || 0));
    return num(installments) >= 2 ? pick(rates?.parcelado?.[String(n)]) : embeddedRate;
  }
  if (m.includes("cartao") || m.includes("credito") || m.includes("link")) return pick(rates?.credito_vista);
  return embeddedRate;
};

// Taxa (%) usada pra estimar o saldo pendente, pela forma do pedido.
export const rateForPending = (quotePaymentMethod: string, embeddedRate: number) => {
  const m = norm(quotePaymentMethod);
  if (m.includes("pix") || m.includes("dinheiro") || m.includes("transfer") || m.includes("boleto")) return 0;
  return embeddedRate; // "Cartão", "A Definir", vazio
};

export type CardFeeReceipt = { amount: number; methodLabel: string; installments?: number };

export type CardFeeResult = {
  realFee: number; // taxa real total (recebida + estimada no pendente)
  cardAmount: number; // valor passado (ou a passar) com taxa
  cashAmount: number; // valor pago (ou a pagar) sem taxa
  pendingAmount: number;
  estimated: boolean; // parte da taxa é estimativa (há saldo pendente)
  embeddedFee: number; // preço cheio × taxa embutida
  cashGain: number; // "Ganho pagamento à vista" (informativo)
  cardDiscountWarning: boolean; // desconto em pagamento no cartão
  oldFee: number; // regra antiga: max(0, taxa embutida − desconto)
};

export const computeCardFee = (p: {
  grossTotal: number; // preço cheio (antes do desconto)
  discount: number;
  totalPrice: number; // preço final
  embeddedRate: number; // % (Financeiro)
  receipts: CardFeeReceipt[];
  quotePaymentMethod: string;
  rates?: CardFeeRates;
}): CardFeeResult => {
  const totalPrice = num(p.totalPrice);
  const discount = Math.max(0, num(p.discount));
  let fee = 0;
  let cardAmount = 0;
  let cashAmount = 0;
  let received = 0;
  for (const r of p.receipts) {
    const amount = num(r.amount);
    if (!(amount > 0)) continue;
    received += amount;
    // Lançamento antigo sem forma de pagamento: segue a forma do pedido.
    const rate = String(r.methodLabel || "").trim()
      ? rateForReceipt(r.methodLabel, r.installments, p.rates, p.embeddedRate)
      : rateForPending(p.quotePaymentMethod, p.embeddedRate);
    fee += amount * (rate / 100);
    if (rate > 0) cardAmount += amount;
    else cashAmount += amount;
  }
  const pendingAmount = Math.max(0, round2(totalPrice - received));
  if (pendingAmount > 0) {
    const rate = rateForPending(p.quotePaymentMethod, p.embeddedRate);
    fee += pendingAmount * (rate / 100);
    if (rate > 0) cardAmount += pendingAmount;
    else cashAmount += pendingAmount;
  }
  const embeddedFee = num(p.grossTotal) * (p.embeddedRate / 100);
  const oldFee = Math.max(0, embeddedFee - discount);
  const base = cardAmount + cashAmount;
  const cashShare = base > 0 ? cashAmount / base : 0;
  return {
    realFee: round2(fee),
    cardAmount: round2(cardAmount),
    cashAmount: round2(cashAmount),
    pendingAmount,
    estimated: pendingAmount > 0,
    embeddedFee: round2(embeddedFee),
    cashGain: round2(oldFee * cashShare),
    cardDiscountWarning: discount > 0 && cardAmount > 0,
    oldFee: round2(oldFee),
  };
};

// Recebimentos de um pedido a partir dos lançamentos do Caixa já filtrados
// pelo pedido: só Entradas (devolução não muda a taxa já cobrada). Registro
// antigo sem forma de pagamento usa a subcategoria ("venda pix" etc.).
export const receiptsFromCashFlow = (entries: any[]): CardFeeReceipt[] =>
  entries
    .filter((e) => e?.type === "Entrada" || e?.type === "income")
    .filter((e) => !e?.isTransfer)
    .map((e) => ({
      amount: num(e.amount),
      methodLabel: String(e.paymentMethod || (String(e.subcategory || "").startsWith("venda") ? e.subcategory : "") || ""),
      installments: e.installments != null ? num(e.installments) : undefined,
    }));
