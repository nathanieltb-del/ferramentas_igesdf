// v2.4: CNPJ repetido só alerta (cadastro e importação); NF obrigatória em cada linha do rateio; situação por linha; MV com líquido e CPRB.
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender } from './ambiente.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await sistemaInstalado('nf_t18');
const { sql } = S;
const api = (acao, dados, extra) => atender(sql, { acao, dados, token: S.token, ...(extra || {}) });
const bom = async (acao, dados, extra) => { const r = await api(acao, dados, extra); assert.ok(r.ok, acao + ' ' + JSON.stringify(r).slice(0, 400)); return r.dados; };
const srv = (await bom('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '101', DESCRICAO: 'S' } })).registro;
const ctr = (await bom('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '1', DESCRICAO: 'C' } })).registro;
const ofi = (await bom('cadastros.criar', { cadastro: 'oficinas', servicos: [srv.ID], dados: { CODIGO: '10', NOME: 'O' } })).registro;
const f1 = (await bom('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'ALFA SERVICOS LTDA', COD_MV: '77', CPRB: 'SIM' } })).registro;
const imps = (await bom('cadastros.listar', { cadastro: 'impostos' })).registros;
await bom('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f1.ID, dados: { IMPOSTO_ID: imps.find(i => i.SIGLA === 'ISS').ID, ALIQUOTA: '0,05', TIPO_BASE: 'BRUTO' } });
const col = {}; for (const nome of ['Ana', 'Bruno', 'Gil']) col[nome] = (await bom('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: nome } })).registro;
const presentes = Object.values(col).map(c => c.ID);
const sei = k => '04016-00130700/2026-' + String(k).padStart(2, '0');
const DATA = '2026-12-01';
const nota = (k, nf, bruto = '1000,00') => ({ dados: { PROCESSO_SEI: sei(k), NUMERO_NF: nf, FORNECEDOR_ID: f1.ID, SERVICO_ID: srv.ID, OFICINA_ID: ofi.ID, CENTRO_CUSTO_ID: ctr.ID, COMPETENCIA: '2026-11', DATA_EMISSAO: '2026-11-20', VALOR_BRUTO: bruto, VENCIMENTO: '2026-12-20' } });

// ---------- 1. CNPJ repetido na importação
{
  const m = await bom('importacao.modelo', {});
  const cab = ch => m.abas.find(a => a.chave === ch).colunas.map(c => c.rotulo);
  const nomeAba = ch => m.abas.find(a => a.chave === ch).aba;
  const linha = (ch, obj) => cab(ch).map(t => obj[t] !== undefined ? obj[t] : '');
  const aba = (ch, linhas) => [cab(ch)].concat(linhas.map(o => linha(ch, o)));
  const planilha = (linhas) => ({ [nomeAba('fornecedores')]: aba('fornecedores', linhas) });
  const base = { 'Códigos dos serviços': '101' };
  let r = await bom('importacao.conferir', { abas: planilha([
    { ...base, 'CNPJ': '03.232.670/0001-21', 'Razão social': 'Beta Matriz Ltda' },
    { ...base, 'CNPJ': '03.232.670/0001-21', 'Razão social': 'Beta Filial Ltda' },
    { ...base, 'CNPJ': '11.222.333/0001-81', 'Razão social': 'Outro Nome Para o Alfa' }]) });
  assert.strictEqual(r.totalErros, 0, JSON.stringify(r.erros));
  assert.strictEqual(r.resumo.find(x => x.chave === 'fornecedores').novos, 3);
  const avisos = r.avisos.map(a => a.texto).join(' | ');
  assert.ok(/já está no cadastro "Beta Matriz Ltda"/.test(avisos), avisos); assert.ok(/já está no cadastro "ALFA SERVICOS LTDA"/.test(avisos), avisos);
  ok('importação: mesmo CNPJ com nomes diferentes entra (3 novos), com aviso dizendo qual cadastro já usa o CNPJ');
  r = await bom('importacao.gravar', { abas: planilha([
    { ...base, 'CNPJ': '03.232.670/0001-21', 'Razão social': 'Beta Matriz Ltda' }, { ...base, 'CNPJ': '03.232.670/0001-21', 'Razão social': 'Beta Filial Ltda' }]) });
  assert.strictEqual(r.gravado, true, JSON.stringify(r.erros));
  assert.strictEqual((await sql`select count(*)::int n from fornecedores where cnpj = '03.232.670/0001-21'`)[0].n, 2);
  ok('importação grava os dois cadastros do mesmo CNPJ');
  r = await bom('importacao.conferir', { abas: planilha([
    { ...base, 'CNPJ': '03.232.670/0001-21', 'Razão social': 'beta  filial ltda' }, { ...base, 'CNPJ': '03.232.670/0001-21', 'Razão social': 'Beta Matriz Ltda' }, { ...base, 'CNPJ': '03.232.670/0001-21', 'Razão social': 'Beta Terceira' }]) });
  assert.strictEqual(r.resumo.find(x => x.chave === 'fornecedores').jaExistem, 2); assert.strictEqual(r.resumo.find(x => x.chave === 'fornecedores').novos, 1);
  ok('importar de novo: o mesmo CNPJ + mesmo nome (mesmo com maiúsculas e espaços diferentes) conta como "já existe"; nome novo entra');
  r = await bom('importacao.conferir', { abas: planilha([
    { ...base, 'CNPJ': '11.444.777/0001-61', 'Razão social': 'Igual' }, { ...base, 'CNPJ': '11.444.777/0001-61', 'Razão social': ' IGUAL ' }]) });
  assert.ok(r.totalErros >= 1 && /repete/.test(JSON.stringify(r.erros)), 'mesmo CNPJ e mesmo nome na mesma planilha continua sendo repetição: ' + JSON.stringify(r.erros));
  ok('na mesma planilha, CNPJ + nome iguais continua sendo linha repetida (erro)');
  // vínculo por CNPJ que tem dois cadastros ativos: erro claro com os nomes
  const t = m.abas.find(a => a.chave === 'tributacao');
  const rr = await bom('importacao.conferir', { abas: { [t.aba]: aba('tributacao', [{ 'CNPJ do fornecedor': '03.232.670/0001-21', 'Sigla do imposto': 'ISS', 'Alíquota (%)': '5' }]) } });
  assert.ok(rr.totalErros >= 1 && /mais de um cadastro ativo/.test(JSON.stringify(rr.erros)) && /Beta Matriz Ltda; Beta Filial Ltda|Beta Filial Ltda; Beta Matriz Ltda/.test(JSON.stringify(rr.erros)), JSON.stringify(rr.erros));
  ok('vínculo por CNPJ com dois cadastros ativos: erro claro, citando os dois nomes');
}

// ---------- 2. NF obrigatória no rateio
const criar = (k, extra) => api('diario.criar', { dados: { PROCESSO_SEI: sei(k), DATA, FORNECEDOR_ID: f1.ID }, presentes, ...extra });
const contar = async k => (await sql`select count(*)::int n from diario where processo_sei = ${sei(k)}`)[0].n;
{
  const falha = async (extra, trecho) => { const r = await criar(20, extra); assert.strictEqual(r.ok, false, JSON.stringify(extra)); assert.ok(r.erro.includes(trecho), r.erro); assert.strictEqual(await contar(20), 0); };
  await falha({ rateio: true, repeticoes: 3 }, 'número da NF de cada');
  await falha({ rateio: true, repeticoes: 3, numerosNf: ['1', '2'] }, 'número da NF de cada');
  await falha({ rateio: true, repeticoes: 3, numerosNf: ['1', '2', '3', '4'] }, 'número da NF de cada');
  await falha({ rateio: true, repeticoes: 3, numerosNf: ['1', '', '3'] }, 'falta o número da NF na repetição 2');
  await falha({ rateio: true, repeticoes: 3, numerosNf: ['1', '   ', ''] }, 'repetição 2, 3');
  await falha({ rateio: true, repeticoes: 3, numerosNf: ['1', 'ab-2', ' AB-2 '] }, 'repetições 2 e 3');
  await falha({ rateio: true, repeticoes: 2, numerosNf: ['1', 'x'.repeat(41)] }, 'grande demais');
  ok('rateio sem NF, com NF faltando, repetida (sem diferenciar maiúscula e espaço) ou grande demais: recusado, nada gravado');
  const r = await bom('diario.criar', { dados: { PROCESSO_SEI: sei(20), DATA, FORNECEDOR_ID: f1.ID }, presentes, rateio: true, repeticoes: 4, numerosNf: ['501', ' 502 ', '503', '504'] });
  const linhas = await sql`select * from diario where processo_sei = ${sei(20)} order by rateio_parte`;
  assert.deepStrictEqual(linhas.map(l => l.numero_nf), ['501', '502', '503', '504']);
  assert.deepStrictEqual(r.registros.map(x => x.NUMERO_NF), ['501', '502', '503', '504']);
  assert.deepStrictEqual(r.avisos, []);
  ok('rateio com 4 NFs: cada linha grava a sua (sem espaços nas pontas), na ordem');
  // processo comum não leva NF
  const c = await bom('diario.criar', { dados: { PROCESSO_SEI: sei(21), DATA, FORNECEDOR_ID: f1.ID }, presentes, numerosNf: ['999'] });
  assert.strictEqual(c.registro.NUMERO_NF, ''); assert.strictEqual((await sql`select numero_nf from diario where processo_sei = ${sei(21)}`)[0].numero_nf, null);
  ok('processo comum não guarda número de NF (mesmo que venha no pedido)');
  // alerta de NF já registrada do mesmo fornecedor
  await bom('notas.criar', nota(40, '777'));
  const a = await bom('diario.criar', { dados: { PROCESSO_SEI: sei(22), DATA, FORNECEDOR_ID: f1.ID }, presentes, rateio: true, repeticoes: 2, numerosNf: ['777', '778'] });
  assert.strictEqual(a.avisos.length, 1); assert.ok(a.avisos[0].includes('A NF 777') && a.avisos[0].includes('já está registrada'), a.avisos[0]);
  assert.strictEqual(await contar(22), 2, 'o alerta não impede de gravar');
  ok('NF que já existe para o mesmo fornecedor: grava e devolve alerta');
  // edição
  const [l1, l2] = linhas;
  let e = await api('diario.atualizar', { ID: l1.id, dados: { NUMERO_NF: '502' } }); assert.strictEqual(e.ok, false); assert.ok(e.erro.includes('já está em outra linha'), e.erro);
  e = await api('diario.atualizar', { ID: l1.id, dados: { NUMERO_NF: '  ' } }); assert.strictEqual(e.ok, false); assert.ok(e.erro.includes('obrigatório'), e.erro);
  e = await bom('diario.atualizar', { ID: l1.id, dados: { NUMERO_NF: '600' } }); assert.strictEqual(e.registro.NUMERO_NF, '600');
  e = await bom('diario.atualizar', { ID: l2.id, dados: { NUMERO_NF: '502' } }); assert.strictEqual(e.registro.NUMERO_NF, '502', 'regravar o mesmo número na própria linha é permitido');
  const comum = (await sql`select id from diario where processo_sei = ${sei(21)}`)[0].id;
  e = await bom('diario.atualizar', { ID: comum, dados: { NUMERO_NF: '123' } }); assert.strictEqual(e.registro.NUMERO_NF, '');
  ok('editar NF de uma linha do rateio: sem repetir, sem ficar vazia; linha comum ignora NF');
  const lista = await bom('diario.listar', {});
  assert.deepStrictEqual(lista.registros.filter(x => x.PROCESSO_SEI === sei(20)).map(x => x.NUMERO_NF).sort(), ['502', '503', '504', '600']);
  ok('a lista do Diário traz o NUMERO_NF de cada linha');
}

// ---------- 3. situação por linha
{
  const sit = async k => Object.fromEntries((await sql`select numero_nf, situacao from diario where processo_sei = ${sei(k)} and status = 'ATIVO'`).map(x => [x.numero_nf, x.situacao]));
  await bom('diario.criar', { dados: { PROCESSO_SEI: sei(30), DATA, FORNECEDOR_ID: f1.ID }, presentes, rateio: true, repeticoes: 3, numerosNf: ['A1', 'A2', 'A3'] });
  assert.deepStrictEqual(await sit(30), { A1: 'PENDENTE', A2: 'PENDENTE', A3: 'PENDENTE' });
  const n1 = await bom('notas.criar', nota(30, 'A1'));
  assert.deepStrictEqual(await sit(30), { A1: 'PENDENTE', A2: 'PENDENTE', A3: 'PENDENTE' }, 'nota nova nasce pendente');
  await bom('notas.situacao', { ID: n1.registro.ID, situacao: 'LANCADA' });
  assert.deepStrictEqual(await sit(30), { A1: 'LANCADA', A2: 'PENDENTE', A3: 'PENDENTE' });
  ok('lançar a nota A1 deixa só a linha A1 como lançada; as outras linhas do rateio seguem pendentes');
  const n3 = await bom('notas.criar', nota(30, 'A3'));
  await bom('notas.situacao', { ID: n3.registro.ID, situacao: 'LANCADA' });
  assert.deepStrictEqual(await sit(30), { A1: 'LANCADA', A2: 'PENDENTE', A3: 'LANCADA' });
  const lista = await bom('diario.listar', {});
  const porNf = Object.fromEntries(lista.registros.filter(x => x.PROCESSO_SEI === sei(30)).map(x => [x.NUMERO_NF, x.NOTAS.map(y => y.NUMERO_NF)]));
  assert.deepStrictEqual(porNf, { A1: ['A1'], A2: [], A3: ['A3'] });
  ok('cada linha mostra só a nota do seu número');
  // marcar a linha como lançada à mão mexe só na nota dela
  const l2 = (await sql`select id from diario where processo_sei = ${sei(30)} and numero_nf = 'A2'`)[0].id;
  await bom('diario.situacao', { ID: l2, situacao: 'LANCADA' });
  assert.strictEqual((await sql`select situacao from diario where id = ${l2}`)[0].situacao, 'LANCADA');
  assert.strictEqual((await sql`select situacao from notas_fiscais where id = ${n1.registro.ID}`)[0].situacao, 'LANCADA');
  const n2 = await bom('notas.criar', nota(30, 'A2'));
  await bom('diario.situacao', { ID: l2, situacao: 'PENDENTE' });
  assert.strictEqual((await sql`select situacao from notas_fiscais where id = ${n2.registro.ID}`)[0].situacao, 'PENDENTE');
  assert.strictEqual((await sql`select situacao from notas_fiscais where id = ${n1.registro.ID}`)[0].situacao, 'LANCADA', 'a nota A1 não foi mexida');
  assert.deepStrictEqual(await sit(30), { A1: 'LANCADA', A2: 'PENDENTE', A3: 'LANCADA' });
  ok('mudar a situação de uma linha do rateio mexe só na nota do mesmo número');
  // processo comum continua como antes: todas as notas do SEI
  await bom('diario.criar', { dados: { PROCESSO_SEI: sei(31), DATA, FORNECEDOR_ID: f1.ID }, presentes });
  const c1 = await bom('notas.criar', nota(31, 'C1')); await bom('notas.situacao', { ID: c1.registro.ID, situacao: 'LANCADA' });
  assert.strictEqual((await sql`select situacao from diario where processo_sei = ${sei(31)}`)[0].situacao, 'LANCADA');
  ok('processo comum: continua seguindo as notas do SEI');
  // NF já lançada antes do rateio: a linha já nasce lançada
  const pre = await bom('notas.criar', nota(32, 'P1')); await bom('notas.situacao', { ID: pre.registro.ID, situacao: 'LANCADA' });
  await bom('diario.criar', { dados: { PROCESSO_SEI: sei(32), DATA, FORNECEDOR_ID: f1.ID }, presentes, rateio: true, repeticoes: 2, numerosNf: ['P1', 'P2'] });
  assert.deepStrictEqual(await sit(32), { P1: 'LANCADA', P2: 'PENDENTE' });
  ok('se a nota já estava lançada, a linha do rateio já nasce lançada');
}

// ---------- 4. MV
{
  const n = await bom('notas.criar', nota(50, '9001', '1000,00'));
  const mv = await bom('notas.mv', { ID: n.registro.ID });
  const rot = mv.campos.map(c => c.rotulo);
  const i = x => rot.indexOf(x);
  assert.ok(i('Vlr líquido da NF') === i('Vlr total da NF') + 1, rot.join(' | '));
  const liq = mv.campos[i('Vlr líquido da NF')];
  assert.strictEqual(liq.valor, '950,00', 'bruto 1.000,00 menos ISS de 5% (50,00)');
  assert.ok(!liq.soInformacao);
  const cprb = mv.campos[i('Fornecedor é contribuinte da CPRB?')];
  assert.strictEqual(cprb.valor, 'Sim'); assert.strictEqual(cprb.soInformacao, true);
  assert.ok(i('Fornecedor é contribuinte da CPRB?') === i('Base do ISS (R$)') + 1);
  ok('MV: valor líquido logo depois do total (950,00 = 1.000,00 − ISS 50,00) e CPRB "Sim", só para conferir');
  await bom('cadastros.atualizar', { cadastro: 'fornecedores', ID: f1.ID, dados: { CPRB: 'NAO' } });
  const mv2 = await bom('notas.mv', { ID: n.registro.ID });
  assert.strictEqual(mv2.campos.find(c => c.rotulo === 'Fornecedor é contribuinte da CPRB?').valor, 'Não');
  ok('MV: CPRB acompanha a marca do fornecedor ("Não")');
}
console.log('\n' + n + ' verificações ok');
await sql.end();
