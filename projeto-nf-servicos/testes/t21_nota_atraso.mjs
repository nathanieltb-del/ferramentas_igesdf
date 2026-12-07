// v2.5: nota em atraso (marca + data em que chegou).
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender } from './ambiente.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await sistemaInstalado('nf_t21');
const { sql } = S;
const api = (acao, dados) => atender(sql, { acao, dados, token: S.token });
const bom = async (acao, dados) => { const r = await api(acao, dados); assert.ok(r.ok, acao + ' ' + JSON.stringify(r).slice(0, 400)); return r.dados; };
const falha = async (acao, dados, trecho) => { const r = await api(acao, dados); assert.strictEqual(r.ok, false, 'deveria falhar: ' + JSON.stringify(dados).slice(0, 300)); assert.ok(r.erro.includes(trecho), r.erro); };

const srv = (await bom('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '101', DESCRICAO: 'S' } })).registro;
const ctr = (await bom('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '1', DESCRICAO: 'C' } })).registro;
const ofi = (await bom('cadastros.criar', { cadastro: 'oficinas', servicos: [srv.ID], dados: { CODIGO: '10', NOME: 'O' } })).registro;
const f = (await bom('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'ALFA' } })).registro;
const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);   // dia de hoje em Brasília (UTC−3)
const amanha = new Date(Date.now() + 21 * 3600 * 1000).toISOString().slice(0, 10);
const dados = (nf, extra) => ({ PROCESSO_SEI: '04016-00130700/2026-57', NUMERO_NF: nf, FORNECEDOR_ID: f.ID, SERVICO_ID: srv.ID, OFICINA_ID: ofi.ID, CENTRO_CUSTO_ID: ctr.ID,
  COMPETENCIA: '2026-11', DATA_EMISSAO: '2026-11-10', VALOR_BRUTO: '1000,00', ...(extra || {}) });

await falha('notas.criar', { dados: dados('1', { CHEGOU_EM_ATRASO: 'SIM' }) }, 'informe a data em que a nota chegou');
await falha('notas.criar', { dados: dados('1', { CHEGOU_EM_ATRASO: 'SIM', DATA_CHEGADA: amanha }) }, 'não pode ser depois de hoje');
await falha('notas.criar', { dados: dados('1', { CHEGOU_EM_ATRASO: 'SIM', DATA_CHEGADA: '2026-11-09' }) }, 'antes da data de emissão');
assert.strictEqual((await sql`select count(*)::int n from notas_fiscais`)[0].n, 0);
ok('nota em atraso: sem data, data no futuro ou antes da emissão é recusada (nada gravado)');

const a = (await bom('notas.criar', { dados: dados('1', { CHEGOU_EM_ATRASO: 'SIM', DATA_CHEGADA: '2026-11-25' }) })).registro;
assert.strictEqual(a.CHEGOU_EM_ATRASO, 'SIM'); assert.strictEqual(a.DATA_CHEGADA, '2026-11-25');
const b = (await bom('notas.criar', { dados: dados('2', { DATA_CHEGADA: '2026-11-25' }) })).registro;
assert.strictEqual(b.CHEGOU_EM_ATRASO, 'NAO'); assert.strictEqual(b.DATA_CHEGADA || '', '');
const c = (await bom('notas.criar', { dados: dados('3', { CHEGOU_EM_ATRASO: 'SIM', DATA_CHEGADA: hoje }) })).registro;
assert.strictEqual(c.DATA_CHEGADA, hoje);
ok('nota em atraso grava a data; sem a marca, a data é apagada; chegar hoje é aceito');

// editar: ligar e desligar a marca
let r = (await bom('notas.atualizar', { ID: b.ID, dados: { CHEGOU_EM_ATRASO: 'SIM', DATA_CHEGADA: '2026-11-20' } })).registro;
assert.strictEqual(r.CHEGOU_EM_ATRASO, 'SIM'); assert.strictEqual(r.DATA_CHEGADA, '2026-11-20');
await falha('notas.atualizar', { ID: b.ID, dados: { DATA_CHEGADA: '' } }, 'informe a data em que a nota chegou');
r = (await bom('notas.atualizar', { ID: a.ID, dados: { CHEGOU_EM_ATRASO: 'NAO' } })).registro;
assert.strictEqual(r.CHEGOU_EM_ATRASO, 'NAO'); assert.strictEqual(r.DATA_CHEGADA || '', '');
// mudar outro campo não mexe na marca
r = (await bom('notas.atualizar', { ID: b.ID, dados: { OBSERVACOES: 'ok' } })).registro;
assert.strictEqual(r.CHEGOU_EM_ATRASO, 'SIM'); assert.strictEqual(r.DATA_CHEGADA, '2026-11-20');
ok('Editar liga e desliga a marca; apagar a data com a marca ligada é recusado; mudar outro campo mantém a marca');

// a lista leva a marca e a data (o relatório "Notas em atraso" usa a lista)
const lista = (await bom('notas.listar', {})).registros;
const porNf = Object.fromEntries(lista.map(x => [x.NUMERO_NF, x]));
assert.strictEqual(porNf['2'].CHEGOU_EM_ATRASO, 'SIM'); assert.strictEqual(porNf['2'].DATA_CHEGADA, '2026-11-20');
assert.strictEqual(porNf['1'].CHEGOU_EM_ATRASO, 'NAO');
ok('a lista de notas traz a marca e a data em que chegou');

// nota antiga (sem marca no banco) continua editável
await sql`update notas_fiscais set chegou_em_atraso = null, data_chegada = null where id = ${c.ID}`;
const { limparMemoria } = await import('./ambiente.mjs'); limparMemoria();
r = (await bom('notas.atualizar', { ID: c.ID, dados: { OBSERVACOES: 'antiga' } })).registro;
assert.strictEqual(r.CHEGOU_EM_ATRASO, 'NAO');
ok('nota antiga, sem a marca, continua editável e fica como "não chegou em atraso"');

console.log(`\n${n} verificações ok`);
await sql.end();
