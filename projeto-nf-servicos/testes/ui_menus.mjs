import { createRequire } from 'node:module';
import { subirServidor } from '/home/claude/supabase/testes/servidor_deno.mjs';
const require = createRequire('/opt/npm-tools/');
const { chromium } = require('playwright');
const DEMORA = 1500;
const S = await subirServidor('nf_ui_menus'); const email = S.email; const run = p => S.chamar(p);
let r = await run({ acao: 'entrar', dados: { email, senha: S.senhaTemporaria } });
r = await run({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1366, height: 800 } })).newPage();
let viagens = [];
await p.route('http://127.0.0.1:8000/**', async rota => { const c = JSON.parse(rota.request().postData()); viagens.push(c.acao === 'lote' ? 'lote[' + c.dados.pedidos.map(x => x.acao).join(',') + ']' : c.acao); await new Promise(x => setTimeout(x, DEMORA)); await rota.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(await run(c)) }); });
await p.goto('file://' + (process.env.ARQ || '/home/claude/supabase/build/index_teste.html'));
await p.fill('#email', email); await p.fill('#senha', 'Teste2026Forte'); await p.getByRole('button', { name: 'Entrar' }).click();
await p.getByRole('heading', { name: 'Dashboard' }).waitFor();
const rotas = ['dashboard', 'diario', 'notas', 'relatorios', 'manutencao/fornecedores', 'manutencao/servicos', 'manutencao/fornecedores/tributacao', 'admin', 'uso'];
const medir = async (r) => { viagens = []; const t = Date.now(); await p.evaluate(h => { location.hash = '#/' + h; }, r); await p.waitForTimeout(60);
  await p.waitForFunction(() => !document.body.innerText.includes('Carregando…') && !document.body.classList.contains('ocupado') || false, null, { timeout: 30000 }).catch(() => {}); 
  // espera o conteúdo sair do "Carregando…" (a barra "ocupado" pode continuar por conferência discreta)
  await p.waitForFunction(() => !document.querySelector('#conteudo, main, #raiz')?.innerText.includes('Carregando…'), null, { timeout: 30000 }).catch(() => {});
  return Date.now() - t; };
const fase = async (titulo, espera) => { console.log('\n' + titulo); await p.waitForTimeout(espera);
  for (const r of rotas) { const ms = await medir(r); console.log('  ' + r.padEnd(40) + ms + ' ms   viagens: ' + (viagens.join(' | ') || '—')); } };
const modo = process.env.MODO || 'normal';
if (modo === 'imediato') { await fase('A0) trocando de menu logo depois do login (sem esperar)', 0); }
else {
  await fase('A) 3 s depois do login', 3000);
  await p.waitForTimeout(6000);
  console.log('\nC) depois de UMA gravação (criar colaborador)');
  await p.evaluate(h => { location.hash = '#/' + h; }, 'manutencao/colaboradores'); await p.waitForTimeout(500);
  await p.getByRole('button', { name: /Nov[oa]/ }).first().click();
  await p.locator('dialog input').first().fill('Teste Menu');
  await p.screenshot({path:'/home/claude/importar_ui/t_supabase/dlg.png'}); console.log(await p.locator('dialog').innerText()); await p.locator('dialog button[type=submit]').click();
  await p.locator('dialog').waitFor({ state: 'detached', timeout: 20000 });
  await fase('C) volta aos menus logo após gravar', 200);
  await fase('D) segunda volta depois da gravação', 3000);
}
await b.close(); await S.parar();
