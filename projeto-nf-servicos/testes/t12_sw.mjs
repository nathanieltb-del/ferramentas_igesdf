// sw.js (o arquivo que roda no navegador): testado num "navegador de mentira".
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const codigo = fs.readFileSync(new URL('../fonte/sw.js', import.meta.url), 'utf8');

function criar(janelas) {
  const ouvintes = {}; const avisos = []; const abertas = []; const mensagens = [];
  const jan = janelas.map((j, i) => ({ ...j, id: i, focus: async function () { this.focou = true; }, postMessage: m => mensagens.push([i, m]) }));
  const self = {
    addEventListener: (t, f) => { ouvintes[t] = f; },
    skipWaiting: () => {}, clients: { claim: async () => {}, matchAll: async () => jan, openWindow: async u => { abertas.push(u); } },
    registration: { showNotification: async (t, o) => { avisos.push([t, o]); } }
  };
  vm.runInNewContext(codigo, { self, console });
  const disparar = async (tipo, extra = {}) => { let p; ouvintes[tipo]({ waitUntil: x => { p = x; }, ...extra }); await p; };
  return { disparar, avisos, abertas, mensagens, jan };
}

let c = criar([]);
await c.disparar('push');
assert.strictEqual(c.avisos.length, 1); assert.strictEqual(c.avisos[0][1].body, 'Você tem um aviso novo no sistema.'); assert.strictEqual(c.avisos[0][1].tag, 'aviso-igesdf');
ok('sem nenhuma aba aberta: mostra o aviso do computador, com texto fixo');

c = criar([{ visibilityState: 'visible', focused: true }]);
await c.disparar('push');
assert.strictEqual(c.avisos.length, 1); assert.strictEqual(JSON.stringify(c.mensagens), JSON.stringify([[0, { tipo: 'push-diario' }], [0, { tipo: 'push-aviso' }]]));
ok('sistema aberto e em uso: mostra o aviso do computador e manda a tela consultar na hora (popup sem esperar o minuto)');

c = criar([{ visibilityState: 'hidden', focused: false }]);
await c.disparar('push');
assert.strictEqual(c.avisos.length, 1); assert.strictEqual(c.mensagens.length, 2);
ok('aba em segundo plano: mostra o aviso do computador e também avisa a tela');

let fechou = false;
c = criar([]); await c.disparar('notificationclick', { notification: { close: () => { fechou = true; } } });
assert.ok(fechou); assert.deepStrictEqual(c.abertas, ['./']);
ok('clicar no aviso sem aba aberta: abre o sistema (a própria tela mostra o que há de novo)');

c = criar([{ visibilityState: 'hidden', focused: false }, { visibilityState: 'visible', focused: false }]);
await c.disparar('notificationclick', { notification: { close: () => {} } });
assert.strictEqual(c.abertas.length, 0); assert.ok(c.jan[1].focou && !c.jan[0].focou); assert.strictEqual(JSON.stringify(c.mensagens.at(-1)), JSON.stringify([1, { tipo: 'abrir-aviso' }]));
ok('clicar no aviso com aba aberta: traz a aba para frente e manda a tela conferir os avisos');
console.log(n + ' testes ok.');
