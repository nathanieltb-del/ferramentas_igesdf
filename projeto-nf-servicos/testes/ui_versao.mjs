// Versão no rodapé: tela e função, com aviso quando a função do Supabase está desatualizada.
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
const V = JSON.parse(fs.readFileSync(new URL('../fonte/versao.json', import.meta.url)));
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_versao');
let r = await S.chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await S.chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
assert.strictEqual(r.dados.versao, V.numero); ok('a função devolve o número da versão (' + V.numero + ') no login e na troca de senha');
const e = await (await fetch(S.url)).json(); assert.strictEqual(e.dados.versao, V.numero); ok('o endereço da função mostra a mesma versão');
const eu = await S.chamar({ acao: 'eu', token: r.dados.token }); assert.strictEqual(eu.dados.versao, V.numero);
const b = await chromium.launch({ channel: 'chromium' });
const pg = await (await b.newContext({ viewport: { width: 1366, height: 850 } })).newPage();
const erros = []; pg.on('pageerror', x => erros.push(String(x))); pg.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
const entrar = async () => { await pg.goto('file://' + D + 'index_teste.html'); await pg.evaluate(() => { sessionStorage.clear(); localStorage.clear(); }); await pg.reload(); await pg.fill('#email', S.email); await pg.fill('#senha', 'Teste2026Forte'); await pg.getByRole('button', { name: 'Entrar' }).click(); await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 }); };
try {
  await pg.goto('file://' + D + 'index_teste.html');
  assert.ok((await pg.locator('.entrada-rodape').innerText()).includes('Versão ' + V.numero)); ok('a tela de entrada mostra "Versão ' + V.numero + '"');
  await entrar();
  const t = await pg.locator('#versao-sistema').innerText(); assert.strictEqual(t, 'Versão ' + V.numero + ' • ' + V.data); assert.strictEqual(await pg.locator('.versao-alerta').count(), 0);
  ok('depois de entrar, o rodapé do menu mostra "' + t + '" e nenhum alerta (tela e função iguais)');
  await pg.screenshot({ path: D + 'p_versao_rodape.png', clip: { x: 0, y: 620, width: 270, height: 230 } });
  await pg.reload(); await pg.getByRole('heading', { name: 'Dashboard' }).waitFor(); assert.strictEqual(await pg.locator('.versao-alerta').count(), 0); ok('ao recarregar a página (sessão guardada), a versão da função continua conferida');
  // função antiga: resposta sem "versao"
  await pg.route('**/*', async rota => { try { const q = rota.request(); if (q.method() !== 'POST') return rota.continue(); const resp = await rota.fetch(); let j; try { j = await resp.json(); } catch (x) { return rota.fulfill({ response: resp }); } if (j && j.dados) delete j.dados.versao; await rota.fulfill({ response: resp, body: JSON.stringify(j) }); } catch (x) { /* página já fechada ou rota já tratada */ } });
  await entrar();
  const alerta = await pg.locator('.versao-alerta').innerText(); assert.ok(/Função no Supabase: versão antiga\. Atualize a função\./.test(alerta), alerta); ok('função antiga (sem número de versão): o rodapé avisa "Atualize a função"');
  await pg.screenshot({ path: D + 'p_versao_alerta.png', clip: { x: 0, y: 600, width: 270, height: 250 } });
  await pg.unroute('**/*');
  await pg.route('**/*', async rota => { try { const q = rota.request(); if (q.method() !== 'POST') return rota.continue(); const resp = await rota.fetch(); let j; try { j = await resp.json(); } catch (x) { return rota.fulfill({ response: resp }); } if (j && j.dados && j.dados.versao) j.dados.versao = '1.5'; await rota.fulfill({ response: resp, body: JSON.stringify(j) }); } catch (x) { /* página já fechada ou rota já tratada */ } });
  await entrar(); assert.ok((await pg.locator('.versao-alerta').innerText()).includes('versão 1.5')); ok('função em outra versão (1.5): o rodapé diz qual é e pede para atualizar');
  assert.deepStrictEqual(erros.filter(x => !/favicon/.test(x)), []); ok('sem erros de JavaScript');
  console.log(n + ' testes ok.');
} catch (x) { await pg.screenshot({ path: D + 'falha_ui_versao.png' }).catch(() => {}); console.log('FALHOU: ' + (x && x.message)); process.exitCode = 1; } finally { await pg.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {}); await b.close(); await S.parar(); }
