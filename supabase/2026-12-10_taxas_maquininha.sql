-- Taxas da maquininha por modalidade (Configurações → Caixa → Taxas da
-- maquininha). Usadas pra calcular a taxa de cartão REAL de cada pedido,
-- pela forma de pagamento de cada recebimento.
-- Só ADICIONA uma coluna e preenche com 10,38% em tudo (ajuste depois na
-- tela com as taxas reais). Não altera pedidos nem lançamentos.
-- Pode rodar de novo sem problema.

alter table public.cashflow_settings
  add column if not exists card_fee_rates jsonb;

update public.cashflow_settings
set card_fee_rates = '{
  "debito": 10.38,
  "credito_vista": 10.38,
  "parcelado": {"2": 10.38, "3": 10.38, "4": 10.38, "5": 10.38, "6": 10.38, "7": 10.38,
                "8": 10.38, "9": 10.38, "10": 10.38, "11": 10.38, "12": 10.38}
}'::jsonb
where card_fee_rates is null;

-- Conferência
select card_fee_rates from public.cashflow_settings;
