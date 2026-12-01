// Tela "Backup" no navegador: menu só do administrador, Excel e JSON baixados, chave mostrada uma vez.
import { createRequire } from 'node:module';
import assert from 'node:assert';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { subirServidor } from '/home/claude/supabase/testes/servidor_deno.mjs';
const require = createRequire('/opt/npm-tools/');
const { chromium } = require('playwright');
const ARQ = process.argv[2] || '/home/claude/supabase/build/index_teste.html';
const T = '/home/claude/importar_ui/t_backup/';
fs.mkdirSync(T, { recursive: true });
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);

const S = await subirServidor('nf_ui_bkp');
const run = p => S.chamar(p);
let r = await run({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await run({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token, email = S.email;
const api = (acao, dados) => run({ acao, dados, token });
// dados "difíceis": começa com =, zeros à esquerda, acentos, texto longo
const srvB = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'SERVIÇO' } })).dados.registro;
await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srvB.ID], dados: { CNPJ: '00222333000165', RAZAO_SOCIAL: '=SOMA(1;1) AÇAÍ & CIA <LTDA>' } });
await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: '+Ana "Maria" José' } });
const op = await api('usuarios.criar', { NOME: 'Operadora', EMAIL: 'operadora@teste.com.br', PERFIL: 'OPERADOR' });
let ro = await run({ acao: 'entrar', dados: { email: 'operadora@teste.com.br', senha: op.dados.senhaTemporaria } });
ro = await run({ acao: 'trocarSenha', dados: { senhaAtual: op.dados.senhaTemporaria, novaSenha: 'Operadora2026Forte' }, token: ro.dados.token }); assert.ok(ro.ok);

const pedidos = [];
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
const erros = []; p.on('pageerror', e => erros.push(String(e))); p.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
await p.route('http://127.0.0.1:8000/**', async rota => {
  const corpo = JSON.parse(rota.request().postData()); pedidos.push(corpo.acao);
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
  await p.getByRole('link', { name: 'Backup' }).first().click();
  await p.getByRole('heading', { name: 'Backup', exact: true }).waitFor(); ok('menu "Backup" abre a tela');
  await p.getByText('Ainda não existe nenhum backup').waitFor(); ok('aviso: nenhum backup ainda');
  await p.getByText('A rotina automática ainda não tem chave.').waitFor(); ok('mostra que a rotina não tem chave');
  await p.screenshot({ path: T + 'tela_inicial.png', fullPage: true });

  // Excel
  const [dx] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar backup (Excel)' }).click()]);
  assert.match(dx.suggestedFilename(), /^backup-notas-fiscais-\d{4}-\d{2}-\d{2}-\d{4}\.xlsx$/);
  await dx.saveAs(T + 'backup.xlsx'); ok('Excel baixado: ' + dx.suggestedFilename() + ' (' + fs.statSync(T + 'backup.xlsx').size + ' bytes)');
  const saida = execFileSync('python3', ['-c', `
import openpyxl, json
wb = openpyxl.load_workbook('${T}backup.xlsx')
out = {'abas': wb.sheetnames}
f = wb['FORNECEDORES']
out['forn_cab'] = [c.value for c in f[1]]
out['forn_l2'] = [(c.value, c.data_type) for c in f[2]][:6]
out['colab'] = [c.value for c in wb['COLABORADORES'][2]][:3]
out['resumo'] = [[c.value for c in l] for l in wb['Resumo'].iter_rows()][:12]
out['usuarios_cab'] = [c.value for c in wb['USUARIOS'][1]]
print(json.dumps(out, ensure_ascii=False))
`]).toString();
  const x = JSON.parse(saida);
  assert.strictEqual(x.abas.length, 23); assert.strictEqual(x.abas[0], 'Resumo');
  assert.ok(x.abas.every(a => a.length <= 31)); ok('Excel abre no openpyxl: Resumo + 22 abas (' + x.abas.slice(1, 4).join(', ') + '…)');
  const iCnpj = x.forn_cab.indexOf('CNPJ'), iRaz = x.forn_cab.indexOf('RAZAO_SOCIAL');
  assert.strictEqual(x.forn_l2[iCnpj][0], '00.222.333/0001-65'); assert.strictEqual(x.forn_l2[iRaz][0], '=SOMA(1;1) AÇAÍ & CIA <LTDA>');
  assert.strictEqual(x.forn_l2[iRaz][1], 's'); ok('texto que começa com "=" fica como texto (não vira fórmula) e zeros à esquerda ficam');
  assert.ok(x.colab.includes('+Ana "Maria" José')); ok('acentos, aspas e "+" preservados');
  assert.ok(!x.usuarios_cab.includes('SENHA_HASH') && !x.usuarios_cab.includes('SAL')); ok('aba USUARIOS sem senha nem sal');
  assert.ok(JSON.stringify(x.resumo).includes('Não fazem parte do backup')); ok('aba Resumo com o aviso das senhas');

  // JSON
  const [dj] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar backup (JSON)' }).click()]);
  assert.match(dj.suggestedFilename(), /\.json$/); await dj.saveAs(T + 'backup.json');
  const j = JSON.parse(fs.readFileSync(T + 'backup.json', 'utf8'));
  assert.strictEqual(j.tabelas.length, 22); assert.ok(j.tabelas.every(t => t.linhas.every(l => l.length === t.colunas.length)));
  assert.strictEqual(j.totais.FORNECEDORES, 1); const bruto = fs.readFileSync(T + 'backup.json', 'utf8');
  assert.ok(!/(SENHA_HASH|SAL)\\*"\s*:\s*\\*"(?!\*\*\*)/.test(bruto)); assert.ok(!j.tabelas.find(t => t.nome === 'USUARIOS').colunas.includes('SENHA_HASH')); ok('JSON válido, 23 tabelas, sem senha (o histórico só tem ***)');

  // situação passa a "em dia"
  await p.getByText('Backup em dia.').waitFor(); ok('depois de baixar, a tela mostra "Backup em dia"');
  const txt = await p.locator('main, #conteudo, body').first().innerText();
  assert.ok(!/Último backup baixado[^\n]*nunca/.test(txt)); ok('data do último backup manual aparece');

  // chave
  await p.getByRole('button', { name: 'Criar a chave' }).click();
  const chaveEl = p.locator('dialog output.senha-temp'); await chaveEl.waitFor();
  const chave = (await chaveEl.innerText()).trim(); assert.match(chave, /^nfb_[0-9a-f]{64}$/); ok('chave criada e mostrada na janela (' + chave.slice(0, 8) + '…)');
  await p.screenshot({ path: T + 'janela_chave.png' });
  await p.getByRole('button', { name: 'Concluir' }).click();
  await p.getByText('A rotina automática tem uma chave criada.').waitFor(); ok('tela passa a dizer que a chave existe');
  await p.waitForTimeout(300); const dom = await p.content(); if (dom.includes(chave)) { const i = dom.indexOf(chave); console.log('CHAVE NO DOM:', dom.slice(Math.max(0, i - 300), i + 100)); } assert.ok(!dom.includes(chave)); ok('chave não fica na página depois de fechar a janela');
  const auto = await run({ acao: 'backup.automatico', dados: { chave } }); assert.ok(auto.ok); ok('a chave mostrada funciona na rotina automática');

  // trocar
  await p.getByRole('button', { name: 'Trocar a chave' }).click();
  await p.getByRole('button', { name: 'Trocar a chave', exact: true }).last().click();
  await p.locator('dialog output.senha-temp').waitFor();
  const chave2 = (await p.locator('dialog output.senha-temp').innerText()).trim(); assert.notStrictEqual(chave, chave2);
  assert.strictEqual((await run({ acao: 'backup.automatico', dados: { chave } })).ok, false);
  assert.ok((await run({ acao: 'backup.automatico', dados: { chave: chave2 } })).ok); ok('trocar a chave: a antiga para de valer, a nova vale');
  await p.getByRole('button', { name: 'Concluir' }).click();
  await p.screenshot({ path: T + 'tela_final.png', fullPage: true });

  // celular
  await p.setViewportSize({ width: 390, height: 800 });
  const larg = await p.evaluate(() => document.documentElement.scrollWidth); assert.ok(larg <= 392, 'rolagem horizontal ' + larg); ok('no celular não há rolagem horizontal');
  await p.setViewportSize({ width: 1366, height: 900 });

  // operador
  await p.getByRole('button', { name: /Sair/ }).first().click().catch(() => {});
  await entrar('operadora@teste.com.br', 'Operadora2026Forte');
  await p.waitForTimeout(1500);
  assert.strictEqual(await p.getByRole('link', { name: 'Backup' }).count(), 0);
  await p.evaluate(() => { location.hash = '#/backup'; }); await p.waitForTimeout(500);
  assert.strictEqual(await p.getByRole('heading', { name: 'Backup', exact: true }).count(), 0);
  ok('operador: sem menu "Backup" e a rota direta mostra "sem permissão"');
  assert.deepStrictEqual(erros.filter(e => !/Failed to load resource|net::ERR/.test(e)), []); ok('sem erros no console');
  console.log('\nPEDIDOS: ' + pedidos.join(', '));
} catch (e) {
  console.log('FALHOU: ' + e.message); await p.screenshot({ path: T + 'falha.png', fullPage: true }); console.log(erros.slice(0, 5)); process.exitCode = 1;
} finally { await b.close(); await S.parar(); }
