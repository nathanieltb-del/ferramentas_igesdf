// Painel do administrador (v2.1): só o administrador vê; cartões, espaço, backup, rotina, gráfico de uso; sem rolagem horizontal no computador e no celular.
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_painel');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados) => { const x = await chamar({ acao, dados, token }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
// um gestor, para provar que ele não vê o painel
const g = await api('usuarios.criar', { NOME: 'Gil', EMAIL: 'gil@x.com', PERFIL: 'GESTOR' });
let rg = await chamar({ acao: 'entrar', dados: { email: 'gil@x.com', senha: g.senhaTemporaria } });
await chamar({ acao: 'trocarSenha', dados: { senhaAtual: g.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: rg.dados.token });
// um pouco de uso, com um erro, para o gráfico ter barras
for (let k = 0; k < 5; k++) await chamar({ acao: 'usuarios.listar', dados: {}, token });
await chamar({ acao: 'mapa.criar', dados: { dados: {} }, token });
await api('backup.exportar', {});
// dias antigos de uso (o gráfico precisa mostrar vários dias)
for (let k = 1; k <= 9; k++) {
  const d = new Date(); d.setUTCDate(d.getUTCDate() - k);
  await S.sql`insert into uso (dia, pedidos, ms_total, ms_max, erros) values (${d.toISOString().substring(0, 10)}, ${k * 7}, ${k * 4000}, ${k * 900}, ${k === 3 ? 2 : 0}) on conflict (dia) do nothing`;
}
const b = await chromium.launch();
try {
  for (const [nome, w, h] of [['pc', 1366, 900], ['cel', 390, 800]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage();
    await pg.goto('file://' + D + 'index_teste.html'); await pg.fill('#email', S.email); await pg.fill('#senha', 'Teste2026Forte'); await pg.getByRole('button', { name: 'Entrar' }).click();
    await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });
    await pg.evaluate(() => { location.hash = '#/manutencao'; });
    await pg.getByRole('link', { name: /Painel do administrador/ }).first().waitFor(); ok(nome + ': o administrador vê "Painel do administrador" em Manutenção');
    await pg.evaluate(() => { location.hash = '#/manutencao/painel'; });
    await pg.getByRole('heading', { name: 'Painel do administrador' }).waitFor();
    await pg.getByText('Espaço usado no banco').waitFor(); await pg.getByRole('heading', { name: 'Espaço do banco' }).waitFor(); await pg.getByRole('heading', { name: 'Backup' }).waitFor();
    await pg.getByRole('heading', { name: 'Aviso diário de prazos do Mapa' }).waitFor(); await pg.getByRole('heading', { name: 'Uso por dia' }).waitFor();
    await pg.locator('svg.painel-grafico rect').first().waitFor();
    ok(nome + ': cartões, espaço, backup, rotina e gráfico de uso aparecem');
    const corpo = (await pg.locator('#conteudo').innerText()).replace(/\s+/g, ' ');
    assert.ok(/MB|kB/.test(corpo) && /de 500 MB/.test(corpo), corpo.slice(0, 300)); ok(nome + ': espaço em MB com o limite de 500 MB');
    assert.ok(/Em dia/.test(corpo) && /Último backup baixado à mão/.test(corpo), 'backup em dia depois de baixar um'); ok(nome + ': backup aparece em dia depois de baixar um');
    assert.ok(/Ainda não/.test(corpo) && /Sem execução/.test(corpo), 'rotina sem execução'); ok(nome + ': rotina sem execução avisa que ainda não rodou');
    assert.ok(/Não consegui ler o agendamento/.test(corpo), 'sem agendador'); ok(nome + ': sem agendador no banco, a tela explica em vez de quebrar');
    const barras = await pg.locator('svg.painel-grafico rect').count(); assert.ok(barras >= (w < 600 ? 5 : 10), 'barras: ' + barras); ok(nome + ': gráfico com ' + barras + ' barras');
    assert.ok(/Dias com erro/.test(corpo)); ok(nome + ': os dias com erro são listados em texto (não só pela cor)');
    const so = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(so.sw <= so.cw + 1, 'rolagem horizontal ' + JSON.stringify(so)); ok(nome + ': sem rolagem horizontal');
    await pg.getByText('Ver a tabela de cada dia').click(); await pg.locator('details table tbody tr').first().waitFor();
    await pg.getByRole('button', { name: 'Atualizar' }).click(); await pg.getByText('Espaço usado no banco').waitFor(); ok(nome + ': botão Atualizar recarrega');
    await pg.evaluate(() => { location.hash = '#/uso'; }); await pg.getByRole('heading', { name: 'Painel do administrador' }).waitFor(); ok(nome + ': o endereço antigo #/uso leva ao painel');
    await pg.screenshot({ path: D + 'p_painel_' + nome + '.png', fullPage: true });
    await ctx.close();
  }
  // gestor: não vê o item e a rota fica sem permissão
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const pg = await ctx.newPage();
  await pg.goto('file://' + D + 'index_teste.html'); await pg.fill('#email', 'gil@x.com'); await pg.fill('#senha', 'Teste2026Forte'); await pg.getByRole('button', { name: 'Entrar' }).click();
  await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });
  await pg.evaluate(() => { location.hash = '#/manutencao'; }); await pg.getByRole('heading', { name: 'Manutenção' }).waitFor();
  assert.strictEqual(await pg.getByText('Painel do administrador').count(), 0); ok('gestor: não vê o painel no menu nem na tela Manutenção');
  await pg.evaluate(() => { location.hash = '#/manutencao/painel'; }); await pg.waitForTimeout(700);
  assert.strictEqual(await pg.getByRole('heading', { name: 'Painel do administrador' }).count(), 0); ok('gestor: abrir o endereço do painel não mostra nada');
  await ctx.close();
  console.log('\n' + n + ' ok, 0 falhou');
} finally { await b.close(); await S.parar(); }
