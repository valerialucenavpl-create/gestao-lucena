-- "Produto único": produto criado direto no orçamento (conserto, peça sob
-- medida). Fica registrado em products, mas fora da grade fixa — aparece só
-- na aba "Produtos únicos" do painel Produtos.
alter table public.products add column if not exists is_unique boolean default false;
