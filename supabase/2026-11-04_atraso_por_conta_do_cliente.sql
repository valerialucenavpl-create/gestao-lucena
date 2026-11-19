-- Marca de "atraso por conta do cliente" (ex.: obra não está pronta) no
-- pedido — separa esses atrasos dos atrasos da empresa nos relatórios.
alter table public.quotes add column if not exists delay_by_client boolean default false;
alter table public.quotes add column if not exists delay_by_client_reason text;
