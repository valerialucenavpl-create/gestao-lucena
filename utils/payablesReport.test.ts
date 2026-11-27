import { describe, expect, it } from "vitest";
import { buildPayablesReportHtml } from "./payablesReport";

const hoje = "2026-11-27";
const rows = [
  { name: "ALUGUEL", supplier: "", category: "CUSTOS FIXOS / aluguel", amount: 1150, totalAmount: 1150, dueDate: "2026-11-10", status: "overdue" as const },
  { name: "ENERGIA", supplier: "Equatorial", category: "CUSTOS FIXOS / energia", amount: 1500, totalAmount: 1500, dueDate: "2026-11-30", status: "pending" as const },
  { name: "MOTOR", supplier: "Guaru", category: "FORNECEDORES", amount: 500, totalAmount: 1500, dueDate: "2026-11-05", installmentLabel: "1/3", status: "paid" as const, paidDate: "2026-11-05" },
];

describe("relatório de contas a pagar", () => {
  it("monta o PDF com situação, parcela e totais", () => {
    const html = buildPayablesReportHtml({ rows, periodLabel: "novembro de 2026", statusLabel: "Todas", todayYmd: hoje });
    expect(html).toContain("Vencida há 17 dia(s)");
    expect(html).toContain("Parcela 1/3");
    expect(html).toContain("Paga em 05/11/2026");
    expect(html).toMatch(/2\.650,00/); // a pagar: 1.150 + 1.500
    expect(html).toMatch(/3\.150,00/); // total geral
    expect(html).toContain("CUSTOS FIXOS / aluguel");
  });
});
