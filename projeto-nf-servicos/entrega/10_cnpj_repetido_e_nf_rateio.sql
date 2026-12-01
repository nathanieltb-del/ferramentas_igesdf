-- Mudança 10 (Supabase): CNPJ REPETIDO COM ALERTA e NÚMERO DA NF NO RATEIO (versão 2.4).
-- É segura: não apaga nem altera nenhum dado. Pode rodar mais de uma vez.
-- Rode ANTES de colar o index.ts novo na função nf.

-- 1) Fornecedor: tira a trava que impedia dois cadastros com o mesmo CNPJ. Fica um índice comum (só para a busca ser rápida).
drop index if exists un_fornecedores_cnpj;
create index if not exists ix_fornecedores_cnpj on fornecedores(lower(cnpj));

-- 2) Diário: coluna nova com o número da NF de cada linha do rateio.
alter table diario add column if not exists numero_nf text;

-- Confere: a primeira consulta deve mostrar "ix_fornecedores_cnpj" (e não mais "un_fornecedores_cnpj"); a segunda, a coluna "numero_nf".
select indexname from pg_indexes where tablename = 'fornecedores' and indexname like '%cnpj%';
select column_name from information_schema.columns where table_name = 'diario' and column_name = 'numero_nf';
