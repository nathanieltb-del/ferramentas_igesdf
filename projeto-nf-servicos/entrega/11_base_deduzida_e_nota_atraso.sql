-- Mudança 11 (Supabase): BASE "VALOR BRUTO MENOS OUTRO IMPOSTO", PIS/COFINS/CSLL e NOTA EM ATRASO (versão 2.5).
-- É segura: não apaga nem altera nenhum dado. Só acrescenta 3 colunas vazias e 3 impostos novos. Pode rodar mais de uma vez.
-- Rode ANTES de colar o index.ts novo na função nf.

-- 1) Tributação do fornecedor: qual imposto sai da base (só para a base "valor bruto menos outro imposto").
alter table fornecedor_impostos add column if not exists imposto_deduzido_id text;

-- 2) Nota fiscal: marca "chegou em atraso" e a data em que chegou.
alter table notas_fiscais add column if not exists chegou_em_atraso text;
alter table notas_fiscais add column if not exists data_chegada date;

-- 3) Impostos novos: PIS, COFINS e CSLL (sem alíquota: a alíquota fica na tributação de cada fornecedor).
--    Só entram os que ainda não existem. O código (IMP-00005...) continua a numeração atual.
with novos(ordem, nome, sigla) as (values
    (1, 'Contribuição para o PIS/Pasep (PIS)', 'PIS'),
    (2, 'Contribuição para o Financiamento da Seguridade Social (COFINS)', 'COFINS'),
    (3, 'Contribuição Social sobre o Lucro Líquido (CSLL)', 'CSLL')),
  faltam as (select n.*, row_number() over (order by n.ordem) as k from novos n where not exists (select 1 from impostos i where upper(i.sigla) = n.sigla)),
  maior as (select coalesce(max(substring(id from 5)::int), 0) as m from impostos where id ~ '^IMP-[0-9]+$')
insert into impostos (id, nome, sigla, tipo_calculo, base_padrao, retido, status, criado_em, criado_por, atualizado_em, atualizado_por)
select 'IMP-' || lpad((maior.m + faltam.k)::text, 5, '0'), faltam.nome, faltam.sigla, 'PERCENTUAL', 'BRUTO', 'SIM', 'ATIVO',
  to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'versao_2_5',
  to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'versao_2_5'
from faltam, maior;

-- Confere: a 1ª consulta deve mostrar 3 colunas; a 2ª, os impostos (agora com PIS, COFINS e CSLL).
select table_name, column_name from information_schema.columns
where (table_name = 'fornecedor_impostos' and column_name = 'imposto_deduzido_id')
   or (table_name = 'notas_fiscais' and column_name in ('chegou_em_atraso', 'data_chegada'))
order by 1, 2;
select id, sigla, nome from impostos order by id;
