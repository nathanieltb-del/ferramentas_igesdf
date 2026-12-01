// Faixa "quem está online" (v2.2): todos os perfis veem contagem e nomes; some no login; para ao sair; cabe no celular.
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_online');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const adm = (await S.sql`select nome from usuarios limit 1`)[0].nome;
const g = await chamar({ acao: 'usuarios.criar', dados: { NOME: 'Ana Lima', EMAIL: 'ana@x.com', PERFIL: 'CONSULTA' }, token });
assert.ok(g.ok, JSON.stringify(g));
let ra = await chamar({ acao: 'entrar', dados: { email: 'ana@x.com', senha: g.dados.senhaTemporaria } });
await chamar({ acao: 'trocarSenha', dados: { senhaAtual: g.dados.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: ra.dados.token });
await S.sql`delete from presenca`;
const entrar = async (b, email, w, h) => {
  const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage();
  await pg.goto('file://' + D + 'index_teste.html');
  assert.strictEqual(await pg.locator('#faixa-online').count(), 0, 'na tela de entrada não há faixa');
  await pg.fill('#email', email); await pg.fill('#senha', 'Teste2026Forte'); await pg.getByRole('button', { name: 'Entrar' }).click();
  await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });
  return { ctx, pg };
};
const b = await chromium.launch();
try {
  const a1 = await entrar(b, S.email, 1366, 900);
  await a1.pg.locator('#faixa-online:not([hidden])').waitFor({ timeout: 8000 });
  assert.strictEqual((await a1.pg.locator('#faixa-online').innerText()).trim(), 'Só você está online agora.'); ok('sozinho: "Só você está online agora."');
  const a2 = await entrar(b, 'ana@x.com', 390, 800);
  await a2.pg.locator('#faixa-online:not([hidden])').waitFor({ timeout: 8000 });
  const t2 = (await a2.pg.locator('#faixa-online').innerText()).trim();
  assert.ok(/^2 pessoas online agora: /.test(t2) && t2.includes('Ana Lima') && t2.includes(adm), t2); ok('perfil Consulta no celular vê: ' + t2);
  assert.strictEqual(await a2.pg.locator('#faixa-online').getAttribute('role'), 'status'); ok('a faixa é anunciada por leitores de tela (role=status)');
  const so = await a2.pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(so.sw <= so.cw + 1, JSON.stringify(so)); ok('celular: sem rolagem horizontal');
  await a1.pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await a1.pg.waitForFunction(() => /^2 pessoas online agora/.test(document.getElementById('faixa-online').innerText));
  ok('o primeiro usuário passa a ver o segundo no próximo ciclo: ' + (await a1.pg.locator('#faixa-online').innerText()).trim());
  await a1.pg.screenshot({ path: D + 'p_online_pc.png' }); await a2.pg.screenshot({ path: D + 'p_online_cel.png' });
  // 5 minutos sem atividade: sai da lista
  await S.sql`update presenca set em = to_char(now() at time zone 'America/Sao_Paulo' - interval '6 minutes', 'YYYY-MM-DD HH24:MI:SS') where usuario_id = (select id from usuarios where email = 'ana@x.com')`;
  await a1.pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await a1.pg.waitForFunction(() => document.getElementById('faixa-online').innerText.trim() === 'Só você está online agora.');
  ok('sem atividade há 6 minutos, a pessoa sai da lista');
  let chamadas = 0; a2.pg.on('request', q => { if ((q.postData() || '').includes('online.listar')) chamadas++; });
  // sair para o login: o temporizador para e a faixa some
  await a2.pg.getByRole('button', { name: 'Menu' }).click(); await a2.pg.getByRole('button', { name: 'Sair' }).click();
  await a2.pg.getByRole('button', { name: 'Entrar' }).waitFor();
  await a2.pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await a2.pg.waitForTimeout(600);
  assert.strictEqual(chamadas, 0); assert.strictEqual(await a2.pg.locator('#faixa-online').count(), 0); ok('ao sair, a faixa some e não há mais consultas de online');
  await a1.ctx.close(); await a2.ctx.close();
  console.log('\n' + n + ' ok, 0 falhou');
} finally { await b.close(); await S.parar(); }
