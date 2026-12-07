-- Contas a Pagar de funcionário desativado continuavam aparecendo (ex.: RYAN)
-- porque não estavam vinculadas ao funcionário (employee_id vazio).
-- O vínculo automático de 2026-10-02 só considerava funcionários ATIVOS,
-- então quem já estava desativado ficou de fora.
--
-- Este script liga a conta ao funcionário quando o Fornecedor bate com o
-- primeiro nome de UM único funcionário (ativo ou desativado).
-- Nada é apagado: se o funcionário for reativado, as contas voltam.

-- 1) CONFERIR ANTES (só lê, não altera nada):
select p.id, p.name, p.supplier, p.payable_category, e.id as employee_id, e.name as funcionario, e.active
from public.payables p
join public.employees e
  on upper(split_part(trim(e.name), ' ', 1)) = upper(trim(p.supplier))
where p.employee_id is null
  and p.payable_category = 'FUNCIONARIO'
order by p.supplier;

-- 2) APLICAR o vínculo (só onde o nome bate com um único funcionário):
update public.payables p
set employee_id = m.employee_id
from (
  select p2.id as payable_id, min(e.id) as employee_id
  from public.payables p2
  join public.employees e
    on upper(split_part(trim(e.name), ' ', 1)) = upper(trim(p2.supplier))
  where p2.employee_id is null
    and p2.payable_category = 'FUNCIONARIO'
  group by p2.id
  having count(*) = 1
) m
where p.id = m.payable_id;
