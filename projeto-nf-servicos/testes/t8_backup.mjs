// Backup: exportar (admin), resumo, chave e rotina automática (com chave própria).
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender } from './ambiente.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await sistemaInstalado('nf_backup');
const { sql } = S;
const api = (acao, dados, token = S.token) => atender(sql, { acao, dados, token });

// dados de exemplo
const srv0 = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'SERVIÇO' } })).dados.registro;
const forn = (await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv0.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' } })).dados.registro;
await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Ana' } });
const op = await api('usuarios.criar', { NOME: 'Op', EMAIL: 'op@x.com', PERFIL: 'OPERADOR' });
let r = await atender(sql, { acao: 'entrar', dados: { email: 'op@x.com', senha: op.dados.senhaTemporaria } });
r = await atender(sql, { acao: 'trocarSenha', dados: { senhaAtual: op.dados.senhaTemporaria, novaSenha: 'Operador2026Forte' }, token: r.dados.token });
const tokOp = r.dados.token;

r = await api('backup.resumo', {});
assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.temChave, false); assert.strictEqual(r.dados.ultimoManual, ''); assert.strictEqual(r.dados.ultimoAutomatico, '');
ok('resumo no início: sem chave, sem backup anterior');

for (const a of ['backup.exportar', 'backup.resumo', 'backup.chave']) {
  r = await api(a, {}, tokOp); assert.strictEqual(r.ok, false); assert.strictEqual(r.codigo, 'SEM_PERMISSAO', a);
  r = await api(a, {}, undefined === 1 ? 1 : 'lixo.lixo.lixo.lixo.lixo'); assert.strictEqual(r.ok, false);
}
ok('operador e visitante não usam exportar, resumo nem chave');

r = await api('backup.exportar', {}); assert.ok(r.ok, JSON.stringify(r).slice(0, 300));
const b = r.dados;
assert.strictEqual(b.tabelas.length, 22);
const tab = nome => b.tabelas.find(t => t.nome === nome);
for (const t of b.tabelas) { assert.ok(t.linhas.every(l => l.length === t.colunas.length), t.nome); assert.strictEqual(b.totais[t.nome], t.linhas.length); }
assert.ok(!tab('USUARIOS').colunas.includes('SENHA_HASH') && !tab('USUARIOS').colunas.includes('SAL'));
assert.strictEqual(tab('USUARIOS').linhas.length, 2); assert.strictEqual(tab('FORNECEDORES').linhas.length, 1); assert.strictEqual(tab('COLABORADORES').linhas.length, 1);
const hashes = await sql`select senha_hash, sal from usuarios`;
const texto = JSON.stringify(b);
for (const h of hashes) { assert.ok(!texto.includes(h.senha_hash)); assert.ok(!texto.includes(h.sal)); }
assert.ok(tab('HISTORICO').linhas.length > 0 && tab('LOGS').linhas.length > 0);
ok('exportar traz as 22 tabelas, sem senha e sem sal; histórico e logs incluídos');

// confere com o banco, tabela por tabela
for (const t of b.tabelas) { const [{ c }] = await sql.unsafe(`select count(*)::int as c from ${t.nome.toLowerCase()}`); if (t.nome === 'LOGS') assert.ok(t.linhas.length <= c); else assert.strictEqual(t.linhas.length, c, t.nome); }
ok('a quantidade de linhas do backup bate com o banco (LOGS pode ter o registro do próprio backup a mais)');
const colF = tab('FORNECEDORES').colunas, lF = tab('FORNECEDORES').linhas[0];
assert.strictEqual(lF[colF.indexOf('RAZAO_SOCIAL')], 'EMPRESA TESTE LTDA'); assert.strictEqual(lF[colF.indexOf('ID')], forn.ID);
ok('os valores estão nas colunas certas');

r = await api('backup.resumo', {}); assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.dados.ultimoManual), r.dados.ultimoManual); assert.strictEqual(r.dados.ultimoAutomatico, '');
ok('resumo mostra a data do último backup manual');

// rotina automática
r = await atender(sql, { acao: 'backup.automatico', dados: { chave: 'qualquer' } });
assert.strictEqual(r.ok, false); assert.strictEqual(r.erro, 'Chave inválida.');
r = await atender(sql, { acao: 'lote', dados: { pedidos: [{ acao: 'backup.automatico', dados: {} }] } });
assert.ok(r.ok && r.dados[0].ok === false);
ok('rotina automática sem chave criada: recusada (também dentro de lote)');

r = await api('backup.chave', {}); assert.ok(r.ok, JSON.stringify(r)); const chave = r.dados.chave;
assert.ok(/^nfb_[0-9a-f]{64}$/.test(chave));
const guardado = await sql`select valor from config where chave = 'chave_backup_hash'`;
assert.strictEqual(guardado.length, 1); assert.ok(guardado[0].valor !== chave && !guardado[0].valor.includes('nfb_'));
const todos = JSON.stringify(await sql`select * from config`) + JSON.stringify(await sql`select * from logs`);
assert.ok(!todos.includes(chave));
ok('chave criada: o banco guarda só a impressão digital; a chave não aparece em config nem em logs');

r = await atender(sql, { acao: 'backup.automatico', dados: { chave } });
assert.ok(r.ok, JSON.stringify(r).slice(0, 200)); assert.strictEqual(r.dados.tabelas.length, 22);
assert.ok(!JSON.stringify(r.dados).includes(hashes[0].senha_hash));
r = await api('backup.resumo', {}); assert.ok(r.dados.ultimoAutomatico && r.dados.temChave);
const lg = await sql`select usuario, evento from logs where evento = 'BACKUP_AUTOMATICO'`; assert.strictEqual(lg.length, 1);
ok('com a chave certa a rotina recebe o backup (sem senhas) e o resumo mostra o último automático');

// chave nova invalida a antiga
r = await api('backup.chave', {}); const chave2 = r.dados.chave; assert.notStrictEqual(chave, chave2);
r = await atender(sql, { acao: 'backup.automatico', dados: { chave } }); assert.strictEqual(r.ok, false);
r = await atender(sql, { acao: 'backup.automatico', dados: { chave: chave2 } }); assert.ok(r.ok);
ok('trocar a chave: a antiga deixa de valer, a nova vale');

// bloqueio por tentativas
for (let i = 0; i < 5; i++) { r = await atender(sql, { acao: 'backup.automatico', dados: { chave: 'errada' + i } }); assert.strictEqual(r.ok, false); }
r = await atender(sql, { acao: 'backup.automatico', dados: { chave: chave2 } });
assert.strictEqual(r.ok, false); assert.strictEqual(r.codigo, 'BLOQUEADO');
await sql`update tentativas set expira_em = now() - interval '1 minute'`;
r = await atender(sql, { acao: 'backup.automatico', dados: { chave: chave2 } }); assert.ok(r.ok, JSON.stringify(r).slice(0, 200));
ok('5 chaves erradas bloqueiam a rotina por 15 minutos (mesmo com a chave certa); depois volta a funcionar');

// com mais dados: o backup acompanha o que o sistema grava
for (let i = 0; i < 30; i++) await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Pessoa ' + i } });
r = await api('backup.exportar', {}); assert.strictEqual(r.dados.totais.COLABORADORES, 31);
ok('o backup enxerga o que foi gravado logo antes (31 colaboradores)');
console.log(n + ' testes ok.'); await sql.end();
