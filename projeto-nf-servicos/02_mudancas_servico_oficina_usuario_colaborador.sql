-- Mudança 2 (Supabase): oficina ligada a um serviço, colaborador ligado a um usuário e aviso de processos novos no Diário.
-- É segura: só ACRESCENTA colunas vazias. Não apaga nem altera dados. Pode rodar mais de uma vez.
-- Rode ANTES de colar o index.ts novo na função nf.

alter table oficinas add column if not exists servico_id text;
alter table colaboradores add column if not exists usuario_id text;
alter table colaboradores add column if not exists aviso_visto_seq numeric;
alter table diario add column if not exists atribuido_em text;
alter table diario add column if not exists atribuido_seq numeric;
alter table diario add column if not exists atribuido_por text;

do $$ begin if not exists (select 1 from pg_constraint where conname='fk_oficinas_servico_id') then alter table oficinas add constraint fk_oficinas_servico_id foreign key (servico_id) references servicos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_oficinas_servico_id on oficinas(servico_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_colaboradores_usuario_id') then alter table colaboradores add constraint fk_colaboradores_usuario_id foreign key (usuario_id) references usuarios(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_colaboradores_usuario_id on colaboradores(usuario_id);
