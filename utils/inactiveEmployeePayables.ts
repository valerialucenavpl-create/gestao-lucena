// Contas a Pagar de funcionário desativado: a partir da data de desligamento
// as parcelas EM ABERTO deixam de aparecer (Contas a Pagar, Dashboard,
// projeção do DFC). Ficam visíveis:
//   • o que já foi pago (histórico);
//   • parcela em aberto com vencimento até a data de desligamento (ainda é
//     devida a ele — acerto de saída etc.).
// Se o funcionário for reativado, tudo volta (nada é apagado).
//
// Conta ligada ao funcionário: pelo vínculo (employee_id) ou, em conta
// antiga sem vínculo e de categoria FUNCIONARIO, pelo Fornecedor igual ao
// primeiro nome de UM único funcionário (mesma regra do vínculo automático).

export type EmployeeLite = {
  id: number;
  name: string;
  active: boolean;
  terminationDate?: string | null;
};

const firstName = (s: string) =>
  String(s || "").trim().split(/\s+/)[0].normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

export const employeeLiteFromRow = (e: any): EmployeeLite => ({
  id: Number(e.id),
  name: e.name || "",
  active: e.active !== false,
  terminationDate: e.termination_date ? String(e.termination_date).slice(0, 10) : null,
});

export const employeeOfPayable = (
  p: { employeeId?: number | null; supplier?: string; payableCategory?: string },
  employees: EmployeeLite[]
): EmployeeLite | undefined => {
  if (p.employeeId != null) return employees.find((e) => e.id === Number(p.employeeId));
  if (String(p.payableCategory || "").toUpperCase() !== "FUNCIONARIO") return undefined;
  const sup = firstName(p.supplier || "");
  if (!sup) return undefined;
  const matches = employees.filter((e) => firstName(e.name) === sup);
  return matches.length === 1 ? matches[0] : undefined;
};

// true → esconder a linha (parcela ou conta à vista).
export const hiddenForInactiveEmployee = (
  emp: EmployeeLite | undefined,
  dueDate: string | undefined,
  paid: boolean
) => {
  if (!emp || emp.active || paid) return false;
  // Sem data de desligamento registrada: esconde tudo que está em aberto.
  if (!emp.terminationDate) return true;
  return !dueDate || String(dueDate).slice(0, 10) > emp.terminationDate;
};

// Atalho para linhas cruas do banco (snake_case: employee_id, supplier,
// payable_category).
export const employeeOfPayableRow = (row: any, employees: EmployeeLite[]) =>
  employeeOfPayable(
    {
      employeeId: row?.employee_id != null ? Number(row.employee_id) : null,
      supplier: row?.supplier || "",
      payableCategory: row?.payable_category || row?.payableCategory || "",
    },
    employees
  );
