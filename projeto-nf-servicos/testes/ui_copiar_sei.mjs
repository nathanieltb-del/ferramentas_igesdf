// Diário: botão de copiar ao lado do Nº do SEI de cada linha.
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_copiar');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados) => { const x = await chamar({ acao, dados, token }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'S' } })).registro;
const forn = (await api('cadastros.criar', { cadastro: 'fornecedores', dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' }, servicos: [srv.ID] })).registro;
const col = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Ana' } })).registro;
const hoje = new Date().toISOString().slice(0, 10);
const seis = ['04016-00130700/2026-57', '04016-00130701/2026-11'];
for (const sei of seis) await api('diario.criar', { dados: { PROCESSO_SEI: sei, DATA: hoje, FORNECEDOR_ID: forn.ID, COLABORADOR_ID: col.ID } });
const b = await chromium.launch({ channel: 'chromium' });
const ctx = await b.newContext({ viewport: { width: 1366, height: 850 } }); await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'file://' }).catch(() => {});
const pg = await ctx.newPage(); const erros = []; pg.on('pageerror', e => erros.push(String(e))); pg.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
try {
  await pg.goto('file://' + D + (process.env.PAG || 'index_teste.html')); await pg.fill('#email', S.email); await pg.fill('#senha', 'Teste2026Forte'); await pg.getByRole('button', { name: 'Entrar' }).click();
  await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });
  await pg.evaluate(() => { location.hash = '#/diario'; }); await pg.locator('.tabela-diario tbody tr').first().waitFor();
  const botoes = pg.locator('.tabela-diario .botao-copiar'); assert.strictEqual(await botoes.count(), 2); ok('cada linha do Diário tem o botão de copiar ao lado do Nº do SEI');
  const caixa = await pg.locator('.tabela-diario tbody tr').first().locator('td.sei').boundingBox(); const bb = await botoes.first().boundingBox();
  assert.ok(bb.width >= 28 && bb.x + bb.width <= caixa.x + caixa.width + 1, 'botão dentro da célula'); ok('o botão cabe na célula do SEI (' + Math.round(bb.width) + 'x' + Math.round(bb.height) + ' px)');
  assert.ok((await botoes.first().getAttribute('aria-label')).startsWith('Copiar o número do SEI 04016-'));
  // copia: o navegador de teste pode negar a área de transferência; guardamos o que foi pedido
  await pg.evaluate(() => { window.__copiado = null; navigator.clipboard.writeText = async t => { window.__copiado = t; }; });
  const textoLinha = (await pg.locator('.tabela-diario tbody tr').first().locator('td.sei').innerText()).trim();
  await botoes.first().click();
  await pg.waitForFunction(() => window.__copiado !== null);
  assert.strictEqual(await pg.evaluate(() => window.__copiado), textoLinha); assert.ok(seis.includes(textoLinha));
  ok('clicar copia exatamente o número da linha: ' + textoLinha);
  await pg.getByText('Número do SEI copiado: ' + textoLinha).first().waitFor({ timeout: 3000 }); ok('a tela confirma: "Número do SEI copiado"');
  assert.ok((await botoes.first().getAttribute('aria-label')) === 'Número do SEI copiado'); await pg.waitForTimeout(1700); assert.ok((await botoes.first().getAttribute('aria-label')).startsWith('Copiar')); ok('o botão mostra "certo" por um instante e volta ao normal');
  await pg.screenshot({ path: D + 'p_copiar_sei.png' });
  // segunda linha copia o número dela, não o da primeira
  const t2 = (await pg.locator('.tabela-diario tbody tr').nth(1).locator('td.sei').innerText()).trim();
  await botoes.nth(1).click(); await pg.waitForFunction(t => window.__copiado === t, t2); ok('a segunda linha copia o número dela');
  // cópia por baixo (sem a API de área de transferência)
  await pg.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('negado'); }; window.__exec = ''; document.execCommand = c => { window.__exec = c + ':' + document.activeElement.value; return true; }; });
  await botoes.first().click(); await pg.waitForFunction(() => window.__exec.startsWith('copy')); assert.ok((await pg.evaluate(() => window.__exec)).endsWith(textoLinha)); ok('sem permissão da área de transferência: usa o jeito antigo e copia do mesmo modo');
  // celular
  await pg.setViewportSize({ width: 390, height: 800 }); await pg.waitForTimeout(300);
  assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 391)); assert.ok(await botoes.first().isVisible()); await pg.screenshot({ path: D + 'p_copiar_sei_celular.png' }); ok('no celular o botão aparece e não surge rolagem horizontal');
  assert.deepStrictEqual(erros.filter(e => !/favicon/.test(e)), []); ok('sem erros de JavaScript');
  console.log(n + ' testes ok.');
} catch (e) { await pg.screenshot({ path: D + 'falha_ui_copiar.png' }).catch(() => {}); console.log('FALHOU: ' + (e && e.message)); process.exitCode = 1; } finally { await b.close(); await S.parar(); }
