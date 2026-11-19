import { describe, expect, it } from "vitest";
import { buildCashFlowCategoryReportHtml, groupCashFlowByCategory, monthsInRange } from "./cashFlowCategoryReport";
import type { CashFlowEntry } from "../types";

const e = (p: Partial<CashFlowEntry>): CashFlowEntry =>
  ({ id: Math.random().toString(), type: "Saída", amount: 0, category: "", description: "", date: "2026-08-01", ...p }) as CashFlowEntry;

const ENTRIES: CashFlowEntry[] = [
  e({ type: "Saída", amount: 1150, category: "Despesas Fixas", subcategory: "Aluguel", date: "2026-08-05" }),
  e({ type: "Saída", amount: 1150, category: "Despesas Fixas", subcategory: "Aluguel", date: "2026-09-05" }),
  e({ type: "Saída", amount: 300, category: "Despesas Fixas", subcategory: "Água", date: "2026-09-10" }),
  e({ type: "Entrada", amount: 5000, category: "Vendas", subcategory: "Pix", date: "2026-08-20" }),
  e({ type: "Saída", amount: 999, category: "Despesas Fixas", subcategory: "Aluguel", date: "2026-10-01" }), // fora
  e({ type: "Saída", amount: 700, category: "Transferência", date: "2026-08-15", isTransfer: true }), // ignorada
  e({ type: "Entrada", amount: 700, category: "Transferência", date: "2026-08-15", isTransfer: true }),
];

describe("relatório de lançamentos por categoria", () => {
  it("meses do período", () => {
    expect(monthsInRange("2026-08-01", "2026-09-30")).toEqual(["2026-08", "2026-09"]);
    expect(monthsInRange("2026-11-01", "2027-01-15")).toEqual(["2026-11", "2026-12", "2027-01"]);
  });

  it("agrupa por categoria/subcategoria e mês, sem transferências e fora do período", () => {
    const g = groupCashFlowByCategory(ENTRIES, "2026-08-01", "2026-09-30");
    expect(g.saidas.total).toBe(2600);
    expect(g.entradas.total).toBe(5000);
    const fixas = g.saidas.cats.get("Despesas Fixas")!;
    expect(fixas.subs.get("Aluguel")!.total).toBe(2300);
    expect(fixas.byMonth).toEqual({ "2026-08": 1150, "2026-09": 1450 });
    expect(g.transfers.count).toBe(2);
  });

  it("gera o HTML com média mensal", () => {
    const html = buildCashFlowCategoryReportHtml({ entries: ENTRIES, fromYmd: "2026-08-01", toYmd: "2026-09-30" });
    expect(html).toContain("Despesas Fixas");
    expect(html).toContain("Aluguel");
    // média de 2.600 em 2 meses = 1.300
    expect(html).toMatch(/1\.300,00/);
  });
});
