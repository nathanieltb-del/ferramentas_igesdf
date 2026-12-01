// v2.4: linhas de rateio criadas na v2.3 (sem número de NF) podem ser corrigidas pela edição da linha, sem mexer nas notas.
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender, limparMemoria } from './ambiente.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await sistemaInstalado('nf_t19');
const { sql } = S;
const api = (acao, dados, extra) => atender(sql, { acao, dados, token: S.token, ...(extra || {}) });
const bom = async (acao, dados, extra) => { const r = await api(acao, dados, extra); assert.ok(r.ok, acao + ' ' + JSON.stringify(r).slice(0, 400)); return r.dados; };
const srv = (await bom('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '101', DESCRICAO: 'S' } })).registro;
const ctr = (await bom('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '1', DESCRICAO: 'C' } })).registro;
const ofi = (await bom('cadastros.criar', { cadastro: 'oficinas', servicos: [srv.ID], dados: { CODIGO: '10', NOME: 'O' } })).registro;
const f1 = (await bom('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'ALFA SERVICOS LTDA', COD_MV: '77' } })).registro;
const col = {}; for (const nome of ['Ana', 'Bruno', 'Gil']) col[nome] = (await bom('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: nome } })).registro;
const SEI = '04016-00155062/2026-87';
const r = await bom('diario.criar', { dados: { PROCESSO_SEI: SEI, DATA: '2026-12-01', FORNECEDOR_ID: f1.ID }, rateio: true, repeticoes: 3, numerosNf: ['A1', 'A2', 'A3'], presentes: Object.values(col).map(c => c.ID) });
const ids = r.registros.map(x => x.ID);
// simula a v2.3: linhas sem número de NF
await sql.unsafe('update diario set numero_nf = null'); limparMemoria();
const nota = nf => ({ dados: { PROCESSO_SEI: SEI, NUMERO_NF: nf, FORNECEDOR_ID: f1.ID, SERVICO_ID: srv.ID, OFICINA_ID: ofi.ID, CENTRO_CUSTO_ID: ctr.ID, COMPETENCIA: '2026-11', DATA_EMISSAO: '2026-11-20', VALOR_BRUTO: '1000,00', VENCIMENTO: '2026-12-20' } });
const ns = []; for (const nf of ['4016', '4023', '4032']) ns.push((await bom('notas.criar', nota(nf))).registro);
const antesNotas = JSON.stringify((await sql.unsafe('select id, numero_nf, situacao, atualizado_em from notas_fiscais order by id')));
const lista = async () => (await bom('diario.listar', {})).registros;
let l = await lista();
assert.ok(ids.every(id => l.find(x => x.ID === id).NOTAS.length === 3)); ok('antes da correção, cada linha antiga mostra as 3 notas (o problema da tela)');
// corrige a linha 1 pela edição
const e = await bom('diario.atualizar', { ID: ids[0], dados: { NUMERO_NF: '4016' } });
l = await lista();
const l1 = l.find(x => x.ID === ids[0]);
assert.deepStrictEqual(l1.NOTAS.map(x => x.NUMERO_NF), ['4016']); ok('depois de informar a NF, a linha mostra só a própria nota');
assert.strictEqual(l.find(x => x.ID === ids[1]).NOTAS.length, 3); ok('as outras linhas antigas continuam como estavam (até serem corrigidas)');
// não deixa repetir a NF em outra linha do mesmo rateio
const rep = await api('diario.atualizar', { ID: ids[1], dados: { NUMERO_NF: '4016' } });
assert.ok(!rep.ok && /já está em outra linha/.test(JSON.stringify(rep))); ok('não aceita a mesma NF em duas linhas');
await bom('diario.atualizar', { ID: ids[1], dados: { NUMERO_NF: '4023' } });
await bom('diario.atualizar', { ID: ids[2], dados: { NUMERO_NF: '4032' } });
l = await lista();
assert.deepStrictEqual(ids.map(id => l.find(x => x.ID === id).NOTAS.map(x => x.NUMERO_NF)), [['4016'], ['4023'], ['4032']]); ok('as três linhas ficam cada uma com a sua nota');
const depoisNotas = JSON.stringify((await sql.unsafe('select id, numero_nf, situacao, atualizado_em from notas_fiscais order by id')));
assert.strictEqual(depoisNotas, antesNotas); ok('nenhuma nota foi alterada pela correção');
console.log('\n' + n + ' ok');
process.exit(0);
