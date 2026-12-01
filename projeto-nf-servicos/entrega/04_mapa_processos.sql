-- Mudança 4 (Supabase): MAPA DE PROCESSOS (versão 1.8).
-- É segura: só CRIA tabelas novas e uma coluna nova (usuarios.alerta_dias). Não apaga nem altera dados existentes.
-- Pode rodar mais de uma vez. Rode ANTES de colar o index.ts novo na função nf.

create table if not exists etiquetas_sei (
  id text primary key,
  nome text,
  descricao text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_etiquetas_sei_nome on etiquetas_sei(lower(nome));

create table if not exists mapa_processos (
  id text primary key,
  numero_sei text,
  assunto text,
  origem text,
  etiqueta_id text,
  data_recebimento date,
  prazo date,
  sem_prazo text,
  responsavel_id text,
  situacao text,
  data_conclusao date,
  observacao text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_mapa_processos_numero_sei on mapa_processos(lower(numero_sei));
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_etiqueta_id') then alter table mapa_processos add constraint fk_mapa_processos_etiqueta_id foreign key (etiqueta_id) references etiquetas_sei(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_etiqueta_id on mapa_processos(etiqueta_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_responsavel_id') then alter table mapa_processos add constraint fk_mapa_processos_responsavel_id foreign key (responsavel_id) references usuarios(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_responsavel_id on mapa_processos(responsavel_id);
create index if not exists ix_mapa_processos_prazo on mapa_processos(prazo);

create table if not exists mapa_acompanhantes (
  id text primary key,
  processo_id text,
  usuario_id text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_acompanhantes_processo_id') then alter table mapa_acompanhantes add constraint fk_mapa_acompanhantes_processo_id foreign key (processo_id) references mapa_processos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_acompanhantes_processo_id on mapa_acompanhantes(processo_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_acompanhantes_usuario_id') then alter table mapa_acompanhantes add constraint fk_mapa_acompanhantes_usuario_id foreign key (usuario_id) references usuarios(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_acompanhantes_usuario_id on mapa_acompanhantes(usuario_id);

-- Controle dos alertas: o que cada usuário já viu (popup) e já recebeu (aviso no computador).
create table if not exists mapa_avisos (
  id text primary key,
  processo_id text,
  usuario_id text,
  faixa_vista numeric,
  prazo_visto date,
  visto_em text,
  faixa_push numeric,
  prazo_push date,
  push_em text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_mapa_avisos_processo_usuario on mapa_avisos(processo_id, usuario_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_avisos_processo_id') then alter table mapa_avisos add constraint fk_mapa_avisos_processo_id foreign key (processo_id) references mapa_processos(id) deferrable initially deferred; end if; end $$;
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_avisos_usuario_id') then alter table mapa_avisos add constraint fk_mapa_avisos_usuario_id foreign key (usuario_id) references usuarios(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_avisos_usuario_id on mapa_avisos(usuario_id);

-- Dias de alerta de cada usuário (vazio = usa o padrão do sistema).
alter table usuarios add column if not exists alerta_dias text;

-- Segurança: o sistema usa só a função nf, com acesso direto ao banco (como nas outras tabelas).
alter table etiquetas_sei enable row level security;
alter table mapa_processos enable row level security;
alter table mapa_acompanhantes enable row level security;
alter table mapa_avisos enable row level security;
do $$ declare t text; begin
  foreach t in array array['etiquetas_sei','mapa_processos','mapa_acompanhantes','mapa_avisos'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table ' || t || ' from anon'; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table ' || t || ' from authenticated'; end if;
  end loop;
end $$;

-- Registra as tabelas na lista de versões do sistema.
insert into versoes(tabela) values ('ETIQUETAS_SEI'), ('MAPA_PROCESSOS'), ('MAPA_ACOMPANHANTES'), ('MAPA_AVISOS') on conflict do nothing;

-- Avisa o sistema que as tabelas mudaram (para ele reler os dados).
update versoes set versao = versao + 1 where tabela in ('USUARIOS','ETIQUETAS_SEI','MAPA_PROCESSOS','MAPA_ACOMPANHANTES','MAPA_AVISOS');
