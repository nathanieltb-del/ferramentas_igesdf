// O sw.js de verdade, dentro do Chromium: recebe um push (entregue pelo próprio navegador de teste) e cria o aviso.
import { createRequire } from 'node:module';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const srv = http.createServer((q, s) => { const f = q.url.split('?')[0].replace(/^\//, '') || 'index_teste.html'; if (!fs.existsSync(D + f)) { s.statusCode = 404; return s.end(); } s.setHeader('Content-Type', f.endsWith('.js') ? 'text/javascript' : 'text/html'); s.end(fs.readFileSync(D + f)); });
await new Promise(r => srv.listen(8101, '127.0.0.1', r));
const b = await chromium.launch({ channel: 'chromium' }); const ctx = await b.newContext(); await ctx.grantPermissions(['notifications'], { origin: 'http://127.0.0.1:8101' });
const pg = await ctx.newPage();
try {
  await pg.goto('http://127.0.0.1:8101/index_teste.html');
  await pg.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; });
  const cdp = await ctx.newCDPSession(pg); let regId = '';
  cdp.on('ServiceWorker.workerRegistrationUpdated', e => { if (e.registrations[0]) regId = e.registrations[0].registrationId; });
  await cdp.send('ServiceWorker.enable'); await pg.waitForTimeout(500);
  assert.ok(regId, 'sem registro do sw'); ok('sw.js registrado e ativo no Chromium');
  const versao = await pg.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return await new Promise(res => { const c = new MessageChannel(); c.port1.onmessage = e => res(e.data.versao); r.active.postMessage({ tipo: 'versao' }, [c.port2]); }); });
  assert.strictEqual(versao, '4'); ok('o sw.js responde a versão');
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://127.0.0.1:8101', registrationId: regId, data: 'x' });
  await pg.waitForTimeout(1500);
  const nots = await pg.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return (await r.getNotifications()).map(x => ({ t: x.title, b: x.body, tag: x.tag })); });
  assert.strictEqual(nots.length, 1, JSON.stringify(nots)); assert.strictEqual(nots[0].b, 'Você tem um aviso novo no sistema.'); assert.strictEqual(nots[0].tag, 'aviso-igesdf');
  ok('um push SEM conteúdo chegando ao sw.js cria o aviso do computador, mesmo com a página aberta e à vista');
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://127.0.0.1:8101', registrationId: regId, data: 'x' }); await pg.waitForTimeout(800);
  const n2 = await pg.evaluate(async () => (await (await navigator.serviceWorker.getRegistration()).getNotifications()).length); assert.strictEqual(n2, 1); ok('dois pushes seguidos: um aviso só (o novo troca o anterior)');
  console.log(n + ' testes ok.');
} catch (e) { console.log('FALHOU: ' + (e && e.message)); process.exitCode = 1; } finally { await b.close(); srv.close(); }
