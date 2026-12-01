// Painel do administrador (v2.1): só o administrador vê; espaço do banco, registros, backup, rotina de avisos e uso por dia.
import { sistemaInstalado, atender, teste, fim, erro, assert } from './ambiente.mjs';
import { createHash } from 'node:crypto';

const S = await sistemaInstalado('nf_t15');
const { sql } = S;
const api = (acao, dados, token) => atender(sql, { acao, dados, token: token === undefined ? S.token : token });
const ok = async (acao, dados, token) => { const r = await api(acao, dados, token); assert.ok(r.ok, acao + ' ' + JSON.stringify(r).slice(0, 400)); return r.dados; };
const novoUsuario = async (nome, perfil) => {
  const email = nome.toLowerCase() + '@x.com';
  const c = await ok('usuarios.criar', { NOME: nome, EMAIL: email, PERFIL: perfil });
  let r = await atender(sql, { acao: 'entrar', dados: { email, senha: c.senhaTemporaria } });
  r = await atender(sql, { acao: 'trocarSenha', dados: { senhaAtual: c.senhaTemporaria, novaSenha: 'Senha2026Forte' }, token: r.dados.token });
  return r.dados.token;
};
const gil = await novoUsuario('Gil', 'GESTOR');
const ana = await novoUsuario('Ana', 'OPERADOR');
const cris = await novoUsuario('Cris', 'CONSULTA');

teste('só o administrador abre o painel', async () => {
  for (const t of [gil, ana, cris]) erro(await api('painel.resumo', {}, t), 'permissão');
  erro(await api('painel.resumo', {}, ''), '');
  await ok('painel.resumo', {});
});

teste('espaço: bytes, limite padrão de 500 MB, percentual, tabelas com tamanho e quantidade de registros', async () => {
  const p = await ok('painel.resumo', {});
  assert.ok(p.banco.bytes > 1000000, 'o banco tem alguns MB: ' + p.banco.bytes);
  assert.strictEqual(p.banco.limiteMb, 500);
  assert.ok(p.banco.percentual > 0 && p.banco.percentual < 100, String(p.banco.percentual));
  assert.ok(p.banco.bytesDados > 0 && p.banco.bytesDados < p.banco.bytes);
  assert.strictEqual(p.banco.bytesDados + p.banco.bytesSistema, p.banco.bytes);
  const nomes = p.banco.tabelas.map(t => t.nome);
  for (const n of ['NOTAS_FISCAIS', 'MAPA_PROCESSOS', 'HISTORICO', 'LOGS', 'USUARIOS']) assert.ok(nomes.includes(n), n);
  const us = p.banco.tabelas.find(t => t.nome === 'USUARIOS');
  assert.strictEqual(us.linhas, 4, 'admin + 3 usuários');
  assert.strictEqual(us.linhas, Number((await sql`select count(*)::int as n from usuarios`)[0].n));
  const somaBanco = (await sql`select (select count(*) from usuarios) + (select count(*) from historico) + (select count(*) from logs) + (select count(*) from notas_fiscais) + (select count(*) from mapa_processos) + (select count(*) from impostos) + (select count(*) from fornecedores) as n`)[0].n;
  assert.ok(p.totalRegistros >= Number(somaBanco), 'o total soma todas as tabelas, no mínimo as contadas aqui');
  assert.ok(p.totalRegistros >= 4);
  for (let i = 1; i < p.banco.tabelas.length; i++) assert.ok(p.banco.tabelas[i - 1].bytes >= p.banco.tabelas[i].bytes, 'tabelas da maior para a menor');
});

teste('limite: a configuração "limite_banco_mb" troca o teto (plano pago)', async () => {
  await sql`insert into config (chave, valor) values ('limite_banco_mb', '8192') on conflict (chave) do update set valor = excluded.valor`;
  const p = await ok('painel.resumo', {});
  assert.strictEqual(p.banco.limiteMb, 8192);
  assert.ok(p.banco.percentual < 1);
  await sql`delete from config where chave = 'limite_banco_mb'`;
  assert.strictEqual((await ok('painel.resumo', {})).banco.limiteMb, 500);
});

teste('backup: sem backup está atrasado; depois de baixar um, fica em dia; backup antigo volta a atrasar', async () => {
  let p = await ok('painel.resumo', {});
  assert.strictEqual(p.backup.ultimoManual, ''); assert.strictEqual(p.backup.ultimoAutomatico, ''); assert.strictEqual(p.backup.atrasado, true); assert.strictEqual(p.backup.dias, null);
  await ok('backup.exportar', {});
  p = await ok('painel.resumo', {});
  assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(p.backup.ultimoManual));
  assert.strictEqual(p.backup.atrasado, false); assert.strictEqual(p.backup.dias, 0); assert.strictEqual(p.backup.limiteDias, 7);
  await sql`update logs set data_hora = to_char(now() - interval '9 days', 'YYYY-MM-DD HH24:MI:SS') where evento = 'BACKUP'`;
  p = await ok('painel.resumo', {});
  assert.strictEqual(p.backup.dias, 9); assert.strictEqual(p.backup.atrasado, true);
  // o backup automático mais novo é o que vale
  await sql`insert into logs (id, data_hora, nivel, usuario, evento, detalhe) values ('LOG-99999', to_char(now(), 'YYYY-MM-DD HH24:MI:SS'), 'INFO', 'rotina-backup', 'BACKUP_AUTOMATICO', 'teste')`;
  p = await ok('painel.resumo', {});
  assert.strictEqual(p.backup.atrasado, false); assert.strictEqual(p.backup.dias, 0);
});

teste('rotina de avisos: sem execução fica atrasada; depois de rodar mostra quando e o resumo; o painel não gasta o uso', async () => {
  let p = await ok('painel.resumo', {});
  assert.strictEqual(p.rotina.ultima, ''); assert.strictEqual(p.rotina.atrasada, true); assert.strictEqual(p.rotina.temChave, false);
  const chave = 'nfr_teste_painel';
  await sql`insert into config (chave, valor) values ('chave_rotina_hash', ${createHash('sha256').update(chave).digest('hex')}) on conflict (chave) do update set valor = excluded.valor`;
  await ok('mapa.rotina', { chave }, '');
  p = await ok('painel.resumo', {});
  assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(p.rotina.ultima)); assert.strictEqual(p.rotina.atrasada, false); assert.strictEqual(p.rotina.temChave, true);
  assert.ok(/Rotina de alertas: 0 alerta\(s\) para 0 usuário\(s\)/.test(p.rotina.resumo), p.rotina.resumo);
  assert.strictEqual(p.rotina.agendamento, null, 'banco de teste não tem agendador (pg_cron): vem vazio, sem erro');
  assert.strictEqual(p.rotina.execucao, null);
  await sql`update logs set data_hora = to_char(now() - interval '6 days', 'YYYY-MM-DD HH24:MI:SS') where evento = 'MAPA_ROTINA'`;
  p = await ok('painel.resumo', {});
  assert.strictEqual(p.rotina.dias, 6); assert.strictEqual(p.rotina.atrasada, true);
  const gasto = await sql`select count(*)::int as n from uso_acao where acao = 'painel.resumo'`;
  assert.strictEqual(gasto[0].n, 0, 'abrir o painel não entra na conta de uso');
});

teste('uso por dia: traz os dias já registrados', async () => {
  await ok('usuarios.listar', {});
  const p = await ok('painel.resumo', {});
  assert.ok(p.uso.length >= 1);
  const d = p.uso[0];
  assert.ok(d.pedidos > 0 && typeof d.segundos === 'number' && Array.isArray(d.acoes) && d.erros >= 0);
});

await fim();
await sql.end();
