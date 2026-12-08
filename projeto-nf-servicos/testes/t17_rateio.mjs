// Rateio no Diário (v2.3): um processo com N lançamentos vira N linhas; cada linha segue a regra de distribuição (revezamento desde a v2.6).
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender } from './ambiente.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await sistemaInstalado('nf_t17');
const { sql } = S;
const api = (acao, dados, token = S.token) => atender(sql, { acao, dados, token });
const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'S' } })).dados.registro;
const forn = (await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' } })).dados.registro;
const col = {};
for (const nome of ['Ana', 'Bruno', 'Gil', 'Lia']) col[nome] = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: nome } })).dados.registro;
const sei = k => '04016-00130700/2026-' + String(k).padStart(2, '0');
const DATA = '2026-11-16';
const presentes = [col.Ana.ID, col.Bruno.ID, col.Gil.ID];   // Lia não veio
const criar = (k, extra = {}, dados = {}) => {
  // v2.4: no rateio cada repetição leva o número da sua NF (aqui gerado, se o teste não passar)
  const nfs = extra.rateio && extra.numerosNf === undefined ? Array.from({ length: Number(extra.repeticoes) > 0 && Number(extra.repeticoes) < 100 ? Math.floor(Number(extra.repeticoes)) : 0 }, (_, i) => k + '00' + (i + 1)) : extra.numerosNf;
  return api('diario.criar', { dados: { PROCESSO_SEI: sei(k), DATA, FORNECEDOR_ID: forn.ID, ...dados }, presentes, ...extra, numerosNf: nfs });
};

// Ana já tem 2 processos comuns no mês
for (const k of [1, 2]) { const r = await criar(k, {}, { COLABORADOR_ID: col.Ana.ID }); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.rateio, false); assert.strictEqual(r.dados.registros.length, 1); }
ok('sem rateio nada muda: 1 linha, sem código de rateio');
assert.strictEqual((await sql`select count(*)::int n from diario where rateio_id is not null`)[0].n, 0);

// rateio de 10 entre 3 presentes
let r = await criar(10, { rateio: true, repeticoes: 10 });
assert.ok(r.ok, JSON.stringify(r));
assert.strictEqual(r.dados.registros.length, 10); assert.strictEqual(r.dados.repeticoes, 10); assert.strictEqual(r.dados.rateio, true);
const linhas = await sql`select * from diario where processo_sei = ${sei(10)} order by rateio_parte`;
assert.strictEqual(linhas.length, 10);
assert.strictEqual(new Set(linhas.map(l => l.rateio_id)).size, 1); assert.ok(/^RAT-\d+$/.test(linhas[0].rateio_id));
assert.deepStrictEqual(linhas.map(l => Number(l.rateio_parte)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
assert.ok(linhas.every(l => Number(l.rateio_total) === 10 && l.status === 'ATIVO' && l.situacao === 'PENDENTE'));
ok('10 repetições = 10 linhas, mesmo código de rateio, partes 1 a 10 de 10');
const conta = {}; linhas.forEach(l => { conta[l.colaborador_id] = (conta[l.colaborador_id] || 0) + 1; });
assert.strictEqual(conta[col.Lia.ID], undefined, 'quem não veio não recebe');
// v2.6 (revezamento): Bruno e Gil nunca receberam e vêm primeiro; Ana recebeu por último e entra depois deles
const nome = Object.fromEntries(Object.entries(col).map(([k, c]) => [c.ID, k]));
assert.deepStrictEqual(linhas.map(l => nome[l.colaborador_id]), ['Bruno', 'Gil', 'Ana', 'Bruno', 'Gil', 'Ana', 'Bruno', 'Gil', 'Ana', 'Bruno']);
assert.strictEqual(conta[col.Ana.ID], 3); assert.strictEqual(conta[col.Bruno.ID], 4); assert.strictEqual(conta[col.Gil.ID], 3);
assert.deepStrictEqual(r.dados.divisao.map(x => x.quantidade).sort(), [3, 3, 4]);
ok('revezamento: Bruno → Gil → Ana → Bruno...; os processos que Ana já tinha não reduzem a vez dela; Lia, ausente, nada');
const seqs = linhas.map(l => Number(l.atribuido_seq));
assert.strictEqual(new Set(seqs).size, 10); assert.deepStrictEqual([...seqs].sort((a, b) => a - b), seqs);
ok('cada linha tem seu número de distribuição, crescente');

// repetições que não dão certo
for (const [rep, texto] of [[1, 'no mínimo 2'], [0, 'no mínimo 2'], ['', 'no mínimo 2'], [2.5, 'no mínimo 2'], ['abc', 'no mínimo 2'], [51, 'máximo']]) {
  const e = await criar(20, { rateio: true, repeticoes: rep }); assert.strictEqual(e.ok, false); assert.ok(e.erro.includes(texto), rep + ' ' + e.erro);
}
let e = await criar(20, { rateio: true, repeticoes: 3 }, { COLABORADOR_ID: col.Ana.ID }); assert.strictEqual(e.ok, false); assert.ok(e.erro.includes('Automático'), e.erro);
assert.strictEqual((await sql`select count(*)::int n from diario where processo_sei = ${sei(20)}`)[0].n, 0, 'erro não grava nada');
ok('repetições inválidas, acima de 50 ou com colaborador escolhido à mão: recusado, sem gravar nada');

// processo que já está no Diário não pode virar rateio nem ser repetido
e = await criar(10, { rateio: true, repeticoes: 2 }); assert.strictEqual(e.ok, false); assert.ok(e.erro.includes('já está no Diário'), e.erro);
e = await criar(10); assert.strictEqual(e.ok, false); assert.ok(e.erro.includes('já está no Diário'), e.erro);
e = await criar(1, { rateio: true, repeticoes: 2 }); assert.strictEqual(e.ok, false);
ok('processo já registrado (rateio ou comum) continua barrado');

// editar uma linha do rateio e a regra de duplicidade entre as linhas
r = await api('diario.atualizar', { ID: linhas[0].id, dados: { COLABORADOR_ID: col.Lia.ID } }); assert.ok(r.ok, JSON.stringify(r));
r = await api('diario.atualizar', { ID: linhas[1].id, dados: { DATA: '2026-11-17' } }); assert.ok(r.ok, JSON.stringify(r));
ok('editar uma linha do rateio não esbarra nas outras linhas do mesmo processo');
r = await api('diario.atualizar', { ID: linhas[2].id, dados: { PROCESSO_SEI: sei(1) } }); assert.strictEqual(r.ok, false); assert.ok(r.erro.includes('já está no Diário'));
ok('mas trocar uma linha para o SEI de OUTRO processo continua barrado');
r = await api('diario.inativar', { ID: linhas[3].id }); assert.ok(r.ok);
r = await api('diario.reativar', { ID: linhas[3].id }); assert.ok(r.ok, JSON.stringify(r));
r = await api('diario.inativar', { ID: linhas[3].id }); assert.ok(r.ok);
ok('excluir e restaurar uma linha do rateio funciona');
const comum = (await sql`select id from diario where processo_sei = ${sei(1)}`)[0].id;
r = await api('diario.inativar', { ID: comum }); r = await api('diario.reativar', { ID: comum }); assert.ok(r.ok);

// lista
r = await api('diario.listar', {}); assert.ok(r.ok);
const dasLinhas = r.dados.registros.filter(x => x.PROCESSO_SEI === sei(10));
assert.strictEqual(dasLinhas.length, 10);
assert.ok(dasLinhas.every(x => x.RATEIO_ID === linhas[0].rateio_id && x.RATEIO_TOTAL === 10 && x.RATEIO_PARTE >= 1 && x.RATEIO_PARTE <= 10));
const comuns = r.dados.registros.filter(x => x.PROCESSO_SEI === sei(1));
assert.strictEqual(comuns[0].RATEIO_ID, ''); assert.strictEqual(comuns[0].RATEIO_PARTE, 0);
ok('a lista traz o rateio (código, parte e total); processo comum vem sem rateio');

// um único registro no histórico de aviso: log
assert.strictEqual((await sql`select count(*)::int n from logs where evento = 'DIARIO_RATEIO_CRIADO'`)[0].n, 1);
ok('um único registro de log para o rateio todo');

// operador pode; consulta não
const c = await api('usuarios.criar', { NOME: 'Cons', EMAIL: 'cons@x.com', PERFIL: 'CONSULTA' });
let t = await atender(sql, { acao: 'entrar', dados: { email: 'cons@x.com', senha: c.dados.senhaTemporaria } });
t = await atender(sql, { acao: 'trocarSenha', dados: { senhaAtual: c.dados.senhaTemporaria, novaSenha: 'Senha2026Forte' }, token: t.dados.token });
e = await criar(30, { rateio: true, repeticoes: 2 }); assert.ok(e.ok);
e = await api('diario.criar', { dados: { PROCESSO_SEI: sei(31), DATA, FORNECEDOR_ID: forn.ID }, presentes, rateio: true, repeticoes: 2 }, t.dados.token); assert.strictEqual(e.codigo, 'SEM_PERMISSAO');
ok('perfil Consulta não cria rateio');

// um rateio de 50 funciona e termina equilibrado
e = await criar(40, { rateio: true, repeticoes: 50 }); assert.ok(e.ok, JSON.stringify(e));
const q = await sql`select colaborador_id, count(*)::int n from diario where processo_sei = ${sei(40)} group by 1`;
assert.strictEqual(q.reduce((a, b) => a + b.n, 0), 50); assert.ok(Math.max(...q.map(x => x.n)) - Math.min(...q.map(x => x.n)) <= 3);
ok('rateio de 50 repetições grava 50 linhas');
console.log('\n' + n + ' verificações ok');
await sql.end();
