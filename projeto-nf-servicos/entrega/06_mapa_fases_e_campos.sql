-- Mudança 6 (Supabase): MAPA DE PROCESSOS, versão 1.9 (fases, cadastros novos e campos novos).
-- É segura: só CRIA tabelas e colunas novas e copia a "situação" antiga para a "fase" nova. Não apaga nada.
-- A coluna antiga "situacao" fica no banco (sem uso), por segurança.
-- Pode rodar mais de uma vez. Rode DEPOIS da mudança 4 (04_mapa_processos.sql) e ANTES de colar o index.ts novo na função nf.

create table if not exists tipos_processo (
  id text primary key, nome text, status text, criado_em text, criado_por text, atualizado_em text, atualizado_por text
);
create unique index if not exists un_tipos_processo_nome on tipos_processo(lower(nome));

create table if not exists unidades_sei (
  id text primary key, nome text, descricao text, status text, criado_em text, criado_por text, atualizado_em text, atualizado_por text
);
create unique index if not exists un_unidades_sei_nome on unidades_sei(lower(nome));

create table if not exists fases_processo (
  id text primary key, nome text, grupo text, ordem numeric, status text, criado_em text, criado_por text, atualizado_em text, atualizado_por text
);
create unique index if not exists un_fases_processo_nome on fases_processo(lower(nome));

create table if not exists tipos_doc_pendente (
  id text primary key, nome text, status text, criado_em text, criado_por text, atualizado_em text, atualizado_por text
);
create unique index if not exists un_tipos_doc_pendente_nome on tipos_doc_pendente(lower(nome));

alter table mapa_processos add column if not exists tipo_id text;
alter table mapa_processos add column if not exists unidade_id text;
alter table mapa_processos add column if not exists fase_id text;
alter table mapa_processos add column if not exists prioridade text;
alter table mapa_processos add column if not exists doc_pendente_id text;
alter table mapa_processos add column if not exists doc_pendente_texto text;
alter table mapa_processos add column if not exists proxima_acao text;
alter table mapa_processos add column if not exists data_proxima_acao date;
alter table mapa_processos add column if not exists palavra_chave text;
alter table mapa_processos add column if not exists valor numeric;

do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_tipo_id') then alter table mapa_processos add constraint fk_mapa_processos_tipo_id foreign key (tipo_id) references tipos_processo(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_tipo_id on mapa_processos(tipo_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_unidade_id') then alter table mapa_processos add constraint fk_mapa_processos_unidade_id foreign key (unidade_id) references unidades_sei(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_unidade_id on mapa_processos(unidade_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_fase_id') then alter table mapa_processos add constraint fk_mapa_processos_fase_id foreign key (fase_id) references fases_processo(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_fase_id on mapa_processos(fase_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_doc_pendente_id') then alter table mapa_processos add constraint fk_mapa_processos_doc_pendente_id foreign key (doc_pendente_id) references tipos_doc_pendente(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_doc_pendente_id on mapa_processos(doc_pendente_id);

-- Fases iniciais (as da planilha de controle do setor). Dá para editar, inativar ou criar outras no sistema.
insert into fases_processo (id, nome, grupo, ordem, status, criado_em, criado_por, atualizado_em, atualizado_por)
select v.id, v.nome, v.grupo, v.ordem, 'ATIVO', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06'
from (values
  ('FAP-00001', 'Em análise', 'EM_CURSO', 1),
  ('FAP-00002', 'Em instrução', 'EM_CURSO', 2),
  ('FAP-00003', 'Aguardando manifestação do Nucon', 'EM_CURSO', 3),
  ('FAP-00004', 'Em análise jurídica', 'EM_CURSO', 4),
  ('FAP-00005', 'Aguardando assinatura', 'EM_CURSO', 5),
  ('FAP-00006', 'Encaminhado p/ aprovação', 'EM_CURSO', 6),
  ('FAP-00007', 'Aprovado', 'EM_CURSO', 7),
  ('FAP-00008', 'Em execução', 'EM_CURSO', 8),
  ('FAP-00009', 'Aguardando manifestação de outra área', 'EM_CURSO', 9),
  ('FAP-00010', 'Comunicação Interna do Núcleo', 'EM_CURSO', 10),
  ('FAP-00011', 'Suspenso', 'SUSPENSO', 11),
  ('FAP-00012', 'Concluído', 'ENCERRADO', 12),
  ('FAP-00013', 'Arquivado', 'ENCERRADO', 13)
) as v(id, nome, grupo, ordem)
on conflict do nothing;

-- Tipos de documento pendente da planilha.
insert into tipos_doc_pendente (id, nome, status, criado_em, criado_por, atualizado_em, atualizado_por)
select 'TDP-' || lpad(v.n::text, 5, '0'), v.nome, 'ATIVO', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06'
from (values (1, 'Nota Fiscal'), (2, 'Empenho'), (3, 'Contrato'), (4, 'ARP'), (5, 'Parecer jurídico'), (6, 'Termo de referência'),
  (7, 'Atestado de capacidade'), (8, 'Publicação DOU'), (9, 'Assinatura pendente'), (10, 'Outros')) as v(n, nome)
on conflict do nothing;

-- Tipos de processo da planilha.
insert into tipos_processo (id, nome, status, criado_em, criado_por, atualizado_em, atualizado_por)
select 'TPP-' || lpad(v.n::text, 5, '0'), v.nome, 'ATIVO', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06'
from (values (1, 'Gerencial'), (2, 'Comunicação'), (3, 'Modelo de Documentação')) as v(n, nome)
on conflict do nothing;

-- Fases extras só se algum processo já cadastrado usa as situações antigas "Aberto" e "Em andamento".
insert into fases_processo (id, nome, grupo, ordem, status, criado_em, criado_por, atualizado_em, atualizado_por)
select 'FAP-00014', 'Aberto', 'EM_CURSO', 14, 'ATIVO', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06'
where exists (select 1 from mapa_processos where situacao = 'ABERTO' and fase_id is null) on conflict do nothing;
insert into fases_processo (id, nome, grupo, ordem, status, criado_em, criado_por, atualizado_em, atualizado_por)
select 'FAP-00015', 'Em andamento', 'EM_CURSO', 15, 'ATIVO', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06'
where exists (select 1 from mapa_processos where situacao = 'EM_ANDAMENTO' and fase_id is null) on conflict do nothing;

-- Copia a situação antiga para a fase nova (só para quem ainda não tem fase).
update mapa_processos set fase_id = case situacao
    when 'ABERTO' then (select id from fases_processo where nome = 'Aberto')
    when 'EM_ANDAMENTO' then (select id from fases_processo where nome = 'Em andamento')
    when 'AGUARDANDO' then (select id from fases_processo where nome = 'Aguardando manifestação de outra área')
    when 'CONCLUIDO' then (select id from fases_processo where nome = 'Concluído')
    when 'ARQUIVADO' then (select id from fases_processo where nome = 'Arquivado')
  end
where fase_id is null and situacao is not null;

-- Segurança: o sistema usa só a função nf, com acesso direto ao banco (como nas outras tabelas).
alter table tipos_processo enable row level security;
alter table unidades_sei enable row level security;
alter table fases_processo enable row level security;
alter table tipos_doc_pendente enable row level security;
do $$ declare t text; begin
  foreach t in array array['tipos_processo','unidades_sei','fases_processo','tipos_doc_pendente'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table ' || t || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table ' || t || ' from authenticated'; end if;
  end loop;
end $$;

-- Registra as tabelas novas na lista de versões do sistema.
insert into versoes(tabela) values ('TIPOS_PROCESSO'), ('UNIDADES_SEI'), ('FASES_PROCESSO'), ('TIPOS_DOC_PENDENTE') on conflict do nothing;

-- Avisa o sistema que as tabelas mudaram (para ele reler os dados).
update versoes set versao = versao + 1 where tabela in ('MAPA_PROCESSOS','TIPOS_PROCESSO','UNIDADES_SEI','FASES_PROCESSO','TIPOS_DOC_PENDENTE');

-- Confere: quantos processos ficaram sem fase (o esperado é 0).
select count(*) as processos_sem_fase from mapa_processos where fase_id is null;
