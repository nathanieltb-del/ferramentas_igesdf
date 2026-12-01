-- Mudança 7 (Supabase): MAPA DE PROCESSOS, versão 2.0 (itens criados na hora e fases iniciais enxutas).
-- É segura: NÃO apaga nenhum processo e NÃO apaga colunas ou tabelas. Só arruma a lista de fases.
-- Pode rodar mais de uma vez. Rode DEPOIS da mudança 6 (06_mapa_fases_e_campos.sql) e ANTES de colar o index.ts novo na função nf.
--
-- O que este arquivo faz:
--  1) Deixa estas fases como ponto de partida: Em análise, Aguardando manifestação de outra unidade, Suspenso e Concluído.
--  2) Remove só as fases que a mudança 6 criou e que NENHUM processo usa. Fase que algum processo usa continua no lugar.
--     Fase criada por pessoas no sistema nunca é apagada.
--  3) Os campos retirados da tela (Quem pediu, Documento pendente, Detalhe do documento pendente, Próxima ação,
--     Data da próxima ação e Valor) ficam guardados no banco, sem uso. Nada se perde.

-- 1) Nome e posição das quatro fases iniciais (só mexe se o nome ainda não existe).
update fases_processo set nome = 'Aguardando manifestação de outra unidade', ordem = 2,
       atualizado_em = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), atualizado_por = 'migracao 07'
 where id = 'FAP-00009' and criado_por = 'migracao 06' and nome = 'Aguardando manifestação de outra área'
   and not exists (select 1 from fases_processo where lower(nome) = lower('Aguardando manifestação de outra unidade'));

update fases_processo set ordem = 1 where nome = 'Em análise' and criado_por = 'migracao 06';
update fases_processo set ordem = 3 where nome = 'Suspenso' and criado_por = 'migracao 06';
update fases_processo set ordem = 4 where nome = 'Concluído' and criado_por = 'migracao 06';

-- 2) Remove as fases da mudança 6 que sobraram sem uso.
delete from fases_processo f
 where f.criado_por = 'migracao 06'
   and f.nome not in ('Em análise', 'Aguardando manifestação de outra unidade', 'Suspenso', 'Concluído')
   and not exists (select 1 from mapa_processos p where p.fase_id = f.id);

-- Fases da mudança 6 que continuam porque algum processo usa: vão para o fim da lista.
update fases_processo set ordem = 10 + ordem
 where criado_por = 'migracao 06' and ordem >= 5 and ordem < 10
   and nome not in ('Em análise', 'Aguardando manifestação de outra unidade', 'Suspenso', 'Concluído');

-- Garante as quatro fases se alguma não existir (instalação nova já vem com elas).
insert into fases_processo (id, nome, grupo, ordem, status, criado_em, criado_por, atualizado_em, atualizado_por)
select 'FAP-9' || lpad(v.ordem::text, 4, '0'), v.nome, v.grupo, v.ordem, 'ATIVO',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 07',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 07'
from (values
  ('Em análise', 'EM_CURSO', 1),
  ('Aguardando manifestação de outra unidade', 'EM_CURSO', 2),
  ('Suspenso', 'SUSPENSO', 3),
  ('Concluído', 'ENCERRADO', 4)
) as v(nome, grupo, ordem)
where not exists (select 1 from fases_processo f where lower(f.nome) = lower(v.nome));

-- Avisa o sistema que a lista de fases mudou (para ele reler os dados).
update versoes set versao = versao + 1 where tabela = 'FASES_PROCESSO';

-- Confere: a lista de fases depois da mudança, e quantos processos usam cada uma.
select f.id, f.nome, f.grupo, f.ordem, (select count(*) from mapa_processos p where p.fase_id = f.id) as processos
  from fases_processo f order by f.ordem, f.nome;
