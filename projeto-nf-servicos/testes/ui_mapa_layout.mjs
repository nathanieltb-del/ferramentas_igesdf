// Layout do Mapa (v2.0): sem rolagem horizontal e sem sobreposição, no computador e no celular.
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_mapa_layout');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados) => { const x = await chamar({ acao, dados, token }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const dia = k => { const d = new Date(); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().substring(0, 10); };
const tipo = (await S.sql`select id from tipos_processo limit 1`)[0].id;
await api('cadastros.criar', { cadastro: 'unidades_sei', dados: { NOME: 'NUCON' } });
const un = (await S.sql`select id from unidades_sei limit 1`)[0].id;
// muitas fases, tipos, unidades e etiquetas com nomes longos (o painel é dinâmico: precisa aguentar)
const fasesLongas = [];
for (let k = 1; k <= 8; k++) fasesLongas.push((await api('mapa.criar_item', { item: 'fase', NOME: 'Aguardando manifestação conjunta da Superintendência e da Diretoria ' + k, GRUPO: k % 3 === 0 ? 'SUSPENSO' : 'EM_CURSO' })).item.id);
const tipoLongo = (await api('mapa.criar_item', { item: 'tipo', NOME: 'Processo de aquisição de equipamentos médico-hospitalares de alta complexidade' })).item.id;
const unLonga = (await api('mapa.criar_item', { item: 'unidade', NOME: 'SUPERINTENDENCIA-ADMINISTRATIVA-E-FINANCEIRA' })).item.id;
const etqLonga = (await api('mapa.criar_item', { item: 'etiqueta', NOME: 'ACOMPANHAMENTO ESPECIAL DE CONTRATOS CONTINUADOS' })).item.id;
for (let k = 1; k <= 6; k++) await api('mapa.criar', { dados: { NUMERO_SEI: '04016-00130700/2026-0' + k, ASSUNTO: 'Normatizar o fluxo de tramitação de processos no âmbito da Superintendência, com prazo e documentos pendentes ' + k, PRAZO: dia(k === 1 ? -3 : k), TIPO_ID: k % 2 ? tipo : tipoLongo, UNIDADE_ID: k % 3 ? un : unLonga, ETIQUETA_ID: etqLonga, FASE_ID: fasesLongas[k], PRIORIDADE: k % 2 ? 'ALTA' : 'MEDIA', PALAVRA_CHAVE: 'tramitação, fluxo', OBSERVACAO: 'Observação longa para testar a quebra de linha na célula do assunto, sem estourar a largura.' } });
const b = await chromium.launch();
try {
  for (const [nome, w, h] of [['pc', 1366, 900], ['cel', 390, 800]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage();
    await pg.goto('file://' + D + 'index_teste.html'); await pg.fill('#email', S.email); await pg.fill('#senha', 'Teste2026Forte'); await pg.getByRole('button', { name: 'Entrar' }).click();
    await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });
    for (const rota of ['mapa/painel', 'mapa/processos', 'mapa/alertas', 'manutencao/fases_processo']) {
      await pg.evaluate(x => { location.hash = '#/' + x; }, rota); await pg.waitForTimeout(900);
      const so = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      if (so.sw > so.cw + 1) {
        await pg.screenshot({ path: D + 'falha_layout_' + nome + '.png', fullPage: true });
        const culpados = await pg.evaluate(() => [...document.querySelectorAll('#conteudo *')].reverse().filter(e => !e.closest('thead') && (e.getBoundingClientRect().right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1)).slice(0, 6).map(e => e.tagName + '.' + e.className + ' ws=' + getComputedStyle(e).whiteSpace + ' sw=' + e.scrollWidth + '/' + e.clientWidth + ' ' + (e.textContent || '').slice(0, 30)));
        assert.fail(nome + ' ' + rota + ' rolagem horizontal ' + JSON.stringify(so) + ' ' + JSON.stringify(culpados));
      }
      await pg.screenshot({ path: D + 'p_layout_' + nome + '_' + rota.replace('/', '_') + '.png', fullPage: true });
    }
    ok(nome + ': painel, processos, alertas e fases sem rolagem horizontal');
    await pg.evaluate(() => { location.hash = '#/mapa/processos'; }); await pg.waitForTimeout(700);
    const fecharAviso = async () => { if (await pg.locator('#aviso-mapa').count()) { await pg.locator('#aviso-mapa').getByRole('button', { name: 'Fechar' }).click(); await pg.waitForTimeout(200); } };
    await fecharAviso();
    await pg.getByRole('button', { name: 'Novo processo' }).click(); await pg.locator('#mp-sei').waitFor();
    const caixa = await pg.evaluate(() => { const d = document.querySelector('dialog'); const q = d.getBoundingClientRect(); return { w: q.width, vw: innerWidth, sw: d.scrollWidth, cw: d.clientWidth }; });
    assert.ok(caixa.w <= caixa.vw + 1 && caixa.sw <= caixa.cw + 1, nome + ' formulário ' + JSON.stringify(caixa));
    const fora = await pg.evaluate(() => [...document.querySelectorAll('dialog input, dialog select, dialog textarea')].filter(e => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.right > innerWidth + 1 || q.left < -1); }).map(e => e.id));
    assert.deepStrictEqual(fora, [], nome + ' campos fora da tela');
    await pg.screenshot({ path: D + 'p_layout_' + nome + '_form.png' });
    ok(nome + ': o formulário cabe na tela e nenhum campo fica cortado');
    // os botões "Novo" ao lado das listas ficam na mesma linha da lista e a janela de criar item cabe na tela
    const lado = await pg.evaluate(() => ['mp-tipo', 'mp-unidade', 'mp-fase', 'mp-etiqueta'].map(id => { const s = document.getElementById(id).getBoundingClientRect(), b = document.getElementById(id).parentElement.querySelector('button').getBoundingClientRect(); return { id, mesmaLinha: Math.abs(s.top - b.top) < 6, cabe: b.right <= innerWidth + 1 && s.width > 80 }; }));
    assert.ok(lado.every(x => x.mesmaLinha && x.cabe), nome + ' botão Novo ' + JSON.stringify(lado));
    await pg.getByRole('button', { name: 'Criar uma fase' }).click(); await pg.locator('#ni-nome').waitFor();
    const mini = await pg.evaluate(() => { const d = [...document.querySelectorAll('dialog')].pop(); const q = d.getBoundingClientRect(); return { w: q.width, vw: innerWidth, sw: d.scrollWidth, cw: d.clientWidth, h: q.height, vh: innerHeight }; });
    assert.ok(mini.w <= mini.vw + 1 && mini.sw <= mini.cw + 1 && mini.h <= mini.vh, nome + ' janela de criar item ' + JSON.stringify(mini));
    await pg.screenshot({ path: D + 'p_layout_' + nome + '_novo_item.png' });
    await pg.getByRole('button', { name: 'Cancelar' }).last().click();
    ok(nome + ': o botão Novo fica ao lado da lista e a janela de criar item cabe na tela');
    await ctx.close();
  }
} catch (e) { console.error('FALHOU:', e.message); process.exitCode = 1; } finally { await b.close(); await S.parar(); }
