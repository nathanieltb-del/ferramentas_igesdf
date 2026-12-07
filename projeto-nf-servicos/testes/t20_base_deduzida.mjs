// v2.5: base "valor bruto menos outro imposto" (ex.: PIS e COFINS = bruto − ISS; CSLL = bruto).
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender } from './ambiente.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await sistemaInstalado('nf_t20');
const { sql } = S;
const api = (acao, dados) => atender(sql, { acao, dados, token: S.token });
const bom = async (acao, dados) => { const r = await api(acao, dados); assert.ok(r.ok, acao + ' ' + JSON.stringify(r).slice(0, 400)); return r.dados; };
const falha = async (acao, dados, trecho) => { const r = await api(acao, dados); assert.strictEqual(r.ok, false, 'deveria falhar: ' + JSON.stringify(dados)); assert.ok(r.erro.includes(trecho), r.erro); };

const imps = (await bom('cadastros.listar', { cadastro: 'impostos' })).registros;
const id = sg => { const i = imps.find(x => x.SIGLA === sg); assert.ok(i, 'falta o imposto ' + sg); return i.ID; };
assert.deepStrictEqual(['PIS', 'COFINS', 'CSLL'].map(sg => !!imps.find(x => x.SIGLA === sg)), [true, true, true]);
ok('instalação nova já traz PIS, COFINS e CSLL');

const srv = (await bom('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '101', DESCRICAO: 'S' } })).registro;
const ctr = (await bom('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '1', DESCRICAO: 'C' } })).registro;
const ofi = (await bom('cadastros.criar', { cadastro: 'oficinas', servicos: [srv.ID], dados: { CODIGO: '10', NOME: 'O' } })).registro;
const forn = async (cnpj, nome) => (await bom('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: cnpj, RAZAO_SOCIAL: nome } })).registro;
const f1 = await forn('11222333000181', 'ALFA');
const trib = (f, dados) => api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f.ID, dados });

// ---------- travas da tributação
await falha('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f1.ID, dados: { IMPOSTO_ID: id('PIS'), ALIQUOTA: '0,0065', TIPO_BASE: 'DEDUZIDA' } }, 'Escolha o imposto que sai da base');
await falha('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f1.ID, dados: { IMPOSTO_ID: id('PIS'), ALIQUOTA: '0,0065', TIPO_BASE: 'DEDUZIDA', IMPOSTO_DEDUZIDO_ID: id('PIS') } }, 'precisa ser outro imposto');
await falha('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f1.ID, dados: { IMPOSTO_ID: id('PIS'), ALIQUOTA: '0,0065', TIPO_BASE: 'DEDUZIDA', IMPOSTO_DEDUZIDO_ID: id('ISS') } }, 'não está ativo na tributação deste fornecedor');
ok('base DEDUZIDA: exige o imposto, não aceita o próprio imposto nem imposto que o fornecedor não tem');

const iss = (await bom('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f1.ID, dados: { IMPOSTO_ID: id('ISS'), ALIQUOTA: '0,05', TIPO_BASE: 'BRUTO' } })).registro;
const pis = (await bom('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f1.ID, dados: { IMPOSTO_ID: id('PIS'), ALIQUOTA: '0,0065', TIPO_BASE: 'DEDUZIDA', IMPOSTO_DEDUZIDO_ID: id('ISS'), PERCENTUAL_BASE: '50' } })).registro;
assert.strictEqual(pis.IMPOSTO_DEDUZIDO_ID, id('ISS')); assert.strictEqual(String(pis.PERCENTUAL_BASE), '');
await bom('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f1.ID, dados: { IMPOSTO_ID: id('COFINS'), ALIQUOTA: '0,03', TIPO_BASE: 'DEDUZIDA', IMPOSTO_DEDUZIDO_ID: id('ISS') } });
await bom('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f1.ID, dados: { IMPOSTO_ID: id('CSLL'), ALIQUOTA: '0,01', TIPO_BASE: 'BRUTO' } });
ok('PIS e COFINS com base "bruto menos ISS" e CSLL com base bruto são aceitos (campo que não vale para o tipo é apagado)');

// círculo: ISS não pode tirar o PIS se o PIS já tira o ISS
await falha('cadastros.atualizar', { cadastro: 'fornecedor_impostos', ID: iss.ID, dados: { TIPO_BASE: 'DEDUZIDA', IMPOSTO_DEDUZIDO_ID: id('PIS') } }, 'já depende deste imposto');
// CSRF continua sempre sobre o bruto
const f2 = await forn('03232670000121', 'BETA');
await bom('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f2.ID, dados: { IMPOSTO_ID: id('ISS'), ALIQUOTA: '0,05', TIPO_BASE: 'BRUTO' } });
await falha('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f2.ID, dados: { IMPOSTO_ID: id('CSRF'), ALIQUOTA: '0,0465', TIPO_BASE: 'DEDUZIDA', IMPOSTO_DEDUZIDO_ID: id('ISS') } }, 'sempre o valor bruto');
ok('não aceita "círculo" (PIS tira ISS e ISS tira PIS) nem CSRF com base deduzida');

// ---------- cálculo
const dados = (nf, bruto, extra) => ({ PROCESSO_SEI: '04016-00130700/2026-57', NUMERO_NF: nf, FORNECEDOR_ID: f1.ID, SERVICO_ID: srv.ID, OFICINA_ID: ofi.ID, CENTRO_CUSTO_ID: ctr.ID,
  COMPETENCIA: '2026-11', DATA_EMISSAO: '2026-11-20', VALOR_BRUTO: bruto, ...(extra || {}) });
const porSigla = r => Object.fromEntries(r.itens.map(i => [i.SIGLA, i]));
let c = await bom('notas.calcular', { dados: dados('1', '10000,00') });
let i = porSigla(c);
assert.strictEqual(i.ISS.VALOR_IMPOSTO, 500);
assert.strictEqual(i.PIS.BASE_CALCULO, 9500); assert.strictEqual(i.PIS.VALOR_IMPOSTO, 61.75); assert.strictEqual(i.PIS.EXPLICACAO, 'Valor bruto menos o ISS');
assert.strictEqual(i.COFINS.BASE_CALCULO, 9500); assert.strictEqual(i.COFINS.VALOR_IMPOSTO, 285);
assert.strictEqual(i.CSLL.BASE_CALCULO, 10000); assert.strictEqual(i.CSLL.VALOR_IMPOSTO, 100);
assert.strictEqual(c.totalRetencoes, 946.75); assert.strictEqual(c.valorLiquido, 9053.25);
ok('nota de R$ 10.000,00: ISS 500,00; PIS e COFINS sobre 9.500,00 (61,75 e 285,00); CSLL sobre 10.000,00 (100,00); líquido 9.053,25');

// base do ISS alterada à mão na nota: PIS e COFINS seguem o ISS novo
c = await bom('notas.calcular', { dados: dados('1', '10000,00'), bases: { ISS: '4000,00' } });
i = porSigla(c);
assert.strictEqual(i.ISS.VALOR_IMPOSTO, 200); assert.strictEqual(i.PIS.BASE_CALCULO, 9800);
ok('base do ISS informada na nota: o ISS muda e a base do PIS acompanha (9.800,00)');

const nota = (await bom('notas.criar', { dados: dados('1', '10000,00') })).registro;
const gravadas = await sql`select i.sigla, ni.base_calculo::float b, ni.valor_imposto::float v, ni.origem_base o from nota_impostos ni join impostos i on i.id = ni.imposto_id where ni.nota_id = ${nota.ID} and ni.status = 'ATIVO' order by i.sigla`;
assert.deepStrictEqual(gravadas.find(g => g.sigla === 'PIS'), { sigla: 'PIS', b: 9500, v: 61.75, o: 'DEDUZIDA' });
ok('a nota grava a "foto" do cálculo: PIS com base 9.500,00 e origem DEDUZIDA');

// ISS abaixo do mínimo: não é retido, mas o valor calculado continua saindo da base do PIS
await bom('cadastros.atualizar', { cadastro: 'fornecedor_impostos', ID: iss.ID, dados: { VALOR_MINIMO_RETENCAO: '1000,00' } });
c = await bom('notas.calcular', { dados: dados('2', '10000,00') });
i = porSigla(c);
assert.strictEqual(i.ISS.VALOR_IMPOSTO, 0); assert.strictEqual(i.ISS.RETIDO, false); assert.strictEqual(i.PIS.BASE_CALCULO, 9500);
ok('ISS abaixo do mínimo (não retido): a base do PIS continua bruto menos o ISS calculado (9.500,00)');

// ISS inativado: PIS volta ao bruto com aviso, sem bloquear
await bom('cadastros.inativar', { cadastro: 'fornecedor_impostos', ID: iss.ID });
c = await bom('notas.calcular', { dados: dados('2', '10000,00') });
i = porSigla(c);
assert.ok(!i.ISS); assert.strictEqual(i.PIS.BASE_CALCULO, 10000); assert.ok(/ISS não entrou nesta nota/.test(i.PIS.AVISO), i.PIS.AVISO);
const n2 = await api('notas.criar', { dados: dados('2', '10000,00') });
assert.ok(n2.ok, JSON.stringify(n2));
ok('sem o ISS na nota: PIS e COFINS usam o valor bruto, com aviso, e a nota grava normalmente');

// a nota antiga não muda
const antes = await sql`select ni.base_calculo::float b from nota_impostos ni join impostos i on i.id = ni.imposto_id where ni.nota_id = ${nota.ID} and ni.status = 'ATIVO' and i.sigla = 'PIS'`;
assert.strictEqual(antes[0].b, 9500);
const ob = await bom('notas.obter', { ID: nota.ID });
const pisObtido = ob.impostos.find(x => x.SIGLA === 'PIS' || x.IMPOSTO_ID === id('PIS'));
assert.ok(pisObtido, JSON.stringify(ob.impostos).slice(0, 300)); assert.strictEqual(Number(pisObtido.BASE_CALCULO), 9500);
ok('a nota já gravada continua com o cálculo do dia em que foi registrada');

// resumo da tributação mostra a sigla do imposto descontado
const t = await bom('tributacao.listar', { fornecedorId: f1.ID });
assert.strictEqual(t.impostos.find(x => x.IMPOSTO_ID === id('PIS')).DEDUZIDO_SIGLA, 'ISS');
ok('a tela de tributação recebe a sigla do imposto descontado (para mostrar "Valor bruto menos o ISS")');

// Tela "Dados para lançar no MV": bases do PIS, COFINS e CSLL logo depois da base do ISS (só se a nota tem o imposto)
const mv = await bom('notas.mv', { ID: nota.ID });
const rot = mv.campos.map(c => c.rotulo);
const k = rot.indexOf('Base do ISS (R$)');
assert.deepStrictEqual(rot.slice(k, k + 4), ['Base do ISS (R$)', 'Base do PIS (R$)', 'Base da COFINS (R$)', 'Base da CSLL (R$)'], rot.join(' | '));
const val = r => mv.campos.find(c => c.rotulo === r).valor;
assert.deepStrictEqual([val('Base do PIS (R$)'), val('Base da COFINS (R$)'), val('Base da CSLL (R$)')], ['9.500,00', '9.500,00', '10.000,00']);
assert.ok(!mv.campos.find(c => c.rotulo === 'Base do PIS (R$)').soInformacao, 'a base do PIS entra no "Copiar tudo"');
const f3 = await forn('11444777000161', 'GAMA');
await bom('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f3.ID, dados: { IMPOSTO_ID: id('CSRF'), ALIQUOTA: '0,0465', TIPO_BASE: 'BRUTO' } });
const nota3 = (await bom('notas.criar', { dados: { ...dados('9', '1000,00'), FORNECEDOR_ID: f3.ID } })).registro;
const rot3 = (await bom('notas.mv', { ID: nota3.ID })).campos.map(c => c.rotulo);
assert.ok(!rot3.some(r => /PIS|COFINS|CSLL|CSRF/.test(r)), rot3.join(' | '));
ok('tela do MV: bases do PIS (9.500,00), da COFINS (9.500,00) e da CSLL (10.000,00) depois da base do ISS; nota só com CSRF fica como antes');

console.log(`\n${n} verificações ok`);
await sql.end();
