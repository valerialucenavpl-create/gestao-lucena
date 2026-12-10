-- Nova categoria de SAÍDA no plano de contas do Caixa:
--   CUSTOS FIXOS → estrutura da loja → material de limpeza, copa e cozinha
-- Só INSERE: não altera nem apaga categorias existentes nem lançamentos.
-- Idempotente (unique em type+category+subcategory) — pode rodar de novo.

insert into public.cashflow_categories (type, category, group_title, subcategory, grupo_dre, grupo_dfc, sort_order) values
('Saída','CUSTOS FIXOS','estrutura da loja','material de limpeza, copa e cozinha','DESPESA_FIXA','OPERACIONAL',78)
on conflict (type, category, subcategory) do nothing;

-- Conferência: deve listar a nova categoria
select type, category, group_title, subcategory, grupo_dre, grupo_dfc, active
from public.cashflow_categories
where subcategory = 'material de limpeza, copa e cozinha';
