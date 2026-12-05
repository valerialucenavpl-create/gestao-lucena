-- Plano de contas: "Movimentação com a sócia" (não entra na DRE).
--  • ENTRADA: "aporte da proprietária" passa a se chamar
--    "empréstimo da sócia – entrada" (grupo "movimentação com a sócia").
--    Os lançamentos antigos do Caixa com o nome antigo são renomeados
--    junto, pra não ficarem órfãos.
--  • SAÍDA: nova "empréstimo da sócia – devolução".
-- Nada é apagado. Pode rodar mais de uma vez.

begin;

-- 1) Renomeia a categoria de entrada (só se a nova ainda não existir)
update public.cashflow_categories
set group_title = 'movimentação com a sócia',
    subcategory = 'empréstimo da sócia – entrada',
    grupo_dre   = 'NAO_ENTRA',
    grupo_dfc   = 'FINANCIAMENTO'
where type = 'Entrada'
  and subcategory = 'aporte da proprietária'
  and not exists (
    select 1 from public.cashflow_categories k
    where k.type = 'Entrada' and k.subcategory = 'empréstimo da sócia – entrada'
  );

-- Se por algum motivo não existia o "aporte", cria a nova direto
insert into public.cashflow_categories (type, category, group_title, subcategory, grupo_dre, grupo_dfc, sort_order) values
('Entrada','ENTRADAS FINANCEIRAS E NÃO OPERACIONAIS','movimentação com a sócia','empréstimo da sócia – entrada','NAO_ENTRA','FINANCIAMENTO',33)
on conflict (type, category, subcategory) do nothing;

-- 2) Lançamentos já feitos com o nome antigo → nome novo
update public.cashflow
set subcategory = 'empréstimo da sócia – entrada'
where type = 'Entrada'
  and lower(subcategory) = 'aporte da proprietária';

-- 3) Nova categoria de saída
insert into public.cashflow_categories (type, category, group_title, subcategory, grupo_dre, grupo_dfc, sort_order) values
('Saída','SAÍDAS FINANCEIRAS E NÃO OPERACIONAIS','movimentação com a sócia','empréstimo da sócia – devolução','NAO_ENTRA','FINANCIAMENTO',102)
on conflict (type, category, subcategory) do nothing;

commit;

-- Conferência
select type, category, group_title, subcategory, grupo_dre, grupo_dfc, active
from public.cashflow_categories
where group_title = 'movimentação com a sócia' or subcategory = 'aporte da proprietária';

select count(*) as lancamentos_ainda_com_nome_antigo
from public.cashflow
where lower(subcategory) = 'aporte da proprietária';
