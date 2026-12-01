// Tela do aviso no computador (push): convite, botão, registro do computador, desligar, recados do sw.js.
// O navegador de teste não tem acesso ao serviço de push do Google; por isso o "subscribe" é de mentira.
// O resto é de verdade: a página sai de um servidor http local, o sw.js é registrado de verdade e o servidor é a função real.
process.env.NF_PUSH_LOCAL = '1';
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);

const pagina = http.createServer((q, s) => {
  const f = q.url.split('?')[0].replace(/^\//, '') || 'index_teste.html';
  if (!fs.existsSync(D + f)) { s.statusCode = 404; return s.end(); }
  s.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8'); s.end(fs.readFileSync(D + f));
});
await new Promise(r => pagina.listen(8100, '127.0.0.1', r));
const recebidos = [];
const falso = http.createServer((q, s) => { recebidos.push(q.url); s.statusCode = 201; s.end(); });
await new Promise(r => falso.listen(9911, '127.0.0.1', r));

const S = await subirServidor('nf_ui_push');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados, tk = token) => { const x = await chamar({ acao, dados, token: tk }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'S' } })).registro;
const forn = (await api('cadastros.criar', { cadastro: 'fornecedores', dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' }, servicos: [srv.ID] })).registro;
const ana = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Ana' } })).registro;
const semCol = await api('usuarios.criar', { NOME: 'Sem Colaborador', EMAIL: 'sem@x.com', PERFIL: 'OPERADOR' });
const cu = await api('usuarios.criar', { NOME: 'Ana Souza', EMAIL: 'ana@x.com', PERFIL: 'OPERADOR' });
const idAna = (await S.sql`select id from usuarios where email = 'ana@x.com'`)[0].id;
await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: ana.ID, dados: { USUARIO_ID: idAna } });
const sei = k => '04016-00130700/2026-' + String(k).padStart(2, '0');

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 850 } });
await ctx.addInitScript(() => {
  window.__notif = [];
  window.Notification = class { constructor(t, o) { window.__notif.push({ t, o }); } static requestPermission() { Notification.permission = 'granted'; return Promise.resolve('granted'); } close() {} };
  Notification.permission = localStorage.getItem('__perm') || 'default';
  const guardada = () => { try { return JSON.parse(localStorage.getItem('__sub') || 'null'); } catch (e) { return null; } };
  window.__subs = 0;
  PushManager.prototype.getSubscription = async function () { const g = guardada(); return g ? { endpoint: g.endpoint, options: { applicationServerKey: new Uint8Array(g.key).buffer }, unsubscribe: async () => { localStorage.removeItem('__sub'); return true; } } : null; };
  PushManager.prototype.subscribe = async function (o) {
    window.__subs++; const key = Array.from(new Uint8Array(o.applicationServerKey));
    const g = { endpoint: 'http://127.0.0.1:9911/pc-da-ana-' + 'x'.repeat(30), key }; localStorage.setItem('__sub', JSON.stringify(g));
    return { endpoint: g.endpoint, options: { applicationServerKey: new Uint8Array(key).buffer }, unsubscribe: async () => { localStorage.removeItem('__sub'); return true; } };
  };
});
const pg = await ctx.newPage();
const erros = []; pg.on('pageerror', e => erros.push(String(e))); pg.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
const URL_ = 'http://127.0.0.1:8100/index_teste.html';
const entrar = async (email, senha) => { await pg.goto(URL_); await pg.fill('#email', email); await pg.fill('#senha', senha); await pg.getByRole('button', { name: 'Entrar' }).click(); };
const listaDe = async () => { const l = await S.sql`select valor from config where chave = ${'push_u:' + idAna}`; return l.length ? JSON.parse(l[0].valor) : []; };
try {
  // usuário sem colaborador: nada de convite nem botão
  const c2 = await ctx.newPage(); await c2.goto(URL_); await c2.fill('#email', 'sem@x.com'); await c2.fill('#senha', semCol.senhaTemporaria); await c2.getByRole('button', { name: 'Entrar' }).click();
  await c2.locator('#atual').waitFor({ timeout: 8000 }); await c2.fill('#atual', semCol.senhaTemporaria); await c2.fill('#nova', 'Senha2026Forte'); await c2.fill('#repetir', 'Senha2026Forte'); await c2.getByRole('button', { name: 'Salvar nova senha' }).click();
  await c2.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 10000 }); await c2.waitForTimeout(800);
  assert.strictEqual(await c2.locator('#convite-aviso').count(), 0); assert.ok(await c2.locator('#botao-push').isVisible());
  ok('quem não está ligado a um colaborador não vê o convite do Diário, mas vê o botão de avisos (serve aos avisos do Mapa de processos)'); await c2.close();

  // Ana entra: convite -> ativar -> o computador é registrado no servidor
  await entrar('ana@x.com', cu.senhaTemporaria); await pg.locator('#atual').waitFor({ timeout: 8000 });
  await pg.fill('#atual', cu.senhaTemporaria); await pg.fill('#nova', 'Senha2026Forte'); await pg.fill('#repetir', 'Senha2026Forte'); await pg.getByRole('button', { name: 'Salvar nova senha' }).click();
  await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 10000 });
  await pg.locator('#convite-aviso').waitFor({ timeout: 8000 });
  assert.ok((await pg.locator('#convite-aviso').innerText()).includes('mesmo com o sistema fechado')); assert.ok(await pg.locator('#botao-push').isVisible());
  assert.strictEqual((await pg.locator('#botao-push').innerText()).trim(), 'Ligar avisos neste computador');
  ok('Ana (ligada ao colaborador) vê o convite e o botão "Ligar avisos neste computador"');
  await pg.getByRole('button', { name: 'Ativar o aviso' }).click();
  await pg.waitForFunction(() => document.getElementById('botao-push').textContent.includes('ligados'), null, { timeout: 8000 });
  const l1 = await listaDe(); assert.strictEqual(l1.length, 1); assert.ok(l1[0].startsWith('http://127.0.0.1:9911/pc-da-ana-'));
  const chave = (await S.sql`select valor from config where chave = 'vapid'`)[0].valor; const pub = JSON.parse(chave).publica;
  const usada = await pg.evaluate(() => JSON.parse(localStorage.getItem('__sub')).key); assert.strictEqual(Buffer.from(usada).toString('base64url'), pub);
  ok('ao ativar: a tela pede o push com a chave do servidor e o computador é registrado para a Ana; o botão mostra "ligados"');
  const sw = await pg.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? r.scope : ''; });
  assert.ok(sw.endsWith('/'), sw); ok('o sw.js foi registrado de verdade (escopo ' + sw + ')');

  // o servidor manda o push quando o administrador entrega um processo
  recebidos.length = 0;
  await api('diario.criar', { dados: { PROCESSO_SEI: sei(1), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: ana.ID } });
  assert.strictEqual(recebidos.length, 1); ok('o administrador entrega um processo e o servidor manda 1 push para o computador da Ana');

  // recado do sw.js: a tela consulta na hora e mostra o popup
  await api('diario.criar', { dados: { PROCESSO_SEI: sei(2), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: ana.ID } });
  await pg.evaluate(() => { window.dispatchEvent(new Event('focus')); const ev = new MessageEvent('message', { data: { tipo: 'push-diario' } }); navigator.serviceWorker.onmessage(ev); });
  await pg.locator('#aviso-processos').waitFor({ timeout: 8000 });
  assert.ok((await pg.locator('#aviso-processos').innerText()).includes(sei(2)) && (await pg.locator('#aviso-processos').innerText()).includes(sei(1))); ok('recado "chegou processo" do sw.js: a tela consulta na hora e mostra o popup, sem esperar o minuto');
  await pg.getByRole('button', { name: 'Fechar' }).click();
  await pg.evaluate(() => { location.hash = '#/notas'; });
  await pg.evaluate(() => navigator.serviceWorker.onmessage(new MessageEvent('message', { data: { tipo: 'abrir-diario' } })));
  await pg.waitForFunction(() => location.hash === '#/diario', null, { timeout: 5000 }); ok('recado "clicaram no aviso": a tela abre o Diário');

  // recarregar: sincroniza sozinho sem criar outro registro
  await pg.evaluate(() => localStorage.setItem('__perm', 'granted'));
  await pg.reload(); await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 10000 }).catch(() => {});
  await pg.waitForFunction(() => document.getElementById('botao-push') && document.getElementById('botao-push').textContent.includes('ligados'), null, { timeout: 8000 });
  assert.strictEqual((await listaDe()).length, 1); assert.strictEqual(await pg.evaluate(() => window.__subs), 0);
  ok('ao entrar de novo: o botão já aparece "ligados", sem pedir de novo e sem duplicar o computador');

  // botão "Testar aviso"
  assert.ok(await pg.locator('#botao-push-teste').isVisible());
  recebidos.length = 0; await pg.locator('#botao-push-teste').click();
  await pg.getByText('Aviso de teste entregue ao serviço do navegador. O navegador').first().waitFor({ timeout: 15000 });
  assert.strictEqual(recebidos.length, 1);
  const texto = await pg.getByText('Aviso de teste entregue ao serviço do navegador. O navegador').first().innerText();
  assert.ok(/não tem nenhum aviso aberto/.test(texto), texto);   // o push de mentira não passa pelo sw.js, então o navegador não criou nada: o diagnóstico percebe
  ok('botão "Testar aviso": o servidor manda 1 push; a tela confere a versão do sw.js e diz onde o aviso parou (aqui: o navegador não criou aviso)');
  await pg.screenshot({ path: D + 'p_push_botao.png' });
  // desligar
  await pg.locator('#botao-push').click();
  await pg.waitForFunction(() => document.getElementById('botao-push').textContent.includes('Ligar'), null, { timeout: 8000 });
  assert.strictEqual((await listaDe()).length, 0); assert.strictEqual(await pg.evaluate(() => localStorage.getItem('__sub')), null);
  recebidos.length = 0; await api('diario.criar', { dados: { PROCESSO_SEI: sei(3), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: ana.ID } });
  assert.strictEqual(recebidos.length, 0); ok('desligar: o computador sai da lista e o servidor para de mandar');

  // celular: o botão cabe
  await pg.setViewportSize({ width: 390, height: 800 });
  assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 391)); ok('no celular não surge rolagem horizontal');
  assert.deepStrictEqual(erros.filter(e => !/favicon/.test(e)), []); ok('sem erros de JavaScript');
  console.log(n + ' testes ok.');
} catch (e) {
  await pg.screenshot({ path: D + 'falha_ui_push.png' }).catch(() => {});
  console.log('FALHOU: ' + (e && e.message)); process.exitCode = 1;
} finally { await b.close(); await S.parar(); pagina.close(); falso.close(); }
