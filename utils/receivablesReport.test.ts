import { describe, expect, it } from "vitest";
import { buildReceivablesReportHtml, situationOf } from "./receivablesReport";

const hoje = "2026-11-27";
const rows = [
  { osNumber: "337", customerName: "OTANER", paymentMethod: "Cartão", dueDate: "2026-02-04", amount: 5080, status: "pending" as const },
  { osNumber: "400", customerName: "Maria", paymentMethod: "PIX", dueDate: "2026-12-10", amount: 1000, status: "pending" as const },
  { osNumber: "401", customerName: "Maria", paymentMethod: "PIX", dueDate: "2026-12-20", amount: 500, status: "pending" as const, awaitingDelivery: true },
  { osNumber: "52", customerName: "Lucas", paymentMethod: "PIX", dueDate: "2026-08-08", amount: 7560, status: "received" as const, receivedAt: "2026-08-10" },
];

describe("relatório de contas a receber", () => {
  it("classifica a situação de cada título", () => {
    expect(rows.map((r) => situationOf(r, hoje))).toEqual(["vencido", "a_vencer", "na_entrega", "recebido"]);
  });

  it("monta o PDF com total a receber (sem os recebidos) e total por cliente", () => {
    const html = buildReceivablesReportHtml({ rows, statusLabel: "Todos", todayYmd: hoje });
    expect(html).toContain("OTANER");
    expect(html).toContain("Vencido há 296 dia(s)");
    expect(html).toMatch(/6\.580,00/); // a receber: 5.080 + 1.000 + 500
    expect(html).toMatch(/14\.140,00/); // total geral da lista
  });
});
