-- Porta de Enrolar Automática
--
-- 1) porta_enrolar_config: uma linha única com TODOS os parâmetros da porta
--    (rolo, passo da lâmina, fator de carga, folgas, limites, tabela de
--    motores, desconto/IPI do fornecedor, vínculo item → matéria-prima).
--    Editada em Produtos → Porta de Enrolar. Guardada em jsonb pra dar
--    pra criar parâmetro novo sem migração.
--
-- 2) supplier_freight: Frete → Frete de Fornecedor. Custo médio por kg do
--    frete FOB (pago por nós) pra trazer o produto do fornecedor. Entra como
--    CUSTO no item (não é o frete até o cliente, que continua igual).
--
-- Regra de acesso igual a freight_config: todos os papéis LEEM (a vendedora
-- precisa pra montar o orçamento), só Admin/Financeiro gravam, só Admin apaga.

create table if not exists public.porta_enrolar_config (
  id bigint generated always as identity primary key,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.supplier_freight (
  id bigint generated always as identity primary key,
  supplier text not null,
  city text,
  carrier text,
  value_per_kg numeric not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.porta_enrolar_config enable row level security;
alter table public.supplier_freight enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['porta_enrolar_config','supplier_freight'] loop
    execute format('drop policy if exists "%1$s_ler" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_criar" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_editar" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_apagar" on public.%1$I', t);

    execute format($p$create policy "%1$s_ler" on public.%1$I for select to authenticated
      using ( public.auth_role() in ('Admin','Finance','Sales') )$p$, t);
    execute format($p$create policy "%1$s_criar" on public.%1$I for insert to authenticated
      with check ( public.auth_role() in ('Admin','Finance') )$p$, t);
    execute format($p$create policy "%1$s_editar" on public.%1$I for update to authenticated
      using ( public.auth_role() in ('Admin','Finance') )
      with check ( public.auth_role() in ('Admin','Finance') )$p$, t);
    execute format($p$create policy "%1$s_apagar" on public.%1$I for delete to authenticated
      using ( public.auth_role() = 'Admin' )$p$, t);
  end loop;
end $$;
