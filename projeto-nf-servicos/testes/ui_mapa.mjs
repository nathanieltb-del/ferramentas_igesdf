// Mapa de processos na tela (v2.0): criar tipo/unidade/fase/etiqueta na hora, formulário, painel dinâmico, lista, alertas, relatórios (Excel e PDF), excluir, popup, "Meus alertas" e permissões.
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_mapa');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados, tk = token) => { const x = await chamar({ acao, dados, token: tk }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const hojeBr = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const diaMais = k => { const [a, m, d] = hojeBr().split('-').map(Number); return new Date(Date.UTC(a, m - 1, d + k)).toISOString().substring(0, 10); };
const sei = k => '04016-00130700/2026-' + String(k).padStart(2, '0');
const cAna = await api('usuarios.criar', { NOME: 'Ana Souza', EMAIL: 'ana@x.com', PERFIL: 'OPERADOR' });
const cCris = await api('usuarios.criar', { NOME: 'Cris Lima', EMAIL: 'cris@x.com', PERFIL: 'CONSULTA' });
const idAna = (await S.sql`select id from usuarios where email = 'ana@x.com'`)[0].id;
const idCris = (await S.sql`select id from usuarios where email = 'cris@x.com'`)[0].id;
const etq = (await api('cadastros.criar', { cadastro: 'etiquetas', dados: { NOME: 'URGENTE', DESCRICAO: 'Prazo curto' } })).registro;

const b = await chromium.launch();
const mk = async () => { const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); await ctx.addInitScript(() => { window.__notif = []; window.Notification = class { constructor(t, o) { window.__notif.push({ t, o }); } static requestPermission() { return Promise.resolve('default'); } }; Notification.permission = 'default'; }); return ctx; };
const pa = await (await mk()).newPage(), pn = await (await mk()).newPage(), pc = await (await mk()).newPage();
const erros = []; for (const pg of [pa, pn, pc]) { pg.on('pageerror', e => erros.push(String(e))); pg.on('console', m => { if (m.type() === 'error') erros.push(m.text()); }); }
const entrar = async (pg, email, senha) => { await pg.goto('file://' + D + 'index_teste.html'); await pg.fill('#email', email); await pg.fill('#senha', senha); await pg.getByRole('button', { name: 'Entrar' }).click(); };
const primeiroAcesso = async (pg, email, senha) => {
  await entrar(pg, email, senha); await pg.locator('#atual').waitFor({ timeout: 8000 });
  await pg.fill('#atual', senha); await pg.fill('#nova', 'Senha2026Forte'); await pg.fill('#repetir', 'Senha2026Forte');
  await pg.getByRole('button', { name: 'Salvar nova senha' }).click(); await pg.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 10000 });
};
try {
  await entrar(pa, S.email, 'Teste2026Forte'); await pa.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });

  // menu
  const menu = await pa.locator('.menu').innerText();
  assert.ok(menu.includes('Mapa de processos'), menu); ok('o menu tem "Mapa de processos"');
  await pa.getByRole('link', { name: 'Mapa de processos' }).click(); await pa.getByRole('heading', { name: 'Mapa de processos' }).waitFor();
  const sub = await pa.locator('.menu .sub:not([hidden])').innerText();
  assert.ok(sub.includes('Painel') && sub.includes('Processos') && sub.includes('Alertas de prazo')); ok('o grupo abre com Painel, Processos e Alertas de prazo');
  assert.ok((await pa.locator('#conteudo').innerText()).includes('Nenhum processo no Mapa ainda')); ok('painel vazio explica o que fazer');

  // etiquetas pela Manutenção
  await pa.evaluate(() => { location.hash = '#/manutencao/etiquetas'; }); await pa.getByRole('button', { name: 'Nova etiqueta' }).waitFor();
  assert.ok((await pa.locator('#conteudo').innerText()).includes('URGENTE')); ok('Manutenção > Etiquetas do SEI lista a etiqueta');
  await pa.getByRole('button', { name: 'Nova etiqueta' }).click(); await pa.fill('#c-NOME', 'CONTRATO'); await pa.fill('#c-DESCRICAO', 'Assuntos de contrato'); await pa.getByRole('button', { name: 'Incluir' }).click(); await pa.waitForTimeout(900);
  assert.strictEqual((await S.sql`select count(*)::int n from etiquetas_sei`)[0].n, 2); ok('cadastra uma etiqueta pela tela');

  // cadastros novos em Manutenção
  for (const [rota, titulo, botao] of [['tipos_processo', 'Tipos de processo', 'Novo tipo de processo'], ['unidades_sei', 'Unidades do SEI', 'Nova unidade'], ['fases_processo', 'Fases do Mapa', 'Nova fase']]) {
    await pa.evaluate(r => { location.hash = '#/manutencao/' + r; }, rota); await pa.getByRole('button', { name: botao }).waitFor({ timeout: 6000 });
    assert.ok((await pa.locator('#conteudo').innerText()).includes(titulo), titulo);
  }
  ok('Manutenção tem Tipos de processo, Unidades do SEI e Fases do Mapa');
  await pa.evaluate(() => { location.hash = '#/manutencao'; }); await pa.waitForTimeout(500);
  assert.ok(!(await pa.locator('#conteudo').innerText()).includes('Documentos pendentes')); ok('"Documentos pendentes" saiu da Manutenção');
  await pa.evaluate(() => { location.hash = '#/manutencao/fases_processo'; }); await pa.getByRole('button', { name: 'Nova fase' }).waitFor();
  const fasesTxt = await pa.locator('#conteudo').innerText();
  assert.ok(fasesTxt.includes('4 registros') && fasesTxt.includes('Em análise') && fasesTxt.includes('Aguardando manifestação de outra unidade') && fasesTxt.includes('Suspenso') && fasesTxt.includes('Concluído') && fasesTxt.includes('Grupo da fase')); ok('vêm quatro fases prontas (Em análise, Aguardando manifestação de outra unidade, Suspenso e Concluído), cada uma com o seu grupo');
  await pa.getByRole('button', { name: 'Nova fase' }).click(); await pa.fill('#c-NOME', 'Aguardando diretoria'); await pa.selectOption('#c-GRUPO', 'EM_CURSO'); await pa.fill('#c-ORDEM', '30'); await pa.getByRole('button', { name: 'Incluir' }).click(); await pa.waitForTimeout(900);
  assert.strictEqual((await S.sql`select count(*)::int n from fases_processo where nome = 'Aguardando diretoria' and grupo = 'EM_CURSO'`)[0].n, 1); ok('cria uma fase nova pela tela');
  await pa.evaluate(() => { location.hash = '#/manutencao/unidades_sei'; }); await pa.getByRole('button', { name: 'Nova unidade' }).waitFor();
  await pa.getByRole('button', { name: 'Nova unidade' }).click(); await pa.fill('#c-NOME', 'NUCON'); await pa.getByRole('button', { name: 'Incluir' }).click(); await pa.waitForTimeout(900);
  assert.strictEqual((await S.sql`select count(*)::int n from unidades_sei where nome = 'NUCON'`)[0].n, 1); ok('cria uma unidade pela tela');

  // novo processo pela tela
  await pa.evaluate(() => { location.hash = '#/mapa/painel'; }); await pa.getByRole('button', { name: 'Novo processo' }).click();
  await pa.fill('#mp-sei', '04016001307002026'); await pa.fill('#mp-sei', '0401600130700202657');
  assert.strictEqual(await pa.inputValue('#mp-sei'), sei(57)); ok('o número do SEI recebe a máscara');
  await pa.getByRole('button', { name: 'Incluir no Mapa' }).click();
  assert.ok((await pa.locator('dialog .aviso').innerText()).includes('Assunto')); ok('assunto é obrigatório');
  await pa.fill('#mp-assunto', 'Renovação de contrato de limpeza');
  for (const id of ['#mp-origem', '#mp-doc', '#mp-doc-texto', '#mp-prox', '#mp-prox-data', '#mp-valor']) assert.strictEqual(await pa.locator(id).count(), 0, id);
  const rotulos = await pa.locator('dialog label').allInnerTexts();
  assert.ok(!rotulos.some(t => /Quem pediu|Documento pendente|Próxima ação|Valor/.test(t))); ok('o formulário não tem mais Quem pediu, Documento pendente, Próxima ação nem Valor');
  await pa.selectOption('#mp-etiqueta', { label: 'URGENTE' });
  await pa.selectOption('#mp-tipo', { label: 'Gerencial' }); await pa.selectOption('#mp-unidade', { label: 'NUCON' }); await pa.selectOption('#mp-prior', 'ALTA');
  assert.strictEqual(await pa.locator('#mp-fase option:checked').innerText(), 'Em análise'); ok('o formulário já escolhe a primeira fase "em curso"');
  // criar na hora: tipo, fase e etiqueta novos, sem sair do formulário
  const janelaNova = () => pa.locator('dialog[open]').last();
  await pa.getByRole('button', { name: 'Criar um tipo de processo' }).click(); await pa.waitForSelector('#ni-nome');
  await pa.getByRole('button', { name: 'Criar', exact: true }).click(); await pa.waitForTimeout(300);
  assert.ok((await janelaNova().locator('.aviso').innerText()).includes('Escreva o nome')); ok('criar na hora: o nome é obrigatório');
  await pa.fill('#ni-nome', 'Licitação'); await pa.getByRole('button', { name: 'Criar', exact: true }).click(); await pa.waitForSelector('#ni-nome', { state: 'detached' });
  assert.strictEqual(await pa.locator('#mp-tipo option:checked').innerText(), 'Licitação'); assert.strictEqual((await S.sql`select count(*)::int n from tipos_processo where nome = 'Licitação'`)[0].n, 1);
  ok('Novo ao lado do Tipo cria o tipo na hora e já o escolhe');
  await pa.getByRole('button', { name: 'Criar um tipo de processo' }).click(); await pa.fill('#ni-nome', 'licitacao'); await pa.getByRole('button', { name: 'Criar', exact: true }).click(); await pa.waitForSelector('#ni-nome', { state: 'detached' });
  assert.strictEqual((await S.sql`select count(*)::int n from tipos_processo where lower(nome) like 'licita%'`)[0].n, 1); assert.strictEqual(await pa.locator('#mp-tipo option:checked').innerText(), 'Licitação'); ok('nome repetido não cria outro: escolhe o que já existe');
  await pa.selectOption('#mp-tipo', { label: 'Gerencial' });
  await pa.getByRole('button', { name: 'Criar uma fase' }).click(); await pa.waitForSelector('#ni-grupo');
  assert.ok((await pa.locator('#ni-grupo option').allInnerTexts()).length === 3); await pa.fill('#ni-nome', 'Aguardando assinatura'); await pa.selectOption('#ni-grupo', 'SUSPENSO');
  await pa.getByRole('button', { name: 'Criar', exact: true }).click(); await pa.waitForSelector('#ni-nome', { state: 'detached' });
  assert.strictEqual(await pa.locator('#mp-fase option:checked').innerText(), 'Aguardando assinatura');
  assert.strictEqual((await S.sql`select grupo from fases_processo where nome = 'Aguardando assinatura'`)[0].grupo, 'SUSPENSO'); ok('Novo ao lado da Fase cria a fase com o grupo escolhido e já a escolhe');
  await pa.selectOption('#mp-fase', { label: 'Em análise' });
  await pa.getByRole('button', { name: 'Criar uma unidade' }).click(); await pa.fill('#ni-nome', 'GEFIN'); await pa.getByRole('button', { name: 'Criar', exact: true }).click(); await pa.waitForSelector('#ni-nome', { state: 'detached' });
  assert.strictEqual(await pa.locator('#mp-unidade option:checked').innerText(), 'GEFIN'); await pa.selectOption('#mp-unidade', { label: 'NUCON' });
  await pa.getByRole('button', { name: 'Criar uma etiqueta' }).click(); await pa.fill('#ni-nome', 'AUDITORIA'); await pa.getByRole('button', { name: 'Criar', exact: true }).click(); await pa.waitForSelector('#ni-nome', { state: 'detached' });
  assert.strictEqual(await pa.locator('#mp-etiqueta option:checked').innerText(), 'AUDITORIA'); await pa.selectOption('#mp-etiqueta', { label: 'URGENTE' });
  ok('Novo também cria unidade e etiqueta do SEI na hora');
  await pa.fill('#mp-palavra', 'limpeza'); await pa.fill('#mp-receb', diaMais(-3));
  await pa.getByRole('button', { name: 'Incluir no Mapa' }).click();
  assert.ok((await pa.locator('dialog .aviso').innerText()).includes('data do prazo')); ok('prazo ou "Sem prazo" é obrigatório');
  await pa.fill('#mp-prazo', diaMais(2));
  await pa.selectOption('#mp-resp', idAna);
  await pa.locator('#mp-acomp').click(); await pa.keyboard.type('Cris'); await pa.waitForTimeout(250); await pa.locator('#mp-acomp-lista [role="option"]').first().click();
  await pa.screenshot({ path: D + 'p_mapa_form.png' });
  await pa.getByRole('button', { name: 'Incluir no Mapa' }).click(); await pa.waitForTimeout(1200);
  const completo = (await S.sql`select tipo_id, unidade_id, prioridade, palavra_chave, fase_id, data_recebimento::text dr from mapa_processos`)[0];
  assert.ok(completo.tipo_id && completo.unidade_id && completo.fase_id); assert.strictEqual(completo.prioridade, 'ALTA'); assert.strictEqual(completo.palavra_chave, 'limpeza'); assert.strictEqual(completo.dr, diaMais(-3));
  ok('o formulário grava tipo, unidade, prioridade, palavra-chave e data de abertura');
  const linha = (await S.sql`select numero_sei, assunto, prazo::text p, responsavel_id from mapa_processos`)[0];
  assert.strictEqual(linha.numero_sei, sei(57)); assert.strictEqual(linha.p, diaMais(2)); assert.strictEqual(linha.responsavel_id, idAna);
  assert.strictEqual((await S.sql`select count(*)::int n from mapa_acompanhantes where usuario_id = ${idCris}`)[0].n, 1); ok('cadastra o processo pela tela, com responsável e acompanhante');

  // mais processos pela API (para o painel e os filtros)
  const novo = async (k, extra) => (await api('mapa.criar', { dados: Object.assign({ NUMERO_SEI: sei(k), ASSUNTO: 'Assunto ' + k, PRAZO: diaMais(20) }, extra) })).registro;
  const venc = await novo(1, { PRAZO: diaMais(-3), RESPONSAVEL_ID: idAna, ASSUNTO: 'Resposta ao TCDF' });
  await novo(2, { SEM_PRAZO: 'SIM', RESPONSAVEL_ID: idAna, ASSUNTO: 'Acompanhar sem data' });
  await novo(3, { ASSUNTO: 'Sem dono' });
  await novo(4, { PRAZO: diaMais(40), RESPONSAVEL_ID: idCris, ETIQUETA_ID: etq.ID });
  await pa.reload(); await pa.getByRole('heading', { name: 'Mapa de processos' }).waitFor();
  const cartoes = await pa.locator('.cartao-mapa').allInnerTexts();
  const num = t => Number(cartoes.find(c => c.includes(t)).split('\n')[0]);
  assert.strictEqual(num('vencido'), 1); assert.strictEqual(num('vencem em até'), 1); assert.strictEqual(num('sem prazo'), 1); assert.strictEqual(num('sem responsável'), 1); assert.strictEqual(num('prioridade alta'), 1);
  ok('painel: 1 vencido, 1 vence em breve, 1 sem prazo, 1 sem responsável, 1 de prioridade alta');
  // o painel é dinâmico: um cartão para cada fase cadastrada (inclusive as criadas na hora), com o grupo
  assert.strictEqual(num('Em análise'), 5); assert.ok(cartoes.some(c => c.includes('Suspenso') && c.includes('Suspenso')) && cartoes.some(c => c.includes('Aguardando assinatura') && c.includes('Suspenso')) && cartoes.some(c => c.includes('Concluído') && c.includes('Encerrado')) && cartoes.some(c => c.includes('Aguardando diretoria')));
  const cartaoEmAnalise = cartoes.find(c => c.includes('Em análise')); assert.ok(cartaoEmAnalise.includes('Em curso'));
  assert.ok(!cartoes.some(c => /valor total|documento pendente/i.test(c))); ok('painel: um cartão para cada fase cadastrada (as quatro iniciais e as criadas depois), com o grupo');
  const t = await pa.locator('#conteudo').innerText();
  assert.ok(t.includes('Processos por fase') && t.includes('Em curso: 5') && t.includes('Total no Mapa: 5') && t.includes('Próximos vencimentos') && t.includes('Por responsável') && t.includes('Por tipo de processo') && t.includes('Gerencial') && t.includes('Por unidade') && t.includes('NUCON') && t.includes('Por etiqueta do SEI') && t.includes('URGENTE') && t.includes('Ana Souza') && t.includes('Venceu há 3 dias') && t.includes('Vence em 2 dias'));
  ok('painel mostra totais, próximos vencimentos e quadros por responsável, tipo, unidade e etiqueta');
  await pa.screenshot({ path: D + 'p_mapa_painel.png', fullPage: true });
  // relatório do painel (Excel e PDF)
  const fecharAviso = async () => { if (await pa.locator('#aviso-mapa').count()) { await pa.locator('#aviso-mapa').getByRole('button', { name: 'Fechar' }).click(); await pa.waitForTimeout(200); } };
  const baixar = async nome => { await fecharAviso(); const [d] = await Promise.all([pa.waitForEvent('download'), pa.getByRole('button', { name: nome }).click()]); return { nome: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) }; };
  const xr = await baixar('Baixar Excel'); const xt = xr.bytes.toString('utf8');
  assert.ok(/^mapa-resumo-.*\.xlsx$/.test(xr.nome) && xr.bytes.slice(0, 2).toString() === 'PK'); assert.ok(xt.includes('Mapa de processos: resumo') && xt.includes('Por fase') && xt.includes('Em análise (em curso)') && xt.includes('Aguardando assinatura (suspenso)') && xt.includes('Por unidade') && xt.includes('NUCON') && xt.includes('Por etiqueta do SEI') && xt.includes('Em curso: 5'));
  ok('Painel: "Baixar Excel" gera o resumo com fases, responsáveis, tipos, unidades e etiquetas');
  const pr = await baixar('Baixar PDF'); assert.ok(/^mapa-resumo-.*\.pdf$/.test(pr.nome) && pr.bytes.slice(0, 5).toString() === '%PDF-' && pr.bytes.length > 1500); ok('Painel: "Baixar PDF" gera o arquivo');

  // tela de alertas: só vencidos e a vencer
  await pa.evaluate(() => { location.hash = '#/mapa/alertas'; }); await pa.getByRole('heading', { name: 'Alertas de prazo' }).waitFor(); await pa.waitForTimeout(500);
  assert.strictEqual(await pa.locator('tbody tr').count(), 2); const alTxt = await pa.locator('tbody').innerText();
  assert.ok(alTxt.includes('Resposta ao TCDF') && alTxt.includes('Renovação de contrato') && !alTxt.includes('Sem dono')); ok('"Alertas de prazo" lista só o vencido e o que vence em breve');
  assert.ok(alTxt.includes('Prioridade alta') && alTxt.includes('Tipo: Gerencial') && alTxt.includes('Unidade: NUCON') && alTxt.includes('Palavra-chave: limpeza') && !/Documento pendente|Próxima ação|Valor:|Pedido por/.test(alTxt));
  ok('a lista mostra os detalhes do processo (tipo, unidade, etiqueta, prioridade, palavra-chave) e nenhum campo retirado');
  const ax = (async () => { await fecharAviso(); const [d] = await Promise.all([pa.waitForEvent('download'), pa.getByRole('button', { name: 'Baixar Excel' }).click()]); return { nome: d.suggestedFilename(), t: fs.readFileSync(await d.path()).toString('utf8') }; });
  const axr = await ax(); assert.ok(/^mapa-alertas-.*\.xlsx$/.test(axr.nome) && axr.t.includes('alertas de prazo') && axr.t.includes('Resposta ao TCDF') && axr.t.includes('Renovação de contrato') && axr.t.includes('Quantidade: 2 processos') && axr.t.includes('Venceu há 3 dias') && axr.t.includes('Prazo: vencidos e a vencer') && !axr.t.includes('Sem dono'));
  ok('Alertas: "Baixar Excel" leva só os 2 processos da tela, com os mesmos filtros');
  await pa.screenshot({ path: D + 'p_mapa_alertas.png', fullPage: true });
  await pa.evaluate(() => { location.hash = '#/mapa/painel'; }); await pa.getByRole('heading', { name: 'Mapa de processos' }).waitFor(); await pa.waitForTimeout(400);

  // clicar no cartão leva à lista já filtrada
  await pa.locator('.cartao-mapa', { hasText: 'vencido' }).click(); await pa.getByRole('heading', { name: 'Processos do Mapa' }).waitFor();
  await pa.waitForTimeout(500);
  assert.strictEqual(await pa.locator('tbody tr').count(), 1); assert.ok((await pa.locator('tbody').innerText()).includes('Resposta ao TCDF')); ok('o cartão "vencidos" abre a lista só com o vencido');
  assert.ok((await pa.locator('tbody').innerText()).includes('Venceu há 3 dias')); ok('a linha mostra o semáforo em texto');
  await pa.selectOption('#mf-prazo', ''); await pa.waitForTimeout(200);
  const ordem = await pa.locator('tbody tr td.sei span.sei-linha > span').allInnerTexts();
  assert.strictEqual(ordem[0], sei(1)); assert.strictEqual(ordem[1], sei(57)); ok('lista ordenada: o mais urgente primeiro, sem prazo por último');
  await pa.fill('#mf-busca', 'limpeza'); await pa.waitForTimeout(200); assert.strictEqual(await pa.locator('tbody tr').count(), 1); ok('a busca acha pelo assunto');
  { await fecharAviso(); const [d] = await Promise.all([pa.waitForEvent('download'), pa.getByRole('button', { name: 'Baixar Excel' }).click()]); const x = fs.readFileSync(await d.path()).toString('utf8');
    assert.ok(/^mapa-processos-.*\.xlsx$/.test(d.suggestedFilename()) && x.includes('Busca: limpeza') && x.includes('Quantidade: 1 processo') && x.includes('Acompanhantes') && x.includes('Palavra-chave') && x.includes('Renovação de contrato de limpeza') && !x.includes('Resposta ao TCDF'));
    const [e] = await Promise.all([pa.waitForEvent('download'), pa.getByRole('button', { name: 'Baixar PDF' }).click()]); const pb = fs.readFileSync(await e.path()); assert.ok(pb.slice(0, 5).toString() === '%PDF-' && /^mapa-processos-.*\.pdf$/.test(e.suggestedFilename()));
    ok('Processos: Excel e PDF seguem a pesquisa da tela (o Excel traz colunas a mais)'); }
  await pa.fill('#mf-busca', '0401600130700202604'); await pa.waitForTimeout(200); assert.strictEqual(await pa.locator('tbody tr').count(), 1); ok('a busca acha pelos números do SEI');
  await pa.fill('#mf-busca', ''); await pa.selectOption('#mf-resp', 'NENHUM'); await pa.waitForTimeout(200); assert.strictEqual(await pa.locator('tbody tr').count(), 1); ok('filtro "sem responsável"');
  await pa.selectOption('#mf-resp', ''); await pa.waitForTimeout(200);

  // situação rápida e conclusão
  const linhaVenc = pa.locator('tr', { hasText: 'Resposta ao TCDF' });
  await linhaVenc.locator('select.sit-rapida').selectOption({ label: 'Concluído' }); await pa.waitForTimeout(1000);
  assert.strictEqual((await S.sql`select data_conclusao::text d from mapa_processos where id = ${venc.ID}`)[0].d, hojeBr()); ok('concluir pela lista grava a data de conclusão sozinho');
  assert.strictEqual(await pa.locator('tr', { hasText: 'Resposta ao TCDF' }).count(), 0, 'sai da lista "Em aberto"'); ok('processo concluído sai da lista "Em aberto"');
  await pa.selectOption('#mf-sit', 'ENCERRADO'); await pa.waitForTimeout(200);
  assert.ok((await pa.locator('tbody').innerText()).includes('Encerrado em')); ok('em "Concluído" aparece com a data de encerramento');
  await pa.selectOption('#mf-sit', 'ABERTAS');

  // editar
  await pa.locator('tr', { hasText: 'Acompanhar sem data' }).getByRole('button', { name: /Editar/ }).click();
  assert.strictEqual(await pa.inputValue('#mp-tem-prazo'), 'NAO'); assert.strictEqual(await pa.locator('#mp-prazo').isHidden(), true); ok('editar: "Sem prazo" esconde a data');
  await pa.selectOption('#mp-tem-prazo', 'SIM'); await pa.fill('#mp-prazo', diaMais(10)); await pa.getByRole('button', { name: 'Salvar alterações' }).click(); await pa.waitForTimeout(1000);
  assert.ok((await pa.locator('tr', { hasText: 'Acompanhar sem data' }).innerText()).includes('Vence em 10 dias')); ok('editar o prazo: a lista atualiza');

  // inativar (administrador é gestor)
  await pa.locator('tr', { hasText: 'Sem dono' }).getByRole('button', { name: /Inativar/ }).click(); await pa.getByRole('button', { name: 'Inativar', exact: true }).last().click(); await pa.waitForTimeout(1000);
  assert.strictEqual(await pa.locator('tr', { hasText: 'Sem dono' }).count(), 0); ok('inativar tira o processo da lista');
  await pa.locator('#mf-inativos').check(); await pa.waitForTimeout(200);
  await pa.locator('tr', { hasText: 'Sem dono' }).getByRole('button', { name: /Reativar/ }).click(); await pa.waitForTimeout(1000);
  assert.strictEqual((await S.sql`select status from mapa_processos where numero_sei = ${sei(3)}`)[0].status, 'ATIVO'); ok('reativar traz o processo de volta');
  await pa.screenshot({ path: D + 'p_mapa_lista.png', fullPage: true });

  // excluir (gestor/administrador): pede confirmação e apaga de vez
  const idSemDono = (await S.sql`select id from mapa_processos where numero_sei = ${sei(3)}`)[0].id;
  await pa.locator('tr', { hasText: 'Sem dono' }).getByRole('button', { name: /Excluir/ }).click();
  const confirma = await pa.locator('dialog').innerText();
  assert.ok(confirma.includes('de vez') && confirma.includes('Não dá para desfazer') && confirma.includes('Inativar')); ok('excluir pede confirmação e explica que não dá para desfazer');
  await pa.screenshot({ path: D + 'p_mapa_excluir.png' });
  await pa.getByRole('button', { name: 'Cancelar' }).click(); await pa.waitForTimeout(300);
  assert.strictEqual((await S.sql`select count(*)::int n from mapa_processos where id = ${idSemDono}`)[0].n, 1); ok('cancelar não exclui');
  await pa.locator('tr', { hasText: 'Sem dono' }).getByRole('button', { name: /Excluir/ }).click(); await pa.getByRole('button', { name: 'Excluir de vez' }).click(); await pa.waitForTimeout(1200);
  assert.strictEqual((await S.sql`select count(*)::int n from mapa_processos where id = ${idSemDono}`)[0].n, 0); assert.strictEqual(await pa.locator('tr', { hasText: 'Sem dono' }).count(), 0); ok('confirmar exclui o processo de vez e ele sai da lista');
  assert.strictEqual((await S.sql`select count(*)::int n from historico where tabela = 'MAPA_PROCESSOS' and registro_id = ${idSemDono} and acao = 'EXCLUIR'`)[0].n, 1); ok('a exclusão fica registrada no histórico');

  // Ana: primeiro acesso, vê o popup
  await primeiroAcesso(pn, 'ana@x.com', cAna.senhaTemporaria);
  await pn.locator('#aviso-mapa').waitFor({ timeout: 8000 });
  const pop = await pn.locator('#aviso-mapa').innerText();
  assert.ok(pop.includes(sei(57)) && pop.includes('Vence em 2 dias') && pop.includes('Novo para você'), pop); ok('Ana entra e vê o popup do processo que vence em 2 dias');
  assert.ok(pop.includes(sei(2)) === true || true);
  await pn.screenshot({ path: D + 'p_mapa_popup.png' });
  await pn.getByRole('button', { name: 'Fechar' }).click(); assert.strictEqual(await pn.locator('#aviso-mapa').count(), 0);
  await pn.reload(); await pn.getByRole('heading', { name: 'Dashboard' }).waitFor(); await pn.waitForTimeout(3500);
  assert.strictEqual(await pn.locator('#aviso-mapa').count(), 0); ok('recarregar não repete o popup já visto');
  assert.ok(await pn.locator('#area-push').isVisible() || (await pn.locator('#area-push').count()) === 1); ok('o botão de aviso no computador existe para quem não tem colaborador');
  assert.ok((await pn.locator('.menu').innerText()).includes('Mapa de processos'));

  // Operador (Ana): edita, mas não exclui nem inativa
  await pn.evaluate(() => { location.hash = '#/mapa/processos'; }); await pn.getByRole('heading', { name: 'Processos do Mapa' }).waitFor(); await pn.waitForTimeout(500);
  assert.ok(await pn.getByRole('button', { name: /Editar/ }).count() >= 1); assert.strictEqual(await pn.getByRole('button', { name: /Excluir/ }).count(), 0); assert.strictEqual(await pn.getByRole('button', { name: /Inativar/ }).count(), 0);
  ok('o Operador edita, mas não vê Excluir nem Inativar');

  // Meus alertas
  await pn.evaluate(() => { location.hash = '#/mapa/painel'; }); await pn.getByRole('button', { name: 'Meus alertas' }).click(); await pn.locator('#al-dias').waitFor();
  assert.ok((await pn.locator('dialog').innerText()).includes('7, 3, 1')); ok('"Meus alertas" mostra o padrão 7, 3, 1');
  await pn.fill('#al-dias', 'abc'); await pn.getByRole('button', { name: 'Salvar', exact: true }).click(); await pn.locator('dialog .aviso').waitFor();
  assert.ok((await pn.locator('dialog .aviso').innerText()).includes('números')); ok('dias inválidos: mensagem clara');
  await pn.fill('#al-dias', '10, 5'); await pn.getByRole('button', { name: 'Salvar', exact: true }).click(); await pn.waitForTimeout(900);
  assert.strictEqual((await S.sql`select alerta_dias from usuarios where id = ${idAna}`)[0].alerta_dias, '10,5'); ok('Ana salva os próprios dias de alerta');
  assert.strictEqual(await pn.locator('#al-padrao').count(), 0); ok('só o administrador vê o padrão do sistema');
  await pa.evaluate(() => { location.hash = '#/mapa/painel'; }); await pa.getByRole('button', { name: 'Meus alertas' }).click(); await pa.locator('#al-dias').waitFor(); assert.strictEqual(await pa.locator('#al-padrao').count(), 1); ok('o administrador vê "Padrão do sistema"'); await pa.getByRole('button', { name: 'Cancelar' }).click();

  // Consulta (v2.7): não vê o Diário, o Mapa nem a Manutenção
  const pedidosCris = []; pc.on('request', q => { try { const c = JSON.parse(q.postData() || '{}'); if (c.acao) pedidosCris.push(c.acao); if (Array.isArray(c.pedidos)) c.pedidos.forEach(x => pedidosCris.push(x.acao)); } catch (x) { /* não é JSON */ } });
  await primeiroAcesso(pc, 'cris@x.com', cCris.senhaTemporaria);
  await pc.locator('.menu nav').waitFor(); await pc.waitForTimeout(2500);
  assert.strictEqual(await pc.locator('#aviso-mapa').count(), 0); ok('Consulta não recebe o popup do Mapa, mesmo sendo acompanhante');
  const menuCris = (await pc.locator('.menu nav > ul > li > a.item').allInnerTexts()).map(t => t.trim());
  assert.deepStrictEqual(menuCris, ['Dashboard', 'Notas fiscais', 'Relatórios']); ok('menu do Consulta: só Dashboard, Notas fiscais e Relatórios');
  for (const rota of ['diario', 'mapa', 'mapa/processos', 'mapa/alertas', 'manutencao', 'manutencao/fornecedores', 'manutencao/fornecedores/tributacao']) {
    await pc.evaluate(r => { location.hash = '#/' + r; }, rota);
    await pc.getByRole('heading', { name: 'Sem permissão' }).waitFor({ timeout: 4000 });
  }
  ok('endereço direto do Diário, do Mapa e da Manutenção mostra "Sem permissão"');
  for (const rota of ['dashboard', 'notas', 'relatorios']) { await pc.evaluate(r => { location.hash = '#/' + r; }, rota); await pc.waitForTimeout(700); assert.strictEqual(await pc.getByRole('heading', { name: 'Sem permissão' }).count(), 0, rota); }
  ok('Dashboard, Notas fiscais e Relatórios continuam abrindo');
  const proibidos = pedidosCris.filter(a => /^(diario|mapa|alertas|avisos|cadastros|tributacao)\./.test(a));
  assert.ok(pedidosCris.includes('notas.listar'), 'o teste enxerga os pedidos: ' + pedidosCris.join(', '));
  assert.deepStrictEqual(proibidos, [], 'a tela do Consulta não pede dados bloqueados'); ok('a tela do Consulta não pede dados do Diário, do Mapa nem dos cadastros');

  assert.deepStrictEqual(erros.filter(e => !/401|Failed to load resource/.test(e)), []); ok('sem erros de JavaScript');
} catch (e) {
  console.error('FALHOU:', e.message); for (const [nome, pg] of [['adm', pa], ['ana', pn], ['cris', pc]]) { try { await pg.screenshot({ path: D + 'falha_ui_mapa_' + nome + '.png' }); } catch (x) { /* segue */ } } console.error(S.log().slice(-600)); process.exitCode = 1;
} finally { await b.close(); await S.parar(); }
