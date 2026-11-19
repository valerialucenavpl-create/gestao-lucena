import { describe, expect, it } from "vitest";
import { absorbFixedCost, priceFromMargin } from "./pricing";

describe("formação de preço (mesma de todos os produtos)", () => {
  it("absorve o custo fixo na base", () => {
    const r = absorbFixedCost(80, 20);
    expect(r.costWithFixed).toBeCloseTo(100, 10);
    expect(r.fixedCostValue).toBeCloseTo(20, 10);
  });

  it("sem custo fixo, a base é o próprio custo; limitado a 99%", () => {
    expect(absorbFixedCost(80, 0).costWithFixed).toBe(80);
    expect(absorbFixedCost(1, 150).costWithFixed).toBeCloseTo(100, 6);
  });

  it("aplica variáveis + margem sobre a base", () => {
    // 100 / (1 − 0,10 − 0,20) = 142,857…
    expect(priceFromMargin(100, 10, 20)).toBeCloseTo(142.857142, 5);
  });

  it("lucro mínimo em R$ substitui a margem quando ela rende menos", () => {
    // margem 20% de 142,86 = 28,57 < 50 → (100 + 50) / 0,9
    expect(priceFromMargin(100, 10, 20, 50)).toBeCloseTo(166.666666, 5);
    // margem já rende mais que o mínimo → não mexe
    expect(priceFromMargin(100, 10, 20, 10)).toBeCloseTo(142.857142, 5);
  });

  it("divisor inválido cai no dobro do custo (comportamento de sempre)", () => {
    expect(priceFromMargin(100, 60, 50)).toBe(200);
  });
});
