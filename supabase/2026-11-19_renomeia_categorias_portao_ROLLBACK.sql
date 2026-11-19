-- DESFAZ supabase/2026-11-19_renomeia_categorias_portao.sql
-- Volta os nomes novos para os antigos ("... PORTAO AUTOMATICO").
-- Obs.: quem era "ACESSORIO PORTAO AUTOMATICO" (singular) volta como
-- "ACESSORIOS PORTAO AUTOMATICO" (plural), que é o nome da lista do sistema.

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
        ('FERRO PORTAS AUTOMATICAS DE ENROLAR',      'FERRO PORTAO AUTOMATICO'),
        ('ACESSORIOS PORTAS AUTOMATICAS DE ENROLAR', 'ACESSORIOS PORTAO AUTOMATICO'),
        ('MOTOR PORTAS AUTOMATICAS DE ENROLAR',      'MOTOR PORTAO AUTOMATICO')
      ) as t(novo, antigo)
    loop
      execute format(
        $q$update public.%I set %I = %L where upper(trim(%I)) = %L$q$,
        r.table_name, r.column_name, m.antigo, r.column_name, m.novo);
      get diagnostics n = row_count;
      if n > 0 then
        raise notice '%.%: % linha(s) voltaram para "%"', r.table_name, r.column_name, n, m.antigo;
      end if;
    end loop;
  end loop;
end $$;

commit;
