-- Mudança 8 (Supabase): QUEM ESTÁ ONLINE (versão 2.2).
-- É segura: só cria uma tabela pequena (uma linha por pessoa). Não mexe em nenhum dado. Pode rodar mais de uma vez.
-- Rode ANTES de colar o index.ts novo na função nf.

create table if not exists presenca (usuario_id text primary key, em text not null);
alter table presenca enable row level security;

-- Confere: a tabela existe e está vazia (ela se enche sozinha quando as pessoas usam o sistema).
select count(*) as pessoas_na_tabela from presenca;
