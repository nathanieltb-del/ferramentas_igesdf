import { sistemaInstalado, atender, teste, fim, erro, assert, limparMemoria } from './ambiente.mjs';
import { createHash } from 'node:crypto';

const S = await sistemaInstalado('nf_t2');
const { sql } = S;
const token = S.token;
const api = (acao, dados, extra) => atender(sql, Object.assign({ acao, dados, token }, extra || {}));
const ok = async (acao, dados, extra) => { const r = await api(acao, dados, extra); assert.ok(r.ok, acao + ' ' + JSON.stringify(r)); return r; };

// base de cadastros
const srv = (await ok('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '100', DESCRICAO: 'SERVIÇO' } })).dados.registro;
const forn = (await ok('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE' } })).dados.registro;
const ofi = (await ok('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '1', NOME: 'OFICINA DAS NOTAS', SERVICO_ID: srv.ID } })).dados.registro;
const ctr = (await ok('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '1', DESCRICAO: 'CENTRO' } })).dados.registro;
const imps = (await ok('cadastros.listar', { cadastro: 'impostos' })).dados.registros;
await ok('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: forn.ID, dados: { IMPOSTO_ID: imps.find(i => i.SIGLA === 'ISS').ID, ALIQUOTA: '0,05', TIPO_BASE: 'BRUTO' } });
const nota = n => ({ dados: { NUMERO_NF: String(n), FORNECEDOR_ID: forn.ID, SERVICO_ID: srv.ID, OFICINA_ID: ofi.ID, CENTRO_CUSTO_ID: ctr.ID, COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-03', VALOR_BRUTO: '1000', PROCESSO_SEI: '04016-' + String(10000000 + n).padStart(8, '0') + '/2026-11' } });

teste('40 notas ao mesmo tempo: todas gravam, IDs únicos e sem buraco', async () => {
  const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => api('notas.criar', nota(i + 1).dados ? nota(i + 1) : null)));
  rs.forEach(r => assert.ok(r.ok, JSON.stringify(r)));
  const ids = (await sql`select id from notas_fiscais order by id`).map(r => r.id);
  assert.strictEqual(ids.length, 40); assert.strictEqual(new Set(ids).size, 40);
  assert.deepStrictEqual(ids, Array.from({ length: 40 }, (_, i) => 'NF-' + String(i + 1).padStart(5, '0')));
  assert.strictEqual((await sql`select count(*)::int n from nota_impostos`)[0].n, 40);
  const l = await ok('notas.listar', {}); assert.strictEqual(l.dados.registros.length, 40);
});
teste('o mesmo nome de colaborador 15 vezes ao mesmo tempo: só um entra (a trava de nome continua)', async () => {
  const rs = await Promise.all(Array.from({ length: 15 }, () => api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'DUPLICADO' } })));
  assert.strictEqual(rs.filter(r => r.ok).length, 1);
  rs.filter(r => !r.ok).forEach(r => assert.ok(r.erro.includes('Já existe'), r.erro));
  assert.strictEqual((await sql`select count(*)::int n from colaboradores where nome = 'DUPLICADO'`)[0].n, 1);
});
teste('o mesmo CNPJ 15 vezes ao mesmo tempo: todos entram, cada um com alerta (v2.4)', async () => {
  const rs = await Promise.all(Array.from({ length: 15 }, (_, i) => api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '03232670000121', RAZAO_SOCIAL: 'DUPLICADO ' + i } })));
  assert.strictEqual(rs.filter(r => r.ok).length, 15, JSON.stringify(rs.filter(r => !r.ok)));
  assert.strictEqual((await sql`select count(*)::int n from fornecedores where cnpj = '03.232.670/0001-21'`)[0].n, 15);
});
teste('leituras durante gravações nunca dão erro e sempre trazem lista coerente', async () => {
  const gravar = Array.from({ length: 12 }, (_, i) => api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Col ' + i } }));
  const ler = Array.from({ length: 30 }, () => api('cadastros.listar', { cadastro: 'colaboradores' }));
  const rs = await Promise.all([...gravar, ...ler]);
  rs.forEach(r => assert.ok(r.ok, JSON.stringify(r)));
  const fim = await ok('cadastros.listar', { cadastro: 'colaboradores' }); assert.strictEqual(fim.dados.registros.length, 13);
});
teste('logins e criação de usuários juntos: sem travamento e sem perder nada', async () => {
  const novos = await Promise.all(Array.from({ length: 6 }, (_, i) => api('usuarios.criar', { NOME: 'U' + i, EMAIL: `u${i}@x.com`, PERFIL: 'CONSULTA' })));
  novos.forEach(r => assert.ok(r.ok, JSON.stringify(r)));
  const tarefas = [];
  for (let i = 0; i < 6; i++) { tarefas.push(atender(sql, { acao: 'entrar', dados: { email: `u${i}@x.com`, senha: novos[i].dados.senhaTemporaria } })); tarefas.push(api('usuarios.listar', {})); }
  tarefas.push(api('usuarios.criar', { NOME: 'Extra', EMAIL: 'extra@x.com', PERFIL: 'GESTOR' }));
  const rs = await Promise.all(tarefas);
  rs.forEach(r => assert.ok(r.ok, JSON.stringify(r)));
  const u = (await ok('usuarios.listar', {})).dados.usuarios; assert.strictEqual(u.length, 8);
  assert.strictEqual(u.filter(x => x.ULTIMO_ACESSO).length >= 7, true, 'último acesso gravado');
});
teste('alguém mexe direto no banco: o sistema percebe pela versão e relê', async () => {
  const antes = await ok('cadastros.listar', { cadastro: 'oficinas' }); assert.strictEqual(antes.dados.registros.length, 1);
  await sql`insert into oficinas (id, codigo, nome, servico_id, status) values ('OFI-00002', '9', 'DIRETO', ${srv.ID}, 'ATIVO')`;
  await sql`update versoes set versao = versao + 1 where tabela = 'OFICINAS'`;
  const depois = await ok('cadastros.listar', { cadastro: 'oficinas' }); assert.strictEqual(depois.dados.registros.length, 2);
  const n = await ok('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '10', NOME: 'NOVA', SERVICO_ID: srv.ID } }); assert.strictEqual(n.dados.registro.ID, 'OFI-00003');
});
teste('"outra instância" gravou no meio (versão diferente): a memória deste processo não sobrescreve', async () => {
  await ok('cadastros.listar', { cadastro: 'oficinas' });                       // esquenta a memória
  await sql`insert into oficinas (id, codigo, nome, servico_id, status) values ('OFI-00004', '11', 'DE OUTRA INSTANCIA', ${srv.ID}, 'ATIVO')`;
  await sql`update versoes set versao = versao + 1 where tabela = 'OFICINAS'`;
  const n = await ok('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '12', NOME: 'MINHA', SERVICO_ID: srv.ID } });
  assert.strictEqual(n.dados.registro.ID, 'OFI-00005', 'não repetiu o ID da outra instância');
  const l = await ok('cadastros.listar', { cadastro: 'oficinas' }); assert.strictEqual(l.dados.registros.length, 5);
});
teste('falha no banco no meio da gravação: nada fica pela metade e a memória é descartada', async () => {
  const antesNotas = (await sql`select count(*)::int n from notas_fiscais`)[0].n;
  await sql`create or replace function falha_teste() returns trigger language plpgsql as $$ begin raise exception 'falha de teste'; end $$`;
  await sql`create trigger t_falha before insert on nota_impostos for each row execute function falha_teste()`;
  const r = await api('notas.criar', nota(500)); erro(r, 'banco de dados');
  await sql`drop trigger t_falha on nota_impostos`;
  assert.strictEqual((await sql`select count(*)::int n from notas_fiscais`)[0].n, antesNotas, 'a nota foi desfeita junto');
  const l = await ok('notas.listar', {}); assert.strictEqual(l.dados.registros.length, antesNotas);
  const r2 = await api('notas.criar', nota(500)); assert.ok(r2.ok, JSON.stringify(r2)); assert.strictEqual(r2.dados.registro.ID, 'NF-' + String(antesNotas + 1).padStart(5, '0'));
});
teste('vínculo quebrado (nota para fornecedor inexistente) é barrado também pelo banco', async () => {
  await assert.rejects(sql`insert into notas_fiscais (id, numero_nf, fornecedor_id, valor_bruto, situacao, status) values ('NF-99999', '1', 'FOR-99999', 1, 'PENDENTE', 'ATIVO')`, /violates foreign key/);
});
teste('senhas migradas do Apps Script (hash antigo) entram e são trocadas pelo jeito novo', async () => {
  const sha = t => createHash('sha256').update(t, 'utf8').digest('hex');
  const emb = (senha, sal, n) => { let h = sal + ':' + senha; for (let i = 0; i < n; i++) h = sha(h + sal); return h; };
  const mk = async (id, email, hash, sal) => sql`insert into usuarios (id, nome, email, senha_hash, sal, perfil, trocar_senha, status) values (${id}, ${id}, ${email}, ${hash}, ${sal}, 'GESTOR', 'NAO', 'ATIVO')`;
  await mk('USR-00101', 'velho1@x.com', '2$' + emb('SenhaAntiga1', 'salA', 150), 'salA');
  await mk('USR-00102', 'velho2@x.com', emb('SenhaAntiga2', 'salB', 1000), 'salB');
  await sql`update versoes set versao = versao + 1 where tabela = 'USUARIOS'`;
  erro(await atender(sql, { acao: 'entrar', dados: { email: 'velho1@x.com', senha: 'errada123' } }), 'incorretos');
  for (const [e, s] of [['velho1@x.com', 'SenhaAntiga1'], ['velho2@x.com', 'SenhaAntiga2']]) {
    const r = await atender(sql, { acao: 'entrar', dados: { email: e, senha: s } }); assert.ok(r.ok, JSON.stringify(r));
    const [u] = await sql`select senha_hash from usuarios where email = ${e}`; assert.match(u.senha_hash, /^3\$2000\$[0-9a-f]{64}$/, 'trocou para PBKDF2');
    assert.ok((await atender(sql, { acao: 'entrar', dados: { email: e, senha: s } })).ok, 'continua entrando depois da troca');
    assert.ok((await atender(sql, { acao: 'eu', token: r.dados.token })).ok, 'o token do próprio login vale');
  }
});
teste('pedido enorme ou lixo no corpo não derrubam o sistema', async () => {
  erro(await atender(sql, { acao: 'cadastros.listar', dados: { cadastro: ['x'] }, token }), '');
  erro(await atender(sql, { acao: 'cadastros.criar', dados: 'texto', token }), '');
  erro(await atender(sql, { acao: 'lote', dados: { pedidos: 'x' }, token }), 'Pedido inválido');
  const r = await api('notas.obter', { ID: "'; drop table notas_fiscais; --" }); erro(r, 'não encontrada');
  assert.ok((await sql`select count(*)::int n from notas_fiscais`)[0].n > 0);
});
await fim();
await sql.end();
