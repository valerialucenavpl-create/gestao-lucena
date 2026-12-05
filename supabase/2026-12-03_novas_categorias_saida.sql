-- Novas categorias de SAÍDA no plano de contas do Caixa.
-- Só INSERE: não altera nem apaga categorias existentes nem lançamentos.
-- Idempotente (unique em type+category+subcategory) — pode rodar de novo.

insert into public.cashflow_categories (type, category, group_title, subcategory, grupo_dre, grupo_dfc, sort_order) values
('Saída','CUSTOS FIXOS','pessoal','confraternização e presentes para equipe','DESPESA_PESSOAL','OPERACIONAL',69),
('Saída','CUSTOS FIXOS','estrutura da loja','manutenção de computadores e ti','DESPESA_FIXA','OPERACIONAL',77),
('Saída','CUSTOS FIXOS','outras despesas fixas','brindes e presentes para clientes','DESPESA_FIXA','OPERACIONAL',94)
on conflict (type, category, subcategory) do nothing;

-- Conferência: deve listar as 3 novas
select type, category, group_title, subcategory, grupo_dre, grupo_dfc, active
from public.cashflow_categories
where subcategory in (
  'confraternização e presentes para equipe',
  'manutenção de computadores e ti',
  'brindes e presentes para clientes'
);
