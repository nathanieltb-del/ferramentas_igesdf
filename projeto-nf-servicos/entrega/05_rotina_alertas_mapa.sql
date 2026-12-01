-- Rotina diária dos alertas do Mapa de processos (aviso no computador). OPCIONAL.
-- Sem esta rotina, o popup ao entrar no sistema e o aviso de "você foi indicado como responsável" continuam funcionando.
-- Com ela, o sistema avisa no computador, todo dia útil às 08h (horário de Brasília), os prazos que estão chegando ou vencidos.
-- Rode DEPOIS de colar a função nova (index.ts da versão 1.8). Pode rodar de novo: troca a chave e recria a rotina.
-- Como funciona: o banco chama a função "nf" com uma chave secreta. Só quem tem a chave consegue chamar a rotina.
-- A chave é criada aqui dentro e não aparece em nenhuma tela do sistema. O sistema guarda só o "resumo" dela (hash).
-- A chave em si fica apenas dentro da rotina do banco (tabela cron.job), que só quem administra o Supabase enxerga.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_net;
create extension if not exists pg_cron;

do $$
declare
  v_chave text := 'nfr_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_endereco text := 'https://gstkfryfsfyglunvamkc.supabase.co/functions/v1/nf';
begin
  insert into config (chave, valor) values ('chave_rotina_hash', encode(extensions.digest(v_chave, 'sha256'), 'hex'))
    on conflict (chave) do update set valor = excluded.valor;
  -- tira a rotina antiga (se houver) e cria de novo: dias úteis, 11:00 UTC = 08:00 em Brasília
  perform cron.unschedule(jobid) from cron.job where jobname = 'nf-alertas-mapa';
  perform cron.schedule('nf-alertas-mapa', '0 11 * * 1-5',
    format('select net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb)',
      v_endereco, '{"Content-Type":"application/json"}',
      jsonb_build_object('acao', 'mapa.rotina', 'dados', jsonb_build_object('chave', v_chave))::text));
end $$;

-- Confere se a rotina foi criada:
select jobname, schedule, active from cron.job where jobname = 'nf-alertas-mapa';

-- Para testar agora (opcional): rode o comando abaixo e, em seguida, olhe a resposta em
--   select status_code, content from net._http_response order by id desc limit 1;
-- Resposta esperada: {"ok":true,"dados":{"alertas":N,"usuarios":N}}
--   select cron.schedule('nf-alertas-mapa-teste', '* * * * *', command) from cron.job where jobname = 'nf-alertas-mapa';
-- (depois de ver a resposta, apague o teste:  select cron.unschedule('nf-alertas-mapa-teste');)

-- Para desligar a rotina:
--   select cron.unschedule('nf-alertas-mapa');
