-- Renomeia as categorias de "PORTÃO AUTOMÁTICO" para "PORTAS AUTOMÁTICAS
-- DE ENROLAR" em produtos, categorias de matéria-prima e matéria-prima.
--
--   FERRO PORTAO AUTOMATICO       → FERRO PORTAS AUTOMATICAS DE ENROLAR
--   ACESSORIOS PORTAO AUTOMATICO  → ACESSORIOS PORTAS AUTOMATICAS DE ENROLAR
--   MOTOR PORTAO AUTOMATICO       → MOTOR PORTAS AUTOMATICAS DE ENROLAR
--
-- O sistema (versão a partir de 19/11/2026) reconhece os nomes antigos E os
-- novos, então dá pra rodar antes ou depois de subir o build. NÃO precisa
-- tirar o sistema do ar.
--
-- Como rodar no Supabase (SQL Editor):
--   1) Rode só o PASSO 1 e confira a contagem (quantas linhas vão mudar).
--   2) Rode o PASSO 2 (faz a troca e mostra quantas linhas mudou).
--   3) Rode o PASSO 1 de novo: as linhas "antigo" devem ficar 0.
-- Para desfazer: supabase/2026-11-19_renomeia_categorias_portao_ROLLBACK.sql
--
-- As colunas de categoria têm nomes diferentes conforme a tabela (category,
-- "productCategory", product_category, usage_category, category_name, name)
-- — o script procura quais existem e só mexe nelas.


-- ═════════════════════════════ PASSO 1 — CONFERIR ═════════════════════════════
-- Mostra, por tabela e coluna, quantas linhas têm o nome antigo e o novo.
do $$
declare
  r record;
  n_old int;
  n_new int;
begin
  for r in
    select table_name, column_name
      from information_schema.columns
     where table_schema = 'public'
       and data_type in ('text', 'character varying')
       and (table_name, column_name) in (
         ('products', 'category'), ('products', 'productCategory'), ('products', 'productcategory'),
         ('products', 'product_category'), ('material_categories', 'name'),
         ('inventory', 'usage_category'), ('inventory', 'category'), ('inventory', 'category_name')
       )
  loop
    execute format(
      $q$select count(*) from public.%I
          where upper(translate(trim(%I), 'ãÃáÁ', 'aAaA')) in
                ('FERRO PORTAO AUTOMATICO','ACESSORIOS PORTAO AUTOMATICO','ACESSORIO PORTAO AUTOMATICO','MOTOR PORTAO AUTOMATICO')$q$,
      r.table_name, r.column_name) into n_old;
    execute format(
      $q$select count(*) from public.%I
          where upper(trim(%I)) like '%%PORTAS AUTOMATICAS DE ENROLAR'$q$,
      r.table_name, r.column_name) into n_new;
    raise notice '%.% → antigo: %  |  novo: %', r.table_name, r.column_name, n_old, n_new;
  end loop;
end $$;
-- (o resultado aparece na aba "Messages"/"Notices" do SQL Editor)


-- ═════════════════════════════ PASSO 2 — RENOMEAR ═════════════════════════════
begin;

do $$
declare
  r record;
  m record;
  n int;
begin
  for r in
    select table_name, column_name
      from information_schema.columns
     where table_schema = 'public'
       and data_type in ('text', 'character varying')
       and (table_name, column_name) in (
         ('products', 'category'), ('products', 'productCategory'), ('products', 'productcategory'),
         ('products', 'product_category'), ('material_categories', 'name'),
         ('inventory', 'usage_category'), ('inventory', 'category'), ('inventory', 'category_name')
       )
  loop
    for m in
      select * from (values
        ('FERRO PORTAO AUTOMATICO',       'FERRO PORTAS AUTOMATICAS DE ENROLAR'),
        ('ACESSORIOS PORTAO AUTOMATICO',  'ACESSORIOS PORTAS AUTOMATICAS DE ENROLAR'),
        ('ACESSORIO PORTAO AUTOMATICO',   'ACESSORIOS PORTAS AUTOMATICAS DE ENROLAR'),
        ('MOTOR PORTAO AUTOMATICO',       'MOTOR PORTAS AUTOMATICAS DE ENROLAR')
      ) as t(antigo, novo)
    loop
      execute format(
        $q$update public.%I set %I = %L
            where upper(translate(trim(%I), 'ãÃáÁ', 'aAaA')) = %L$q$,
        r.table_name, r.column_name, m.novo, r.column_name, m.antigo);
      get diagnostics n = row_count;
      if n > 0 then
        raise notice '%.%: % linha(s) "%" → "%"', r.table_name, r.column_name, n, m.antigo, m.novo;
      end if;
    end loop;
  end loop;
end $$;

commit;
