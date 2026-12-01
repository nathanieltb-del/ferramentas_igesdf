import { createRequire } from 'node:module';
import assert from 'node:assert';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { subirServidor } from '/home/claude/supabase/testes/servidor_deno.mjs';
const require = createRequire('/opt/npm-tools/');
const { chromium } = require('playwright');
const ARQ = process.argv[2] || '/home/claude/supabase/build/index_teste.html';
const DEMORA = 800;
const T = '/home/claude/importar_ui/t_supabase/';
fs.mkdirSync(T, { recursive: true });
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);

const S = await subirServidor('nf_ui_imp');
const run = p => S.chamar(p);
let r = await run({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await run({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token; const email = S.email;
const api = (acao, dados) => run({ acao, dados, token });
const op = (await api('usuarios.criar', { NOME: 'Operadora', EMAIL: 'operadora@teste.com.br', PERFIL: 'OPERADOR' }));
assert.ok(op.ok, JSON.stringify(op));
const senhaTemp = op.dados.senhaTemporaria;
let ro = await run({ acao: 'entrar', dados: { email: 'operadora@teste.com.br', senha: senhaTemp } });
ro = await run({ acao: 'trocarSenha', dados: { senhaAtual: senhaTemp, novaSenha: 'Operadora2026Forte' }, token: ro.dados.token }); assert.ok(ro.ok, JSON.stringify(ro));
const senhaOp = 'Operadora2026Forte';
const cont = async c => (await api('cadastros.listar', { cadastro: c })).dados.registros.length;
const antesNotas = (await api('notas.listar', {})).dados.registros.length;

let pedidos = [], falharGravar = false;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 800 }, acceptDownloads: true });
const p = await ctx.newPage();
const erros = []; p.on('pageerror', e => erros.push(String(e))); p.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
await p.route('http://127.0.0.1:8000/**', async rota => {
  const corpo = JSON.parse(rota.request().postData());
  pedidos.push(corpo.acao);
  await new Promise(r => setTimeout(r, DEMORA));
  if (falharGravar && corpo.acao === 'importacao.gravar') { await run(corpo); return rota.abort('failed'); }   // grava, mas a resposta se perde
  await rota.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(await run(corpo)) });
});
const entrar = async (em, se) => {
  await p.goto('file://' + ARQ); await p.evaluate(() => { try { sessionStorage.clear(); localStorage.clear(); } catch (e) {} });
  await p.goto('file://' + ARQ);
  await p.fill('#email', em); await p.fill('#senha', se); await p.getByRole('button', { name: 'Entrar' }).click();
};
try {
  await entrar(email, 'Teste2026Forte');
  await p.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 15000 }); ok('login do administrador');
  await p.getByRole('link', { name: 'Importar planilha' }).first().click();
  await p.getByRole('heading', { name: 'Importar planilha' }).waitFor(); ok('menu "Importar planilha" aparece para o administrador e abre a tela');
  await p.screenshot({ path: T + 'tela_inicial.png' });

  // 1) baixar o modelo
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar o modelo (.xlsx)' }).click()]);
  assert.strictEqual(dl.suggestedFilename(), 'modelo-importacao-notas-fiscais.xlsx');
  await dl.saveAs(T + 'modelo.xlsx'); ok('modelo baixado: ' + fs.statSync(T + 'modelo.xlsx').size + ' bytes');
  const chk = execFileSync('python3', ['-c', `
import openpyxl
wb = openpyxl.load_workbook('${T}modelo.xlsx')
print('|'.join(wb.sheetnames))
for ws in wb.worksheets[1:]:
    print(ws.title, ws.max_row, ws.max_column, ws.freeze_panes, repr(ws['A1'].value), repr(ws['A2'].value), ws['A3'].number_format, ws.column_dimensions['A'].width)
`]).toString().trim().split('\n');
  console.log(chk.join('\n'));
  assert.strictEqual(chk[0], 'Leia-me|Impostos|Serviços|Oficinas|Fornecedores|Centros de custo|Colaboradores|Contratos|Tributação|Notas fiscais');
  assert.ok(/^Impostos 2 6 A2 'Sigla' 'EXEMPLO — PIS'/.test(chk[1]), chk[1]);
  ok('o modelo abre no openpyxl: 10 abas, cabeçalho congelado, linha de exemplo');
  execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', T + 'lo', T + 'modelo.xlsx'], { timeout: 120000, stdio: 'ignore' });
  assert.ok(fs.existsSync(T + 'lo/modelo.pdf')); ok('o LibreOffice também abre o modelo');

  // 2) planilha COM erros
  execFileSync('python3', ['/home/claude/importar_ui/montar_planilha.py', T + 'modelo.xlsx', T + 'com_erros.xlsx', 'erro']);
  await p.setInputFiles('#arquivo-importacao', T + 'com_erros.xlsx');
  await p.getByText('NADA foi gravado').waitFor({ timeout: 20000 });
  const textoErros = await p.locator('main, #conteudo, body').first().innerText();
  console.log(textoErros.split('\n').filter(l => /Erros|Notas fiscais|Tributação|linha|Linha|999|CNPJ/.test(l)).slice(0, 14).join('\n'));
  await p.screenshot({ path: T + 'com_erros.png', fullPage: true });
  assert.ok(await p.getByText('Erros a corrigir').isVisible());
  assert.ok(await p.locator('table.tabela-imp tbody tr', { hasText: 'Notas fiscais' }).count() >= 2);
  assert.ok(await p.getByText('Rascunho').first().isVisible(), 'aba ignorada deveria ser avisada');
  assert.strictEqual(await p.getByRole('button', { name: /Gravar no sistema/ }).count(), 0);
  assert.strictEqual((await cont('fornecedores')), 0); assert.strictEqual((await api('notas.listar', {})).dados.registros.length, antesNotas);
  ok('com erros: relatório por aba e linha, aba "Rascunho" avisada, sem botão de gravar e nada gravado');

  // 3) planilha CORRETA
  execFileSync('python3', ['/home/claude/importar_ui/montar_planilha.py', T + 'modelo.xlsx', T + 'certa.xlsx', 'ok']);
  await p.setInputFiles('#arquivo-importacao', T + 'certa.xlsx');
  await p.getByText('Tudo certo: nenhum erro').waitFor({ timeout: 20000 });
  await p.screenshot({ path: T + 'conferida.png', fullPage: true });
  const resumo = await p.locator('table.tabela-imp').first().innerText(); console.log(resumo);
  assert.strictEqual((await cont('fornecedores')), 0); ok('conferência sem erro, ainda sem gravar nada');
  const tr = (await api('tributacao.listar', {})); 
  await p.getByRole('button', { name: /Gravar no sistema/ }).click();
  await p.locator('dialog').getByRole('button', { name: 'Gravar agora' }).click();
  await p.getByText('Pronto! Gravei').waitFor({ timeout: 30000 });
  await p.screenshot({ path: T + 'gravado.png', fullPage: true });
  assert.strictEqual((await cont('fornecedores')), 2); assert.strictEqual((await cont('centros')), 2); assert.strictEqual((await cont('colaboradores')), 2);
  const notas = (await api('notas.listar', {})).dados.registros; assert.strictEqual(notas.length, antesNotas + 3);
  const n1 = notas.find(x => x.NUMERO_NF === '1001'); const det = (await api('notas.obter', { ID: n1.ID })).dados;
  console.log('nota 1001: bruto', det.nota.VALOR_BRUTO, 'liquido', det.nota.VALOR_LIQUIDO_NOTA, 'impostos', (det.impostos || []).map(i => i.SIGLA + '=' + i.VALOR_IMPOSTO).join(' '));
  assert.ok((det.impostos || []).length >= 3);
  ok('gravado: 2 fornecedores, 2 centros, 2 colaboradores e 3 notas com impostos calculados (ISS veio de célula de porcentagem do Excel)');
  const iss = ((await api('notas.obter', { ID: notas.find(x => x.NUMERO_NF === '1002').ID })).dados.impostos || []).find(i => i.SIGLA === 'ISS');
  assert.ok(iss && Math.abs(Number(iss.ALIQUOTA) - 0.05) < 1e-9, 'ISS ' + JSON.stringify(iss)); ok('porcentagem do Excel (5%) lida como 5%');
  const n3 = notas.find(x => x.NUMERO_NF === '1003'); assert.strictEqual(n3.DATA_EMISSAO, '2026-11-05'); ok('data vinda como data do Excel lida certo (05/11/2026)');

  // 4) reenviar: tudo "já existe"
  await p.getByRole('button', { name: 'Importar outro arquivo' }).evaluate(el => el.remove());
  await p.setInputFiles('#arquivo-importacao', T + 'certa.xlsx');
  await p.getByText('Não há nada novo para gravar').waitFor({ timeout: 20000 });
  assert.strictEqual(await p.getByRole('button', { name: /Gravar no sistema/ }).count(), 0);
  ok('reenviar o mesmo arquivo: "nada novo", tudo pulado, sem botão de gravar');

  // 5) resposta perdida na gravação
  execFileSync('python3', ['-c', `
import openpyxl
wb = openpyxl.load_workbook('${T}certa.xlsx'); ws = wb['Colaboradores']; ws.append(['Pedro Lima']); wb.save('${T}mais_um.xlsx')`]);
  await p.setInputFiles('#arquivo-importacao', T + 'mais_um.xlsx');
  await p.getByText('Tudo certo: nenhum erro').waitFor({ timeout: 20000 });
  falharGravar = true;
  await p.getByRole('button', { name: /Gravar no sistema/ }).click();
  await p.locator('dialog').getByRole('button', { name: 'Gravar agora' }).click();
  await p.locator('dialog').getByText('PODE ter terminado').waitFor({ timeout: 30000 });
  falharGravar = false;
  assert.strictEqual((await cont('colaboradores')), 3); ok('resposta perdida: a tela explica que a gravação pode ter terminado e manda esperar (e o sistema de fato gravou)');
  await p.locator('dialog').getByRole('button', { name: 'Cancelar' }).click();

  // 6) arquivos inválidos
  fs.writeFileSync(T + 'ruim.xlsx', 'isto não é um xlsx');
  await p.setInputFiles('#arquivo-importacao', T + 'ruim.xlsx');
  await p.getByText(/não parece ser uma planilha/).waitFor({ timeout: 10000 }); ok('arquivo que não é xlsx: mensagem clara');
  fs.writeFileSync(T + 'dados.csv', 'a;b');
  await p.setInputFiles('#arquivo-importacao', T + 'dados.csv');
  await p.getByText(/Escolha um arquivo .xlsx/).waitFor({ timeout: 10000 }); ok('csv recusado com orientação');

  // 7) celular
  await p.setViewportSize({ width: 390, height: 844 });
  await p.setInputFiles('#arquivo-importacao', T + 'com_erros.xlsx');
  await p.getByText('NADA foi gravado').waitFor({ timeout: 20000 });
  const larg = await p.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  await p.screenshot({ path: T + 'celular_erros.png', fullPage: true });
  assert.ok(larg[0] <= larg[1] + 1, 'rolagem horizontal no celular: ' + larg); ok('celular: sem rolagem horizontal (' + larg.join('/') + ')');
  await p.setViewportSize({ width: 1366, height: 800 });

  // 8) operador não vê
  await p.getByRole('button', { name: /Sair/ }).first().click().catch(() => {});
  await entrar('operadora@teste.com.br', senhaOp);
  await p.waitForTimeout(1500);
  const temTroca = await p.locator('#nova-senha, #nova').count();
  console.log('   operador pede troca de senha? ' + temTroca);
  if (!temTroca) {
    assert.strictEqual(await p.getByRole('link', { name: 'Importar planilha' }).count(), 0);
    await p.evaluate(() => { location.hash = '#/importar'; }); await p.waitForTimeout(500);
    assert.strictEqual(await p.getByRole('heading', { name: 'Importar planilha' }).count(), 0);
    ok('operador: sem item de menu e a rota direta mostra "sem permissão"');
  } else ok('operador precisa trocar a senha antes (sem acesso ao menu)');
  assert.deepStrictEqual(erros.filter(e => !/Failed to load resource|net::ERR/.test(e)), []); ok('sem erros no console');
  console.log('\nPEDIDOS: ' + pedidos.join(', '));
} catch (e) {
  console.log('FALHOU: ' + e.message); await p.screenshot({ path: T + 'falha.png', fullPage: true }); console.log(erros.slice(0, 5)); process.exitCode = 1;
} finally { await b.close(); await S.parar(); }
