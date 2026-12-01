// Relatório detalhado (v2.4): traz as Observações da nota e a tabela cabe no cartão (só computador, sem celular).
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_relatorio');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados) => { const x = await chamar({ acao, dados, token }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'S' } })).registro;
const ctr = (await api('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '1', DESCRICAO: 'C' } })).registro;
const ofi = (await api('cadastros.criar', { cadastro: 'oficinas', servicos: [srv.ID], dados: { CODIGO: '10', NOME: 'O' } })).registro;
const fo = (await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'OPT JUNTOS TECNOLOGIA E COMUNICACAO LTDA' } })).registro;
const imps = (await api('cadastros.listar', { cadastro: 'impostos' })).registros;
for (const [sg, al] of [['IRRF', '0,015'], ['CSRF', '0,0465']]) await api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: fo.ID, dados: { IMPOSTO_ID: imps.find(i => i.SIGLA === sg).ID, ALIQUOTA: al, TIPO_BASE: 'BRUTO' } });
const OBS = ['Nota do rateio, parte 1 de 3. Conferir com a gerência antes de lançar no MV.', 'Entrega parcial', 'Pagamento condicionado ao aceite da gerência. A nota cobre os serviços de manutenção preventiva de outubro, incluindo a troca de filtros e a revisão dos equipamentos do bloco B. Conferir o valor com o contrato antes de lançar no MV e avisar o setor financeiro FIMDATEXTO.'];
for (const [i, nf] of ['4016', '4023', '4032'].entries())
  await api('notas.criar', { dados: { PROCESSO_SEI: '04016-00155062/2026-87', NUMERO_NF: nf, FORNECEDOR_ID: fo.ID, SERVICO_ID: srv.ID, OFICINA_ID: ofi.ID, CENTRO_CUSTO_ID: ctr.ID, COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-18', DATA_ATESTO: '2026-11-27', VENCIMENTO: '2026-12-27', VALOR_BRUTO: '543,20', OBSERVACOES: OBS[i] } });
const b = await chromium.launch({ channel: 'chromium' });
const largura = process.env.LARG ? [Number(process.env.LARG)] : [1280, 1366, 1536, 1920];
try {
  for (const w of largura) {
    const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
    const pg = await ctx.newPage(); const erros = []; pg.on('pageerror', e => erros.push(String(e)));
    await pg.goto('file://' + D + 'index_teste.html'); await pg.fill('#email', S.email); await pg.fill('#senha', 'Teste2026Forte'); await pg.getByRole('button', { name: 'Entrar' }).click();
    await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });
    await pg.evaluate(() => { location.hash = '#/relatorios'; });
    await pg.getByRole('button', { name: /Relatório detalhado/ }).click();
    await pg.locator('.tabela-relatorio tbody tr').first().waitFor();
    const m = await pg.evaluate(() => {
      const t = document.querySelector('.tabela-relatorio'), cx = t.closest('.painel'), cb = t.closest('.tabela-caixa');
      const tr = t.getBoundingClientRect(), pr = cx.getBoundingClientRect();
      return { tabela: Math.round(tr.right), painel: Math.round(pr.right), caixaRolagem: cb.scrollWidth > cb.clientWidth + 1, cab: [...t.querySelectorAll('th')].map(x => x.textContent), larguras: [...t.querySelectorAll('th')].map(x => x.textContent + ':' + Math.round(x.getBoundingClientRect().width)).join(' | '), estilo: getComputedStyle(t).tableLayout + ' ' + getComputedStyle(t).width, caixa: Math.round(cb.clientWidth), dicaVisivel: !document.querySelector('.dica-rolagem').hidden, caixaDireita: Math.round(cb.getBoundingClientRect().right), alturaLinha: Math.round(t.querySelector('tbody tr').getBoundingClientRect().height) };
    });
    console.log('  largura ' + w + ': tabela termina em ' + m.tabela + ', cartão em ' + m.painel + ', altura da linha ' + m.alturaLinha + (m.caixaRolagem ? ' (rola dentro do cartão)' : ''));
    if (process.env.MEDIR) console.log(m.larguras, m.estilo, m.caixa);
    await pg.screenshot({ path: D + 'p_relatorio_' + w + '.png' });
    assert.ok(m.caixaDireita <= m.painel + 1, 'a caixa da tabela passa da borda do cartão em ' + w + ' px');
    assert.ok(m.tabela <= m.painel + 1 || m.caixaRolagem, 'a tabela passa do cartão e não rola em ' + w + ' px');
    assert.strictEqual(m.dicaVisivel, m.caixaRolagem, 'o aviso de rolagem deve aparecer só quando a tabela rola');
    assert.ok(m.alturaLinha <= 110, 'linha muito alta: ' + m.alturaLinha);
    ok(w + ' px: a tabela fica dentro do cartão (cabe, ou rola dentro dele), linhas de até 110 px');
    if (w === largura[0] || process.env.LARG) {
      assert.ok(m.cab.includes('Observações'), m.cab.join('|')); ok('coluna Observações presente');
      const textos = await pg.locator('.tabela-relatorio tbody tr').allInnerTexts();
      assert.ok(textos.some(t => t.includes('Nota do rateio, parte 1 de 3')) && textos.some(t => t.includes('Entrega parcial')), textos.join('\n')); ok('as observações digitadas na nota aparecem');
    }
    if (w === largura[0] || process.env.LARG) {
      const [dx] = await Promise.all([pg.waitForEvent('download'), pg.getByRole('button', { name: 'Baixar Excel' }).click()]);
      const cx = D + 'rel_teste.xlsx'; await dx.saveAs(cx);
      const { execSync } = await import('node:child_process');
      const xml = execSync('unzip -p ' + cx + ' xl/worksheets/sheet1.xml; unzip -p ' + cx + ' xl/sharedStrings.xml 2>/dev/null || true', { maxBuffer: 20e6 }).toString();
      assert.ok(xml.includes('Observações') && xml.includes('Entrega parcial') && xml.includes('Nota do rateio, parte 1 de 3'), 'Excel sem as observações'); ok('Excel traz a coluna e o texto das observações');
      const [dp] = await Promise.all([pg.waitForEvent('download'), pg.getByRole('button', { name: 'Baixar PDF' }).click()]);
      const cp = D + 'rel_teste.pdf'; await dp.saveAs(cp);
      const txt = execSync('pdftotext -layout ' + cp + ' - 2>/dev/null || true', { maxBuffer: 20e6 }).toString();
      assert.ok(execSync('head -c 5 ' + cp).toString() === '%PDF-', 'PDF inválido');
      assert.ok(txt.replace(/\s+/g, ' ').includes('FIMDATEXTO') && !txt.includes('…') && !txt.includes('...'), 'PDF cortou a observação longa: ' + txt.slice(0, 600));
      assert.ok(txt.includes('Observa') && txt.includes('Entrega parcial'), 'PDF sem as observações: ' + txt.slice(0, 400)); ok('PDF traz a coluna e o texto das observações');
    }
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  }
} finally { await b.close(); await S.parar(); }
console.log('\n' + n + ' ok');
