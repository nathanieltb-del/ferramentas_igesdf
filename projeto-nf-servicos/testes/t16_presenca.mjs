// Quem está online (v2.2): qualquer perfil vê a lista; só os nomes; janela de 5 minutos; grava no máximo 1x por minuto; não pesa na conta de uso.
import { sistemaInstalado, atender, teste, fim, erro, assert } from './ambiente.mjs';

const S = await sistemaInstalado('nf_t16');
const { sql } = S;
const api = (acao, dados, token) => atender(sql, { acao, dados, token: token === undefined ? S.token : token });
const ok = async (acao, dados, token) => { const r = await api(acao, dados, token); assert.ok(r.ok, acao + ' ' + JSON.stringify(r).slice(0, 400)); return r.dados; };
const novoUsuario = async (nome, perfil) => {
  const email = nome.toLowerCase() + '@x.com';
  const c = await ok('usuarios.criar', { NOME: nome, EMAIL: email, PERFIL: perfil });
  let r = await atender(sql, { acao: 'entrar', dados: { email, senha: c.senhaTemporaria } });
  r = await atender(sql, { acao: 'trocarSenha', dados: { senhaAtual: c.senhaTemporaria, novaSenha: 'Senha2026Forte' }, token: r.dados.token });
  return { token: r.dados.token, id: c.ID || c.id };
};
const ana = await novoUsuario('Ana', 'OPERADOR');
const rui = await novoUsuario('Rui', 'CONSULTA');
const idDe = async nome => (await sql`select id from usuarios where nome = ${nome}`)[0].id;
const horaAtras = async seg => (await sql`select to_char(now() at time zone 'America/Sao_Paulo' - make_interval(secs => ${seg}), 'YYYY-MM-DD HH24:MI:SS') as h`)[0].h;
const em = async nome => (await sql`select p.em from presenca p join usuarios u on u.id = p.usuario_id where u.nome = ${nome}`)[0]?.em;

teste('exige estar logado; qualquer perfil pode ver (inclusive Consulta)', async () => {
  erro(await api('online.listar', {}, ''), '');
  const d = await ok('online.listar', {}, rui.token);
  assert.ok(d.total >= 1 && d.nomes.includes('Rui'));
});

teste('só nomes e contagem: sem e-mail, perfil ou tela', async () => {
  const d = await ok('online.listar', {}, ana.token);
  assert.deepStrictEqual(Object.keys(d).sort(), ['minutos', 'nomes', 'total']);
  assert.ok(d.nomes.every(n => typeof n === 'string' && !n.includes('@')));
  assert.strictEqual(d.total, d.nomes.length); assert.strictEqual(d.minutos, 5);
});

teste('quem chama aparece na hora; os outros aparecem depois que também chamaram; nomes em ordem', async () => {
  await sql`delete from presenca`;
  let d = await ok('online.listar', {}, ana.token);
  assert.deepStrictEqual(d.nomes, ['Ana']);
  d = await ok('online.listar', {}, rui.token);
  assert.deepStrictEqual(d.nomes, ['Ana', 'Rui']);
  d = await ok('online.listar', {});
  assert.strictEqual(d.total, 3); assert.ok(d.nomes.join() === [...d.nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')).join());
});

teste('janela de 5 minutos: 4 min atrás ainda está online, 6 min atrás não', async () => {
  const id = await idDe('Ana');
  await sql`update presenca set em = ${await horaAtras(240)} where usuario_id = ${id}`;
  assert.ok((await ok('online.listar', {}, rui.token)).nomes.includes('Ana'));
  await sql`update presenca set em = ${await horaAtras(360)} where usuario_id = ${id}`;
  assert.ok(!(await ok('online.listar', {}, rui.token)).nomes.includes('Ana'));
});

teste('grava no máximo 1 vez por minuto por pessoa', async () => {
  const id = await idDe('Rui');
  const antes = await em('Rui');
  await ok('online.listar', {}, rui.token); await ok('online.listar', {}, rui.token);
  assert.strictEqual(await em('Rui'), antes, 'dentro de 1 minuto a linha não é regravada');
  await sql`update presenca set em = ${await horaAtras(90)} where usuario_id = ${id}`;
  const velho = await em('Rui');
  await ok('online.listar', {}, rui.token);
  assert.ok((await em('Rui')) > velho, 'passou de 1 minuto: grava de novo');
  assert.strictEqual((await sql`select count(*)::int as n from presenca where usuario_id = ${id}`)[0].n, 1, 'uma linha por pessoa');
});

teste('pessoa inativa não aparece, mesmo com atividade recente', async () => {
  const id = await idDe('Ana');
  await sql`update presenca set em = ${await horaAtras(10)} where usuario_id = ${id}`;
  assert.ok((await ok('online.listar', {}, rui.token)).nomes.includes('Ana'));
  await sql`update usuarios set status = 'INATIVO' where id = ${id}`;
  assert.ok(!(await ok('online.listar', {}, rui.token)).nomes.includes('Ana'));
  await sql`update usuarios set status = 'ATIVO' where id = ${id}`;
});

teste('não pesa: fora da conta de uso e sem mexer na versão das tabelas', async () => {
  const v0 = JSON.stringify(await sql`select tabela, versao from versoes order by tabela`);
  const u0 = (await sql`select coalesce(sum(pedidos),0)::int as n from uso`)[0].n;
  for (let i = 0; i < 5; i++) await ok('online.listar', {}, rui.token);
  assert.strictEqual(JSON.stringify(await sql`select tabela, versao from versoes order by tabela`), v0, 'versões iguais');
  assert.strictEqual((await sql`select coalesce(sum(pedidos),0)::int as n from uso`)[0].n, u0, 'o uso não contou');
  assert.strictEqual((await sql`select count(*)::int as n from uso_acao where acao = 'online.listar'`)[0].n, 0);
});

teste('o backup não leva a presença (é dado de passagem)', async () => {
  const b = await ok('backup.exportar', {});
  assert.ok(!JSON.stringify(b).includes('"PRESENCA"'));
});

await fim();
await sql.end();
