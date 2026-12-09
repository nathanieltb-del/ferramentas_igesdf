// v2.5 na tela (só computador): Diário do dia 1º até hoje; base "bruto menos outro imposto" na tributação;
// PIS/COFINS/CSLL viram colunas; nota em atraso (marca + data) e relatório "Notas em atraso" (tela, Excel e PDF).
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_v25');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados) => { const x = await chamar({ acao, dados, token }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '101', DESCRICAO: 'S' } })).registro;
const ctr = (await api('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '878', DESCRICAO: 'C' } })).registro;
const ofi = (await api('cadastros.criar', { cadastro: 'oficinas', servicos: [srv.ID], dados: { CODIGO: '10', NOME: 'O' } })).registro;
const fo = (await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'ALFA SERVICOS LTDA' } })).registro;
const imps = (await api('cadastros.listar', { cadastro: 'impostos' })).registros;
const idImp = sg => imps.find(i => i.SIGLA === sg).ID;
await api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: fo.ID, dados: { IMPOSTO_ID: idImp('ISS'), ALIQUOTA: '0,05', TIPO_BASE: 'BRUTO' } });
await api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: fo.ID, dados: { IMPOSTO_ID: idImp('COFINS'), ALIQUOTA: '0,03', TIPO_BASE: 'DEDUZIDA', IMPOSTO_DEDUZIDO_ID: idImp('ISS') } });
await api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: fo.ID, dados: { IMPOSTO_ID: idImp('CSLL'), ALIQUOTA: '0,01', TIPO_BASE: 'BRUTO' } });
const nota = (nf, extra) => api('notas.criar', { dados: { PROCESSO_SEI: '04016-00155062/2026-87', NUMERO_NF: nf, FORNECEDOR_ID: fo.ID, SERVICO_ID: srv.ID, OFICINA_ID: ofi.ID, CENTRO_CUSTO_ID: ctr.ID,
  COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-18', DATA_ATESTO: '2026-11-27', VALOR_BRUTO: '10000,00', ...(extra || {}) } });
await nota('7001', { CHEGOU_EM_ATRASO: 'SIM', DATA_CHEGADA: '2026-11-30', OBSERVACOES: 'Chegou pelo malote' });
await nota('7002');

const hoje = await (async () => { const b = await chromium.launch(); const p = await b.newPage(); const v = await p.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }); await b.close(); return v; })();
const b = await chromium.launch({ channel: 'chromium' });
try {
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage(); const erros = []; p.on('pageerror', e => erros.push(String(e)));
  await p.goto('file://' + D + 'index_teste.html'); await p.fill('#email', S.email); await p.fill('#senha', 'Teste2026Forte'); await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });

  // 1) Diário: De = dia 1º do mês, Até = hoje
  await p.evaluate(() => { location.hash = '#/diario'; });
  await p.locator('#df-de').waitFor();
  assert.strictEqual(await p.locator('#df-de').inputValue(), hoje.slice(0, 8) + '01');
  assert.strictEqual(await p.locator('#df-ate').inputValue(), hoje);
  ok('Diário abre com "De" = ' + hoje.slice(0, 8) + '01 e "Até" = ' + hoje);

  // 2) Tributação: texto da base e formulário com o campo novo
  await p.evaluate(id => { location.hash = '#/manutencao/fornecedores/' + id; }, fo.ID);
  await p.getByText('Valor bruto menos o ISS').first().waitFor({ timeout: 8000 });
  ok('a tributação do fornecedor mostra "Valor bruto menos o ISS" na COFINS');
  await p.getByRole('button', { name: 'Adicionar imposto' }).click();
  await p.locator('#c-TIPO_BASE').waitFor();
  const caixaDeduzido = p.locator('#c-IMPOSTO_DEDUZIDO_ID').locator('xpath=ancestor::div[contains(@class,"campo")][1]');
  assert.strictEqual(await caixaDeduzido.isVisible(), false);
  await p.selectOption('#c-TIPO_BASE', 'DEDUZIDA');
  assert.strictEqual(await caixaDeduzido.isVisible(), true);
  ok('no formulário, "Valor bruto menos outro imposto" faz aparecer o campo "Imposto que sai da base"');
  const tag = await p.locator('#c-IMPOSTO_ID').evaluate(e => e.tagName);
  if (tag === 'SELECT') { await p.selectOption('#c-IMPOSTO_ID', idImp('PIS')); await p.selectOption('#c-IMPOSTO_DEDUZIDO_ID', idImp('ISS')); }
  else {
    for (const [campo, txt] of [['c-IMPOSTO_ID', 'PIS'], ['c-IMPOSTO_DEDUZIDO_ID', 'ISS']]) { await p.locator('#' + campo).click(); await p.keyboard.type(txt); await p.waitForTimeout(250); await p.locator('#' + campo + '-lista [role=option]').first().click(); }
  }
  await p.fill('#c-ALIQUOTA', '0,65');
  await p.getByRole('button', { name: /Salvar|Incluir|Criar/ }).last().click();
  await p.waitForTimeout(1200);
  const pis = (await S.sql`select tipo_base, imposto_deduzido_id from fornecedor_impostos where fornecedor_id = ${fo.ID} and imposto_id = ${idImp('PIS')} and status = 'ATIVO'`)[0];
  assert.deepStrictEqual(pis, { tipo_base: 'DEDUZIDA', imposto_deduzido_id: idImp('ISS') });
  ok('PIS com base "bruto menos ISS" salvo pela tela');

  // 3) Nova nota: cálculo mostra a explicação; marca de atraso abre a data
  await p.evaluate(() => { location.hash = '#/notas/nova'; });
  await p.locator('#n-FORNECEDOR_ID').waitFor();
  const escolher = async (id, texto) => { await p.locator('#' + id).click(); await p.keyboard.press('Control+A'); await p.keyboard.type(texto); await p.waitForTimeout(250); await p.locator('#' + id + '-lista [role=option]').first().click(); };
  await escolher('n-FORNECEDOR_ID', 'ALFA'); await p.waitForTimeout(500);
  await escolher('n-CENTRO_CUSTO_ID', '878');
  await p.fill('#n-NUMERO_NF', '7003'); await p.type('#n-PROCESSO_SEI', '0401600155062202687'); await p.fill('#n-COMPETENCIA', '2026-10'); await p.fill('#n-DATA_EMISSAO', '2026-11-18'); await p.fill('#n-VALOR_BRUTO', '10000,00');
  await p.selectOption('#n-OFICINA_ID', ofi.ID);
  await p.getByText('Valor bruto menos o ISS').first().waitFor({ timeout: 6000 });
  const conta = await p.locator('.painel-corpo table').last().innerText();
  assert.ok(/PIS[\s\S]*9\.500,00/.test(conta) && /COFINS[\s\S]*9\.500,00/.test(conta) && /CSLL[\s\S]*10\.000,00/.test(conta), conta);
  ok('cálculo na tela: PIS e COFINS sobre R$ 9.500,00, CSLL sobre R$ 10.000,00, com a explicação');
  const caixaChegada = p.locator('#n-DATA_CHEGADA').locator('xpath=ancestor::div[contains(@class,"campo")][1]');
  assert.strictEqual(await caixaChegada.isVisible(), false);
  await p.check('#n-CHEGOU_EM_ATRASO');
  assert.strictEqual(await caixaChegada.isVisible(), true);
  ok('marcar "Nota chegou em atraso" abre o campo "Data em que chegou"');
  await p.getByRole('button', { name: 'Registrar nota' }).click();
  await p.locator('.aviso').filter({ hasText: 'informe a data em que a nota chegou' }).waitFor({ timeout: 4000 });
  ok('sem a data, a tela não deixa registrar e explica o motivo');
  await p.fill('#n-DATA_CHEGADA', '2026-12-01');
  await p.getByRole('button', { name: 'Registrar nota' }).click();
  await p.getByRole('heading', { name: 'Nota 7003' }).waitFor({ timeout: 10000 });
  await p.getByText('Sim, em 01/12/2026').waitFor();
  const g = (await S.sql`select chegou_em_atraso, data_chegada::text d from notas_fiscais where numero_nf = '7003'`)[0];
  assert.deepStrictEqual(g, { chegou_em_atraso: 'SIM', d: '2026-12-01' });
  ok('nota registrada com a marca e a data; a ficha da nota mostra "Chegou em atraso: Sim, em 01/12/2026"');

  // 4) Lista de notas e relatórios com PIS/COFINS/CSLL
  await p.evaluate(() => { location.hash = '#/relatorios'; });
  await p.getByRole('button', { name: 'Retenções por imposto' }).click();
  await p.locator('.tabela-relatorio thead th').first().waitFor();
  const cabRet = (await p.locator('.tabela-relatorio thead th').allInnerTexts()).join('|');
  assert.ok(cabRet.includes('INSS|IRRF|ISS|CSRF|PIS|COFINS|CSLL'), cabRet);
  ok('Retenções por imposto: colunas ' + cabRet);
  // ajuste de 09/12/2026: linhas pelo mês da data de emissão (a nota tem competência 10/2026 e emissão 18/11/2026)
  assert.ok(cabRet.startsWith('Mês de emissão|'), cabRet);
  const meses = await p.locator('.tabela-relatorio tbody tr td:first-child').allInnerTexts();
  assert.ok(meses.includes('11/2026') && !meses.includes('10/2026'), meses.join('|'));
  assert.strictEqual(await p.locator('#rel-periodo').inputValue(), 'EMISSAO');
  ok('Retenções por imposto: 1ª coluna "Mês de emissão" (11/2026, e não a competência 10/2026); período abre em "Data de emissão"');

  // 5) Notas em atraso
  await p.getByRole('button', { name: 'Notas em atraso' }).click();
  await p.locator('.tabela-relatorio tbody tr').first().waitFor();
  assert.strictEqual(await p.locator('#rel-periodo').inputValue(), 'CHEGADA');
  const opcoesPeriodo = await p.locator('#rel-periodo option').allInnerTexts();
  assert.deepStrictEqual(opcoesPeriodo, ['Competência', 'Data de emissão', 'Data do atesto', 'Data de vencimento', 'Data em que chegou']);
  ok('Notas em atraso: período por ' + opcoesPeriodo.join(', ') + ' (abre em "Data em que chegou")');
  const cab = await p.locator('.tabela-relatorio thead th').allInnerTexts();
  assert.ok(cab.includes('Chegou em') && cab.includes('Observações') && cab.includes('PIS'), cab.join('|'));
  let linhas = await p.locator('.tabela-relatorio tbody tr').allInnerTexts();
  assert.strictEqual(linhas.length, 2, linhas.join('\n'));
  assert.ok(linhas[0].includes('7001') && linhas[0].includes('30/11/2026') && linhas[0].includes('Chegou pelo malote'), linhas[0]);
  assert.ok(linhas[1].includes('7003') && linhas[1].includes('01/12/2026'), linhas[1]);
  assert.ok(!linhas.join().includes('7002'));
  ok('só as notas em atraso (7001 e 7003), na ordem da data em que chegaram, com as colunas do detalhado');
  await p.fill('#rel-de', '2026-12-01');
  await p.waitForTimeout(300);
  linhas = await p.locator('.tabela-relatorio tbody tr').allInnerTexts();
  assert.strictEqual(linhas.length, 1); assert.ok(linhas[0].includes('7003'));
  ok('filtro "De 01/12/2026" pela data em que chegou: só a 7003');
  await p.fill('#rel-de', '');
  await p.waitForTimeout(300);
  const [dx] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar Excel' }).click()]);
  const cx = D + 'rel_atraso.xlsx'; await dx.saveAs(cx);
  const xml = execSync('unzip -p ' + cx + ' xl/worksheets/sheet1.xml', { maxBuffer: 20e6 }).toString();
  assert.ok(xml.includes('Chegou em') && xml.includes('30/11/2026') && xml.includes('Chegou pelo malote') && xml.includes('Notas em atraso'), 'Excel sem os dados do atraso');
  ok('Excel do relatório "Notas em atraso" traz a data em que chegou e as observações');
  const [dp] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar PDF' }).click()]);
  const cp = D + 'rel_atraso.pdf'; await dp.saveAs(cp);
  const tamanho = Number(execSync('stat -c %s ' + cp).toString());
  assert.ok(tamanho > 1000, 'PDF vazio');
  ok('PDF do relatório "Notas em atraso" gerado (' + tamanho + ' bytes)');
  await p.getByRole('button', { name: 'Relatório detalhado' }).click();
  const perDet = await p.locator('#rel-periodo option').allInnerTexts();
  assert.ok(!perDet.includes('Data em que chegou') && !perDet.includes('Competência'), perDet.join('|'));
  assert.strictEqual(await p.locator('.tabela-relatorio tbody tr').count(), 3);
  ok('voltar ao Relatório detalhado: sem a opção "Data em que chegou" e com as 3 notas');

  assert.deepStrictEqual(erros, []); ok('nenhum erro no console');
} finally { await b.close(); await S.parar?.(); }
process.exit(process.exitCode || 0);
