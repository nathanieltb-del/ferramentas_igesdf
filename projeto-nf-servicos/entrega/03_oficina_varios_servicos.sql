-- Mudança 3 (Supabase): uma oficina pode atender VÁRIOS serviços.
-- É segura: cria uma tabela nova e COPIA para ela o serviço que cada oficina já tem. Não apaga nem altera dados existentes.
-- Pode rodar mais de uma vez. Rode ANTES de colar o index.ts novo na função nf.
-- (Rode também a mudança 2, se ainda não rodou: ela cria a coluna oficinas.servico_id.)

create table if not exists oficina_servicos (
  id text primary key,
  oficina_id text,
  servico_id text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_oficina_servicos_oficina_id') then alter table oficina_servicos add constraint fk_oficina_servicos_oficina_id foreign key (oficina_id) references oficinas(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_oficina_servicos_oficina_id on oficina_servicos(oficina_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_oficina_servicos_servico_id') then alter table oficina_servicos add constraint fk_oficina_servicos_servico_id foreign key (servico_id) references servicos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_oficina_servicos_servico_id on oficina_servicos(servico_id);

-- Segurança: o sistema usa só a função nf, com acesso direto ao banco (como nas outras tabelas).
alter table oficina_servicos enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table oficina_servicos from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table oficina_servicos from authenticated'; end if;
end $$;

-- Registra a tabela na lista de versões do sistema.
insert into versoes(tabela) values ('OFICINA_SERVICOS') on conflict do nothing;

-- Copia o serviço atual de cada oficina (só para quem ainda não tem vínculo).
insert into oficina_servicos (id, oficina_id, servico_id, status, criado_em, criado_por, atualizado_em, atualizado_por)
select 'OSV-' || lpad(row_number() over (order by o.id)::text, 5, '0'), o.id, o.servico_id, 'ATIVO',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 03',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 03'
from oficinas o
where o.servico_id is not null
  and not exists (select 1 from oficina_servicos x where x.oficina_id = o.id);

-- Avisa o sistema que a tabela mudou (para ele reler os dados).
update versoes set versao = versao + 1 where tabela = 'OFICINA_SERVICOS';
