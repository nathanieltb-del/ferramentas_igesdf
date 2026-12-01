-- Mudança 9 (Supabase): RATEIO NO DIÁRIO (versão 2.3).
-- É segura: só acrescenta 3 colunas vazias na tabela "diario". Não apaga nem altera nenhum dado. Pode rodar mais de uma vez.
-- Rode ANTES de colar o index.ts novo na função nf.

alter table diario add column if not exists rateio_id text;
alter table diario add column if not exists rateio_parte numeric;
alter table diario add column if not exists rateio_total numeric;

-- Confere: devem aparecer as 3 colunas novas.
select column_name from information_schema.columns
where table_name = 'diario' and column_name in ('rateio_id', 'rateio_parte', 'rateio_total')
order by column_name;
