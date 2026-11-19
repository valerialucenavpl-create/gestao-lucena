// Formação de preço de venda (método planilha Excel) — a mesma usada por
// todos os produtos do orçamento (NewQuote → calculateItemPrice) e pela
// porta de enrolar automática.
//
//   1) absorve o custo fixo na base:   base = custo / (1 − custo fixo%)
//   2) aplica variáveis + lucro:      preço = base / (1 − variáveis% − margem%)
//   3) piso de lucro mínimo em R$:     se margem% × preço < mínimo,
//                                      preço = (base + mínimo) / (1 − variáveis%)

/** Passo 1. `fixedRatePct` em % (ex.: 20). Limitado a 99%. */
export const absorbFixedCost = (cost: number, fixedRatePct: number) => {
  const fixedRate = Math.min((Number(fixedRatePct) || 0) / 100, 0.99);
  const costWithFixed = fixedRate > 0 ? cost / (1 - fixedRate) : cost;
  return { costWithFixed, fixedCostValue: costWithFixed - cost };
};

/** Passos 2 e 3. Percentuais em % (ex.: 20). */
export const priceFromMargin = (
  costWithFixed: number,
  variablePct: number,
  profitMarginPct: number,
  minProfitValue = 0
) => {
  const variableCostMargin = (Number(variablePct) || 0) / 100;
  const profitMargin = (Number(profitMarginPct) || 0) / 100;
  const divisor = 1 - variableCostMargin - profitMargin;
  let unitPrice = divisor > 0 ? costWithFixed / divisor : costWithFixed * 2;

  const minProfit = Number(minProfitValue || 0);
  if (minProfit > 0) {
    const profitPerUnit = unitPrice * profitMargin;
    if (profitPerUnit < minProfit) {
      const variableDivisor = 1 - variableCostMargin;
      unitPrice = variableDivisor > 0 ? (costWithFixed + minProfit) / variableDivisor : costWithFixed + minProfit;
    }
  }
  return unitPrice;
};
