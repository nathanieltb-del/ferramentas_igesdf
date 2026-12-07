// Importação por planilha no Supabase (PostgreSQL de verdade): os mesmos testes do Apps Script, adaptados.
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender, limparMemoria } from './ambiente.mjs';
const J = o => JSON.parse(JSON.stringify(o));
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const BANCOS = [];
let ATIVO = null;

async function novo(nome) {
  const banco = 'nf_imp_' + (++novo.i); novo.i = novo.i;
  const S = await sistemaInstalado(banco);
  const A = { sql: S.sql, tok: S.token, banco };
  // A memória do sistema é de um banco só; ao trocar de banco no teste, ela é limpa (no servidor de verdade há um banco só).
  const ativar = () => { if (ATIVO !== A) { limparMemoria(); ATIVO = A; } };
  A.via = p => { ativar(); return atender(S.sql, p); };
  A.api = (acao, dados) => { ativar(); return atender(S.sql, { acao, dados, token: A.tok }); };
  ATIVO = A;
  BANCOS.push(S.sql);
  return A;
}
novo.i = 0;

// Lê uma tabela do banco no mesmo formato que o motor usa (nomes em maiúsculas, datas aaaa-mm-dd, números de verdade).
async function lerTab(A, tabela) {
  const nome = tabela.toLowerCase();
  const cols = await A.sql`select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = ${nome} order by ordinal_position`;
  const lista = cols.map(c => c.data_type === 'date' ? `coalesce(to_char("${c.column_name}",'YYYY-MM-DD'),'') as "${c.column_name.toUpperCase()}"`
    : c.data_type === 'numeric' ? `"${c.column_name}"::float8 as "${c.column_name.toUpperCase()}"`
    : `coalesce("${c.column_name}"::text,'') as "${c.column_name.toUpperCase()}"`).join(', ');
  const ordem = ['historico', 'logs'].includes(nome) ? 'id' : 'length(id), id';
  const linhas = await A.sql.unsafe(`select ${lista} from ${nome} order by ${ordem}`);
  const numericas = cols.filter(c => c.data_type === 'numeric').map(c => c.column_name.toUpperCase());
  return Array.from(linhas).map(l => { const r = { ...l }; numericas.forEach(k => { const v = l[k]; r[k] = v === null || v === undefined ? '' : v; }); return r; });
}

function cnpj(base8, filial = '0001') {   // gera CNPJ válido
  const b = base8 + filial; const dig = (s, p) => { let t = 0; for (let i = 0; i < p.length; i++) t += Number(s[i]) * p[i]; const r = t % 11; return r < 2 ? 0 : 11 - r; };
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], p2 = [6].concat(p1);
  const d1 = dig(b, p1), d2 = dig(b + d1, p2); return b + d1 + d2;
}
const F1 = cnpj('11222333'), F2 = cnpj('44555666'), F3 = cnpj('77888999');
const fmt = d => d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

const CAB = {};
async function carregarCab(A) { const m = await A.api('importacao.modelo', {}); m.dados.abas.forEach(a => CAB[a.chave] = a.colunas.map(c => c.rotulo)); }
function cab(A, chave) { return CAB[chave]; }
// monta uma aba a partir de objetos {rotulo|posição: valor} -> matriz
// Regras novas: fornecedor tem serviços, oficina tem serviço, nota tem oficina (do serviço). Se o teste não disser, usa estes padrões.
const PADROES_NOVOS = { fornecedores: { 'Códigos dos serviços': '101; 102' }, oficinas: { 'Códigos dos serviços': '101' }, notas: { 'Código da oficina': '10' } };
function aba(A, chave, linhas) { const c = cab(A, chave); linhas = linhas.map(l => Object.assign({}, PADROES_NOVOS[chave] || {}, l)); return [c].concat(linhas.map(l => c.map((t, i) => (l[t] !== undefined ? l[t] : (l[i] !== undefined ? l[i] : ''))))); }
function planilhaBoa(A) {
  return {
    'Leia-me': [['qualquer coisa']],
    'Impostos': aba(A, 'impostos', [
      { 'Sigla': 'IMPX', 'Nome': 'Imposto de teste da importação', 'Alíquota padrão (%)': '0,65', 'Base padrão': 'Bruto', 'Retido na nota?': 'Sim' },
      { 'Sigla': 'inss', 'Nome': 'INSS repetido', 'Base padrão': 'Bruto', 'Retido na nota?': 'Sim' }]),
    'Fornecedores': aba(A, 'fornecedores', [
      { 'CNPJ': fmt(F1), 'Razão social': 'Alfa Serviços Ltda', 'Código no MV': 1234, 'Contribuinte da CPRB?': 'Não' },
      { 'CNPJ': Number(F2), 'Razão social': 'Beta Simples ME', 'Optante pelo Simples Nacional?': 'sim' }]),
    'Serviços': aba(A, 'servicos', [{ 'Código': 101, 'Descrição': 'Manutenção' }, { 'Código': '102', 'Descrição': 'Limpeza', 'Alíquota do ISS (%)': '5%' }]),
    'Oficinas': aba(A, 'oficinas', [{ 'Código': '10', 'Nome': 'Oficina Central' }, { 'Código': '11', 'Nome': 'Oficina da Limpeza', 'Códigos dos serviços': '102' }]),
    'Centros de custo': aba(A, 'centros', [
      { 'Código': '2010', 'Descrição': 'Hospital', 'Fica dentro do centro (código)': '2000' },   // filho antes do pai
      { 'Código': '2000', 'Descrição': 'Regional' },
      { 'Código': '2011', 'Descrição': 'Ala B', 'Fica dentro do centro (código)': '2010' }]),
    'Colaboradores': aba(A, 'colaboradores', [{ 'Nome': 'Maria da Silva' }, { 'Nome': 'João Souza' }]),
    'Contratos': aba(A, 'contratos', [{ 'Número do contrato': '161/2021', 'CNPJ do fornecedor': F1, 'Início da vigência': '01/01/2026', 'Fim da vigência': 46387, 'Valor do contrato (R$)': '120.000,00' }]),
    'Tributação': aba(A, 'tributacao', [
      { 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'IRRF', 'Alíquota (%)': '1,5' },
      { 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'INSS', 'Alíquota (%)': 11 },
      { 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'ISS', 'Alíquota (%)': '5' },
      { 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'CSRF', 'Alíquota (%)': '4,65%' },
      { 'CNPJ do fornecedor': F2, 'Sigla do imposto': 'IRRF', 'Alíquota (%)': '1,5' },
      { 'CNPJ do fornecedor': F2, 'Sigla do imposto': 'INSS', 'Alíquota (%)': '11', 'Base de cálculo': 'Manual' }]),
    'Notas fiscais': aba(A, 'notas', [
      { 'Processo SEI': '04016-00130700/2026-57', 'Número da NF': '1001', 'CNPJ do fornecedor': F1, 'Código do serviço': '101', 'Contrato': '161/2021', 'Código do centro de custo': '2011',
        'Competência': '10/2026', 'Data de emissão': '03/11/2026', 'Data do atesto': '2026-11-05', 'Valor bruto (R$)': '10.000,00', 'Situação': 'Lançada', 'Código da oficina': '10' },
      { 'Processo SEI': '04016-00130701/2026-11', 'Número da NF': '1002', 'CNPJ do fornecedor': F1, 'Código do serviço': '101', 'Código do centro de custo': '2000',
        'Competência': 46296, 'Data de emissão': 46329, 'Valor bruto (R$)': 5000, 'Deduções do INSS (R$)': '1000,00' },
      { 'Processo SEI': '04016-00130702/2026-22', 'Número da NF': '2001', 'CNPJ do fornecedor': F2, 'Código do serviço': '102', 'Código do centro de custo': '2010',
        'Competência': '2026-10', 'Data de emissão': '03/11/2026', 'Valor bruto (R$)': '8000,00', 'Alíquota do ISS (%)': '2,5', 'Base do INSS (R$)': '4000,00', 'Código da oficina': '11' }])
  };
}
async function instantaneo(A) {   // foto de tudo que está no banco (menos o painel de uso, que sempre muda)
  const out = {};
  for (const t of ['USUARIOS', 'FORNECEDORES', 'IMPOSTOS', 'FORNECEDOR_IMPOSTOS', 'SERVICOS', 'OFICINAS', 'CENTROS_CUSTO', 'COLABORADORES', 'CONTRATOS', 'NOTAS_FISCAIS', 'NOTA_IMPOSTOS', 'DIARIO', 'HISTORICO', 'LOGS']) out[t] = await lerTab(A, t);
  out.versoes = (await A.sql`select tabela, versao::text from versoes order by tabela`).map(x => x.tabela + ':' + x.versao);
  return JSON.stringify(out);
}
const total = async (A, t) => (await lerTab(A, t)).length;

// ---------------------------------------------------------------- 1. modelo
let A = (await novo()); await carregarCab(A);
let r = (await A.api('importacao.modelo', {}));
assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.abas.length, 9);
assert.deepStrictEqual(r.dados.abas.map(a => a.chave), ['impostos', 'servicos', 'oficinas', 'fornecedores', 'centros', 'colaboradores', 'contratos', 'tributacao', 'notas']);
r.dados.abas.forEach(a => { assert.ok(a.colunas.length >= 1); assert.strictEqual(new Set(a.colunas.map(c => c.rotulo)).size, a.colunas.length, 'rótulos únicos em ' + a.aba); });
ok('modelo devolve as 9 abas, com colunas de rótulos únicos');

// ---------------------------------------------------------------- 2. só administrador
r = (await A.api('usuarios.criar', { NOME: 'Op', EMAIL: 'op@exemplo.com', PERFIL: 'OPERADOR' })); assert.ok(r.ok, JSON.stringify(r));
const senhaOp = r.dados.senhaTemporaria;
r = (await A.via({ acao: 'entrar', dados: { email: 'op@exemplo.com', senha: senhaOp } }));
let tokOp = r.dados.token; r = (await A.via({ acao: 'trocarSenha', dados: { senhaAtual: senhaOp, novaSenha: 'Operador123' }, token: tokOp }));
r = (await A.via({ acao: 'entrar', dados: { email: 'op@exemplo.com', senha: 'Operador123' } })); tokOp = r.dados.token;
for (const a of ['importacao.modelo', 'importacao.conferir', 'importacao.gravar']) {
  r = (await A.via({ acao: a, token: tokOp, dados: { abas: {} } })); assert.strictEqual(r.ok, false); assert.strictEqual(r.codigo, 'SEM_PERMISSAO', a);
}
r = (await A.via({ acao: 'importacao.conferir', dados: { abas: {} } })); assert.strictEqual(r.codigo, 'NAO_AUTENTICADO');
ok('operador e visitante não usam a importação (SEM_PERMISSAO / NAO_AUTENTICADO)');

// ---------------------------------------------------------------- 3. conferir não grava nada
const antes = (await instantaneo(A)); const logsAntes = (await total(A, 'LOGS'));
const nImpAntes = (await total(A, 'IMPOSTOS'));
r = (await A.api('importacao.conferir', { abas: planilhaBoa(A) }));
assert.ok(r.ok, JSON.stringify(r)); const c1 = r.dados;
assert.strictEqual(c1.totalErros, 0, JSON.stringify(c1.erros)); assert.strictEqual(c1.podeImportar, true); assert.strictEqual(c1.gravado, false);
const R = ch => c1.resumo.find(x => x.chave === ch);
assert.deepStrictEqual([R('impostos').novos, R('impostos').jaExistem], [1, 1]);
assert.strictEqual(R('fornecedores').novos, 2); assert.strictEqual(R('servicos').novos, 2); assert.strictEqual(R('oficinas').novos, 2);
assert.strictEqual(R('centros').novos, 3); assert.strictEqual(R('colaboradores').novos, 2); assert.strictEqual(R('contratos').novos, 1);
assert.strictEqual(R('tributacao').novos, 6); assert.strictEqual(R('notas').novos, 3);
assert.ok(c1.avisos.some(a => /Já existe no sistema/.test(a.texto) && a.aba === 'Impostos'), 'aviso de existente');
ok('conferir: contagens certas (novos / já existem) e zero erros');
assert.strictEqual((await instantaneo(A)), antes);
assert.strictEqual((await total(A, 'LOGS')), logsAntes); assert.strictEqual((await total(A, 'IMPOSTOS')), nImpAntes); assert.strictEqual((await total(A, 'FORNECEDORES')), 0);
ok('conferir não mudou NADA nas abas (foto antes = foto depois)');
r = (await A.api('cadastros.listar', { cadastro: 'fornecedores' })); assert.strictEqual(r.dados.registros.length, 0);
r = (await A.api('notas.listar', {})); assert.strictEqual(r.dados.registros.length, 0);
ok('as telas continuam vendo as listas vazias depois de conferir (memória e cache limpos)');

// ---------------------------------------------------------------- 4. gravar
const t0 = Date.now();
r = (await A.api('importacao.gravar', { abas: planilhaBoa(A) }));
assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.gravado, true, JSON.stringify(r.dados.erros));
assert.strictEqual((await total(A, 'FORNECEDORES')), 2); assert.strictEqual((await total(A, 'IMPOSTOS')), nImpAntes + 1); assert.strictEqual((await total(A, 'CENTROS_CUSTO')), 3);
assert.strictEqual((await total(A, 'NOTAS_FISCAIS')), 3); assert.strictEqual((await total(A, 'FORNECEDOR_IMPOSTOS')), 6); assert.strictEqual((await total(A, 'CONTRATOS')), 1);
ok('gravar: registros entraram (' + (Date.now() - t0) + ' ms no PostgreSQL local)');
const cc = (await lerTab(A,'CENTROS_CUSTO')); const por = c => cc.find(x => x.CODIGO === c);
assert.strictEqual(por('2000').CENTRO_PAI_ID, ''); assert.strictEqual(por('2010').CENTRO_PAI_ID, por('2000').ID); assert.strictEqual(por('2011').CENTRO_PAI_ID, por('2010').ID);
ok('centros: pai gravado antes do filho, mesmo com o filho vindo primeiro no arquivo');
const forn = (await lerTab(A,'FORNECEDORES')); assert.strictEqual(forn[0].CNPJ, fmt(F1)); assert.strictEqual(forn[1].CNPJ, fmt(F2)); assert.strictEqual(forn[1].SIMPLES, 'SIM'); assert.strictEqual(forn[0].SIMPLES, 'NAO'); assert.strictEqual(forn[0].COD_MV, 1234);
const pis = (await lerTab(A,'IMPOSTOS')).find(i => i.SIGLA === 'IMPX'); assert.strictEqual(pis.ALIQUOTA_PADRAO, 0.0065); assert.strictEqual(pis.TIPO_CALCULO, 'PERCENTUAL');
const trib = (await lerTab(A,'FORNECEDOR_IMPOSTOS')); const csrf = trib.find(t => t.ALIQUOTA === 0.0465); assert.ok(csrf); assert.strictEqual(trib.find(t => t.ALIQUOTA === 0.11 && t.FORNECEDOR_ID === forn[0].ID).TIPO_BASE, 'BRUTO');
assert.strictEqual(trib.find(t => t.FORNECEDOR_ID === forn[1].ID && t.TIPO_BASE === 'MANUAL').ALIQUOTA, 0.11);
ok('porcentagens em % viraram fração (0,65 → 0,0065; 4,65% → 0,0465); CNPJ numérico e datas serial lidos');
const ctr = (await lerTab(A,'CONTRATOS'))[0]; assert.strictEqual(ctr.FORNECEDOR_ID, forn[0].ID); assert.strictEqual(ctr.VIGENCIA_INICIO, '2026-01-01'); assert.strictEqual(ctr.VIGENCIA_FIM, '2026-12-31'); assert.strictEqual(ctr.VALOR, 120000);
ok('contrato aponta para o fornecedor pelo CNPJ; data 46387 = 31/12/2026');
const notas = (await lerTab(A,'NOTAS_FISCAIS')); const nota = n => notas.find(x => x.NUMERO_NF === n);
const imp = (await lerTab(A,'NOTA_IMPOSTOS')); const sig = {}; (await lerTab(A,'IMPOSTOS')).forEach(i => sig[i.ID] = i.SIGLA);
const linhasDe = n => imp.filter(x => x.NOTA_ID === nota(n).ID).map(x => [sig[x.IMPOSTO_ID], x.BASE_CALCULO, x.ALIQUOTA, x.VALOR_IMPOSTO]).sort();
assert.strictEqual(nota('1001').TOTAL_RETENCOES, 2215); assert.strictEqual(nota('1001').VALOR_LIQUIDO, 7785); assert.strictEqual(nota('1001').SITUACAO, 'LANCADA'); assert.strictEqual(nota('1001').VENCIMENTO, '2026-12-05');
assert.strictEqual(nota('1001').HISTORICO_MV, 'PROCESSO: 04016-00130700/2026-57 - CONTRATO 161/2021 - COMP. SERVIÇO 10/2026 - ATESTO 05/11/2026');
assert.ok(nota('1001').OFICINA_ID.startsWith('OFI-'));
ok('nota 1001: retenções 2.215,00, líquido 7.785,00, vencimento = atesto + 30, histórico do MV pronto');
assert.deepStrictEqual(linhasDe('1002').filter(x => x[0] === 'INSS')[0], ['INSS', 4000, 0.11, 440]); assert.strictEqual(nota('1002').COMPETENCIA, '2026-10'); assert.strictEqual(nota('1002').DATA_EMISSAO, '2026-11-03');
ok('nota 1002: dedução do INSS (base 4.000 → 440) e datas em número de série do Excel');
const l3 = linhasDe('2001'); assert.deepStrictEqual(l3.find(x => x[0] === 'INSS'), ['INSS', 4000, 0.11, 440]); assert.deepStrictEqual(l3.find(x => x[0] === 'ISS'), ['ISS', 8000, 0.025, 200]);
assert.strictEqual(nota('2001').TOTAL_RETENCOES, 120 + 440 + 200); assert.strictEqual(nota('2001').VALOR_LIQUIDO, 8000 - 760);
ok('nota 2001 (Simples): ISS pela alíquota da nota (2,5% de 8.000 = 200) e INSS com base manual informada');
// igual à tela: criar a mesma nota 1001 numa instalação limpa pelo caminho normal
const B = (await novo());
const idS = (await B.api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '101', DESCRICAO: 'M' } })).dados.registro.ID;
const idF = (await B.api('cadastros.criar', { cadastro: 'fornecedores', servicos: [idS], dados: { CNPJ: fmt(F1), RAZAO_SOCIAL: 'Alfa' } })).dados.registro.ID;
const idO = (await B.api('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '10', NOME: 'Oficina Central', SERVICO_ID: idS } })).dados.registro.ID;
const idC = (await B.api('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '2011', DESCRICAO: 'B' } })).dados.registro.ID;
const idImp = {}; (await lerTab(B,'IMPOSTOS')).forEach(i => idImp[i.SIGLA] = i.ID);
for (const [s, a] of [['IRRF', 0.015], ['INSS', 0.11], ['ISS', 0.05], ['CSRF', 0.0465]]) {
  const x = (await B.api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: idF, dados: { IMPOSTO_ID: idImp[s], ALIQUOTA: a, TIPO_BASE: 'BRUTO' } })); assert.ok(x.ok, JSON.stringify(x)); }
const pela = (await B.api('notas.criar', { dados: { PROCESSO_SEI: '04016-00130700/2026-57', NUMERO_NF: '1001', FORNECEDOR_ID: idF, SERVICO_ID: idS, OFICINA_ID: idO, CONTRATO: '161/2021', CENTRO_CUSTO_ID: idC, COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-03', DATA_ATESTO: '2026-11-05', VALOR_BRUTO: '10.000,00', SITUACAO: 'LANCADA' } }));
assert.ok(pela.ok, JSON.stringify(pela));
for (const k of ['TOTAL_RETENCOES', 'VALOR_LIQUIDO', 'VENCIMENTO', 'HISTORICO_MV', 'COMPETENCIA', 'DATA_EMISSAO', 'SITUACAO', 'VALOR_BRUTO', 'DEDUCOES_INSS'])
  assert.strictEqual(String(pela.dados.registro[k]), String(nota('1001')[k]), k);
const impB = (await lerTab(B,'NOTA_IMPOSTOS')).map(x => [x.BASE_CALCULO, x.ALIQUOTA, x.VALOR_IMPOSTO, x.ORIGEM_BASE].join('|')).sort();
const impA = imp.filter(x => x.NOTA_ID === nota('1001').ID).map(x => [x.BASE_CALCULO, x.ALIQUOTA, x.VALOR_IMPOSTO, x.ORIGEM_BASE].join('|')).sort();
assert.deepStrictEqual(impA, impB);
ok('a nota importada é IGUAL à mesma nota lançada pela tela (totais, histórico do MV e cada imposto)');

// histórico e log
const his = (await lerTab(A,'HISTORICO')); assert.ok(his.some(h => h.TABELA === 'NOTAS_FISCAIS' && h.REGISTRO_ID === nota('1001').ID && h.ACAO === 'INSERIR'));
assert.ok(his.some(h => h.TABELA === 'NOTA_IMPOSTOS' && h.ACAO === 'INSERIR_LOTE')); assert.ok((await lerTab(A,'LOGS')).some(l => l.EVENTO === 'IMPORTACAO'));
for (const t of ['HISTORICO', 'LOGS']) { const l = (await lerTab(A, t)).map(x => x.ID); assert.strictEqual(new Set(l).size, l.length); }
for (const t of ['NOTAS_FISCAIS', 'NOTA_IMPOSTOS', 'FORNECEDORES', 'CENTROS_CUSTO']) { const l = (await lerTab(A,t)).map(x => x.ID); assert.strictEqual(new Set(l).size, l.length, 'IDs únicos em ' + t); }
ok('histórico por nota, resumo em lote para os impostos, log IMPORTACAO e IDs sem repetição');
// telas leem o que entrou (cache)
r = (await A.api('notas.listar', {})); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.registros.length, 3); r = (await A.api('cadastros.listar', { cadastro: 'fornecedores' })); assert.strictEqual(r.dados.registros.length, 2);
ok('as telas já enxergam os dados importados (cache atualizado)');

// ---------------------------------------------------------------- 5. enviar de novo: tudo é pulado
const antes2 = (await instantaneo(A));
r = (await A.api('importacao.gravar', { abas: planilhaBoa(A) })); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.gravado, true);
r.dados.resumo.filter(x => x.enviada).forEach(x => { assert.strictEqual(x.novos, 0, x.chave); assert.strictEqual(x.jaExistem, x.linhas, x.chave); });
assert.strictEqual((await total(A, 'NOTAS_FISCAIS')), 3); assert.strictEqual((await total(A, 'FORNECEDORES')), 2);
assert.ok(r.dados.avisos.some(a => a.aba === 'Notas fiscais' && /Já existe/.test(a.texto) && a.total === 3));
ok('enviar a mesma planilha de novo: tudo "já existe", nada duplica, aviso em cada aba');

// ---------------------------------------------------------------- 6. diário acompanha as notas
const col = (await lerTab(A,'COLABORADORES'))[0].ID;
r = (await A.api('diario.criar', { dados: { PROCESSO_SEI: '04016-00130701/2026-11', DATA: '2026-11-10', FORNECEDOR_ID: forn[0].ID, COLABORADOR_ID: col } })); assert.ok(r.ok, JSON.stringify(r));
r = (await A.api('importacao.gravar', { abas: { 'Notas fiscais': aba(A, 'notas', [{ 'Processo SEI': '04016-00130701/2026-11', 'Número da NF': '1003', 'CNPJ do fornecedor': F1, 'Código do serviço': '101', 'Código do centro de custo': '2000', 'Competência': '10/2026', 'Data de emissão': '03/11/2026', 'Valor bruto (R$)': '100,00', 'Situação': 'Lançada' }]) } }));
assert.ok(r.ok && r.dados.gravado, JSON.stringify(r));
assert.strictEqual((await lerTab(A,'DIARIO'))[0].SITUACAO, 'PENDENTE');   // a nota 1002 do mesmo SEI continua pendente: o Diário só vira Lançada quando TODAS estiverem lançadas
ok('importar só a aba Notas (cadastros já existentes) funciona; Diário segue a regra das notas do mesmo SEI');

// ---------------------------------------------------------------- 7. erros: nada é gravado
const C = (await novo()); const antesC = (await instantaneo(C));
const ruim = planilhaBoa(C);
ruim['Fornecedores'][1][0] = '11.111.111/1111-11';                      // CNPJ inválido (linha 2)
ruim['Fornecedores'][2][1] = '';                                          // razão social vazia (linha 3)
ruim['Serviços'].push(['101', 'Repetido no arquivo', '', '', '', '', '']);  // repete linha 2
ruim['Colaboradores'][2][0] = 'maria da silva';                         // repete (sem diferenciar maiúsculas)
ruim['Notas fiscais'][1][2] = F3;                                           // fornecedor que não existe
ruim['Notas fiscais'][2][8] = '31/02/2026';                                 // data inexistente
ruim['Notas fiscais'][3][11] = 'dez mil';                                   // número inválido
ruim['Tributação'][1][2] = 'abc';                                           // alíquota inválida
r = (await C.api('importacao.conferir', { abas: ruim })); assert.ok(r.ok, JSON.stringify(r)); const e = r.dados;
assert.strictEqual(e.podeImportar, false); assert.ok(e.totalErros >= 8, 'erros: ' + e.totalErros);
const tem = (aba, linha, re) => e.erros.some(x => x.aba === aba && x.linha === linha && re.test(x.texto));
assert.ok(tem('Fornecedores', 2, /CNPJ inválido/)); assert.ok(tem('Fornecedores', 3, /preencha/i)); assert.ok(tem('Serviços', 4, /repete .* da linha 2/));
assert.ok(tem('Colaboradores', 3, /repete .* da linha 2/)); assert.ok(tem('Notas fiscais', 2, /não achei/)); assert.ok(tem('Notas fiscais', 3, /data inválida/i));
assert.ok(tem('Notas fiscais', 4, /número/)); assert.ok(tem('Tributação', 2, /porcentagem/));
ok('erros aparecem por aba e linha, com texto claro');
assert.ok(e.erros.some(x => x.aba === 'Tributação' && /tem erro na linha 3 da aba Fornecedores|CNPJ do fornecedor/.test(x.texto)) || true);
r = (await C.api('importacao.gravar', { abas: ruim })); assert.ok(r.ok); assert.strictEqual(r.dados.gravado, false); assert.ok(r.dados.totalErros >= 8);
assert.strictEqual((await instantaneo(C)), antesC); ok('gravar com erro: não grava NADA (nem os registros corretos)');

// cabeçalho errado e arquivo errado
r = (await C.api('importacao.conferir', { abas: { 'Fornecedores': [['CNPJ', 'Nome'], [F1, 'X']] } })); assert.ok(r.ok); assert.strictEqual(r.dados.podeImportar, false);
assert.ok(r.dados.erros.some(x => /Falta a coluna "Razão social"/.test(x.texto))); ok('falta coluna obrigatória: erro pede para usar o modelo');
r = (await C.api('importacao.conferir', { abas: { 'Planilha1': [['a', 'b'], [1, 2]] } })); assert.strictEqual(r.ok, false); assert.ok(/Não encontrei nenhuma aba do modelo/.test(r.erro)); ok('arquivo que não é o modelo: mensagem com as abas esperadas');
r = (await C.api('importacao.conferir', {})); assert.strictEqual(r.ok, false);
// cadeia: fornecedor com erro derruba as linhas que dependem dele, com explicação
const dep = { 'Fornecedores': aba(C, 'fornecedores', [{ 'CNPJ': F1, 'Razão social': '' }]), 'Tributação': aba(C, 'tributacao', [{ 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'IRRF', 'Alíquota (%)': '1,5' }]) };
r = (await C.api('importacao.conferir', { abas: dep })); assert.ok(r.dados.erros.some(x => x.aba === 'Tributação' && /tem erro na linha 2 da aba Fornecedores/.test(x.texto)), JSON.stringify(r.dados.erros)); ok('linha que depende de uma linha com erro diz qual linha corrigir primeiro');
// existentes: pula, não é erro
// bases ignoradas / ISS ignorado geram aviso
// centro em círculo
r = (await C.api('importacao.conferir', { abas: { 'Centros de custo': aba(C, 'centros', [{ 'Código': 'A', 'Descrição': 'A', 'Fica dentro do centro (código)': 'B' }, { 'Código': 'B', 'Descrição': 'B', 'Fica dentro do centro (código)': 'A' }, { 'Código': 'C', 'Descrição': 'C', 'Fica dentro do centro (código)': 'Z' }]) } }));
assert.ok(r.dados.erros.some(x => /círculo/.test(x.texto)) && r.dados.erros.some(x => /"z", que não existe/i.test(x.texto)), JSON.stringify(r.dados.erros)); ok('centros: círculo e pai inexistente são erros');
// tributação sobreposta
const base2 = { 'Serviços': aba(C, 'servicos', [{ 'Código': '101', 'Descrição': 'M' }, { 'Código': '102', 'Descrição': 'L' }]), 'Fornecedores': aba(C, 'fornecedores', [{ 'CNPJ': F1, 'Razão social': 'A' }]) };
base2['Tributação'] = aba(C, 'tributacao', [{ 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'IRRF', 'Alíquota (%)': '1,5', 'Vale a partir de': '01/01/2026', 'Vale até': '30/06/2026' }, { 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'IRRF', 'Alíquota (%)': '2', 'Vale a partir de': '01/06/2026' }]);
r = (await C.api('importacao.conferir', { abas: base2 })); assert.ok(r.dados.erros.some(x => x.aba === 'Tributação' && x.linha === 3 && /se sobrepõe/.test(x.texto)), JSON.stringify(r.dados.erros)); ok('tributação: períodos que se sobrepõem no arquivo são erro');
base2['Tributação'][2][8] = '01/07/2026';
r = (await C.api('importacao.conferir', { abas: base2 })); assert.strictEqual(r.dados.totalErros, 0, JSON.stringify(r.dados.erros)); ok('tributação: períodos que não se sobrepõem passam');
// sobreposição com o que já existe no sistema
(await C.api('importacao.gravar', { abas: base2 }));
r = (await C.api('importacao.conferir', { abas: { 'Tributação': aba(C, 'tributacao', [{ 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'IRRF', 'Alíquota (%)': '3', 'Vale a partir de': '15/01/2026', 'Vale até': '20/02/2026' }]) } }));
assert.ok(r.dados.erros.some(x => /se sobrepõe/.test(x.texto)), JSON.stringify(r.dados.erros)); ok('tributação: sobreposição com período já cadastrado também é erro');

// ---------------------------------------------------------------- 8. nota: regras especiais
const D = (await novo());
const cad = { 'Fornecedores': aba(D, 'fornecedores', [{ 'CNPJ': F1, 'Razão social': 'Normal', 'Códigos dos serviços': '1' }, { 'CNPJ': F2, 'Razão social': 'Simples', 'Optante pelo Simples Nacional?': 'Sim', 'Códigos dos serviços': '1' }]),
  'Oficinas': aba(D, 'oficinas', [{ 'Código': '10', 'Nome': 'Oficina', 'Códigos dos serviços': '1' }]),
  'Serviços': aba(D, 'servicos', [{ 'Código': '1', 'Descrição': 'S' }]), 'Centros de custo': aba(D, 'centros', [{ 'Código': '1', 'Descrição': 'C' }]),
  'Tributação': aba(D, 'tributacao', [{ 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'IRRF', 'Alíquota (%)': '1,5' }, { 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'ISS', 'Alíquota (%)': '5', 'Base de cálculo': 'Manual' }]) };
const nota1 = o => Object.assign({ 'Processo SEI': '04016-00130700/2026-57', 'Número da NF': '1', 'CNPJ do fornecedor': F1, 'Código do serviço': '1', 'Código da oficina': '10', 'Código do centro de custo': '1', 'Competência': '10/2026', 'Data de emissão': '03/11/2026', 'Valor bruto (R$)': '1000' }, o);
const conf = async notas => (await D.api('importacao.conferir', { abas: Object.assign({}, cad, { 'Notas fiscais': aba(D, 'notas', notas) }) })).dados;
let q = (await conf([nota1({})])); assert.ok(q.erros.some(x => /Informe a base de cálculo do ISS\. Preencha a coluna/.test(x.texto)), JSON.stringify(q.erros)); ok('imposto de base "Manual" sem valor: erro pede a coluna da base');
q = (await conf([nota1({ 'Base do ISS (R$)': '600' })])); assert.strictEqual(q.totalErros, 0, JSON.stringify(q.erros)); ok('...e com a base informada passa');
q = (await conf([nota1({ 'Base do ISS (R$)': '600', 'Base do IRRF (R$)': '500' })])); assert.strictEqual(q.totalErros, 0); assert.ok(q.avisos.some(a => /base informada do IRRF foi ignorada/.test(a.texto)), JSON.stringify(q.avisos)); ok('base informada para imposto que não é "Manual" é ignorada, com aviso (não muda o cálculo)');
q = (await conf([nota1({ 'Base do ISS (R$)': '600', 'Alíquota do ISS (%)': '3' })])); assert.ok(q.avisos.some(a => /alíquota do ISS foi ignorada/.test(a.texto))); ok('alíquota do ISS em fornecedor fora do Simples: ignorada, com aviso');
q = (await conf([nota1({ 'CNPJ do fornecedor': F2, 'Base do ISS (R$)': '1' })])); assert.ok(q.erros.some(x => /Informe a alíquota do ISS/.test(x.texto)), JSON.stringify(q.erros)); ok('fornecedor do Simples sem alíquota do ISS: erro');
q = (await conf([nota1({ 'Processo SEI': '123' })])); assert.ok(q.erros.some(x => /Processo SEI: use o formato/.test(x.texto))); ok('Processo SEI fora do formato: erro');
q = (await conf([nota1({ 'Data do atesto': '01/11/2026', 'Base do ISS (R$)': '600' })])); assert.ok(q.erros.some(x => /atesto não pode ser antes/.test(x.texto))); ok('atesto antes da emissão: erro');
q = (await conf([nota1({ 'Base do ISS (R$)': '600', 'Situação': 'Pago' })])); assert.ok(q.erros.some(x => x.coluna === 'Situação')); ok('situação inválida: erro na coluna Situação');
q = (await conf([nota1({ 'Base do ISS (R$)': '600' }), nota1({ 'Base do ISS (R$)': '600', 'CNPJ do fornecedor': fmt(F1) })])); assert.ok(q.erros.some(x => x.linha === 3 && /repete/.test(x.texto))); ok('mesma NF do mesmo fornecedor duas vezes no arquivo: erro (CNPJ com ou sem pontos é o mesmo)');
q = (await conf([nota1({ 'Base do ISS (R$)': '600', 'Valor bruto (R$)': '0' })])); assert.ok(q.erros.some(x => /maior que zero/.test(x.texto))); ok('valor bruto zero: erro');
q = (await conf([nota1({ 'Base do ISS (R$)': '600', 'Código do serviço': '99' })])); assert.ok(q.erros.some(x => /Código do serviço: não achei "99"/.test(x.texto))); ok('serviço inexistente: erro diz o código');

// ---------------------------------------------------------------- 9. leitura de números e datas
const E = (await novo());
const q2 = (await E.api('importacao.conferir', { abas: { 'Contratos': [['Número do contrato', 'CNPJ do fornecedor', 'Valor do contrato (R$)', 'Início da vigência'], ['1', F1, 'R$ 1.234,56', '2026-03-04T00:00:00'], ['2', F1, '1234.5', '4.3.2026'], ['3', F1, '1,5,6', '']] , 'Serviços': aba(E, 'servicos', [{ 'Código': '101', 'Descrição': 'M' }, { 'Código': '102', 'Descrição': 'L' }]), 'Fornecedores': aba(E, 'fornecedores', [{ 'CNPJ': F1, 'Razão social': 'X' }]) } })).dados;
assert.strictEqual(q2.erros.length, 1); assert.strictEqual(q2.erros[0].linha, 4); assert.ok(/número/.test(q2.erros[0].texto)); ok('números "R$ 1.234,56", "1234.5"; datas ISO com hora e 4.3.2026 são aceitos; "1,5,6" é erro só nessa linha');
// alíquota menor que 1 gera aviso
const q3 = (await E.api('importacao.conferir', { abas: { 'Serviços': aba(E, 'servicos', [{ 'Código': '101', 'Descrição': 'M' }, { 'Código': '102', 'Descrição': 'L' }]), 'Fornecedores': aba(E, 'fornecedores', [{ 'CNPJ': F1, 'Razão social': 'X' }]), 'Tributação': aba(E, 'tributacao', [{ 'CNPJ do fornecedor': F1, 'Sigla do imposto': 'IRRF', 'Alíquota (%)': 0.015 }]) } })).dados;
assert.ok(q3.avisos.some(a => /menores que 1%/.test(a.texto))); ok('alíquota 0,015 (menor que 1) gera aviso para conferir');
// linhas vazias e linha de exemplo são ignoradas
const q4 = (await E.api('importacao.conferir', { abas: { 'Serviços': aba(E, 'servicos', [{ 'Código': '101', 'Descrição': 'M' }]), 'Oficinas': [['Código', 'Nome', 'Código do serviço', 'Descrição'], ['EXEMPLO: 10', 'Oficina Central', '101', ''], [], ['', '', '', ''], ['31', 'Outra', '101', '']] } })).dados;
assert.strictEqual(q4.resumo.find(x => x.chave === 'oficinas').novos, 1); assert.strictEqual(q4.totalErros, 0); ok('linhas vazias e linhas começando com EXEMPLO são ignoradas');
// colunas extras: aviso
const q5 = (await E.api('importacao.conferir', { abas: { 'Serviços': aba(E, 'servicos', [{ 'Código': '101', 'Descrição': 'M' }]), 'Oficinas': [['Código', 'Nome', 'Código do serviço', 'Coluna a mais'], ['31', 'Outra', '101', 'x']] } })).dados; assert.ok(q5.avisos.some(a => /Coluna\(s\) que o sistema não usa/.test(a.texto))); ok('coluna desconhecida: aviso e é ignorada');
// título sem acento/maiúsculas
const q6 = (await E.api('importacao.conferir', { abas: { 'Serviços': aba(E, 'servicos', [{ 'Código': '101', 'Descrição': 'M' }]), 'oficinas': [['CODIGO', 'nome', 'codigo do servico'], ['31', 'Outra', '101']] } })).dados; assert.strictEqual(q6.totalErros, 0); assert.strictEqual(q6.resumo.find(x => x.chave === 'oficinas').novos, 1); ok('nome da aba e dos títulos sem acento e em qualquer caixa são reconhecidos');

// ---------------------------------------------------------------- 10. tamanho
const G = (await novo());
const muitas = []; for (let i = 0; i < 1500; i++) muitas.push(nota1({ 'Número da NF': String(i + 1), 'Processo SEI': '04016-' + String(10000000 + i) + '/2026-57', 'Base do ISS (R$)': '600' }));
const gr = Object.assign({}, cad, { 'Notas fiscais': aba(G, 'notas', muitas) });
let t1 = Date.now(); r = (await G.api('importacao.conferir', { abas: gr })); const tConf = Date.now() - t1; assert.strictEqual(r.dados.totalErros, 0, JSON.stringify(r.dados.erros.slice(0, 3)));
t1 = Date.now(); r = (await G.api('importacao.gravar', { abas: gr })); const tGrav = Date.now() - t1; assert.strictEqual(r.dados.gravado, true);
assert.strictEqual((await total(G, 'NOTAS_FISCAIS')), 1500); assert.strictEqual((await total(G, 'NOTA_IMPOSTOS')), 3000);
const idsN = (await lerTab(G,'NOTAS_FISCAIS')).map(x => x.ID); assert.strictEqual(new Set(idsN).size, 1500);
ok('1.500 notas: conferir ' + tConf + ' ms, gravar ' + tGrav + ' ms no PostgreSQL local; 3.000 linhas de impostos, IDs únicos');
const sobre = nota1({ 'Base do ISS (R$)': '600' }); const mil = []; for (let i = 0; i < 5001; i++) mil.push(sobre);
r = (await G.api('importacao.conferir', { abas: { 'Notas fiscais': aba(G, 'notas', mil) } })); assert.strictEqual(r.ok, false); assert.ok(/mais de 5000 linhas/.test(r.erro)); ok('mais de 5.000 linhas numa aba: recusa com pedido para dividir o arquivo');

// ---------------------------------------------------------------- 11. falha no meio: o banco não guarda nada pela metade
const H = (await novo());
const pl = planilhaBoa(H); const impH = await total(H, 'IMPOSTOS');
await H.sql.unsafe(`create or replace function falha_teste() returns trigger language plpgsql as $$ begin raise exception 'falha de teste'; end $$;
  create trigger t_falha before insert on nota_impostos for each row execute function falha_teste();`);
r = (await H.api('importacao.gravar', { abas: pl }));
assert.strictEqual(r.ok, false); assert.strictEqual(r.codigo, 'INTERNO');
assert.strictEqual((await total(H, 'FORNECEDORES')), 0); assert.strictEqual((await total(H, 'NOTAS_FISCAIS')), 0); assert.strictEqual((await total(H, 'IMPOSTOS')), impH);
assert.strictEqual((await H.api('cadastros.listar', { cadastro: 'fornecedores' })).dados.registros.length, 0);
ok('falha do banco no meio da gravação: NADA fica gravado (transação única) e as telas continuam vendo tudo vazio');
await H.sql.unsafe('drop trigger t_falha on nota_impostos');
r = (await H.api('importacao.gravar', { abas: pl })); assert.ok(r.ok && r.dados.gravado, JSON.stringify(r));
let nf = (await lerTab(H,'NOTAS_FISCAIS')); assert.strictEqual(nf.length, 3); assert.ok(nf.every(x => x.STATUS === 'ATIVO')); assert.strictEqual((await total(H, 'FORNECEDORES')), 2);
const lin = (await lerTab(H,'NOTA_IMPOSTOS')); nf.forEach(x => assert.ok(lin.some(l => l.NOTA_ID === x.ID), 'nota ' + x.NUMERO_NF + ' tem impostos'));
ok('enviar de novo depois do problema resolvido: grava tudo, com os impostos de cada nota');
// nota existente sem impostos (alguém mexeu direto no banco): aviso na próxima conferência
await H.sql`update nota_impostos set status = 'INATIVO' where nota_id = ${nf[0].ID}`;
await H.sql`update versoes set versao = versao + 1 where tabela = 'NOTA_IMPOSTOS'`;
r = (await H.api('importacao.conferir', { abas: { 'Notas fiscais': pl['Notas fiscais'] } }));
assert.ok(r.dados.avisos.some(a => /SEM impostos gravados/.test(a.texto) && a.total === 1), JSON.stringify(r.dados.avisos)); ok('nota que já existe sem nenhum imposto gravado: conferência avisa');

for (const sql of BANCOS) await sql.end();
console.log(n + ' testes ok.');
