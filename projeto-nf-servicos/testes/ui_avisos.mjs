// Aviso de processo novo no Diário: dois navegadores (Ana recebe, o administrador distribui).
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_ui_av');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados, tk = token) => { const x = await chamar({ acao, dados, token: tk }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'S' } })).registro;
const forn = (await api('cadastros.criar', { cadastro: 'fornecedores', dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' }, servicos: [srv.ID] })).registro;
const ana = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Ana' } })).registro;
const bruno = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Bruno' } })).registro;
const cu = await api('usuarios.criar', { NOME: 'Ana Souza', EMAIL: 'ana@x.com', PERFIL: 'OPERADOR' });
const idAna = (await S.sql`select id from usuarios where email = 'ana@x.com'`)[0].id;
const sei = k => '04016-00130700/2026-' + String(k).padStart(2, '0');

const b = await chromium.launch();
const mk = async () => { const ctx = await b.newContext({ viewport: { width: 1366, height: 850 } }); await ctx.addInitScript(() => { window.__notif = []; window.Notification = class { constructor(t, o) { window.__notif.push({ t, o }); } static requestPermission() { Notification.permission = 'granted'; return Promise.resolve('granted'); } close() {} }; Notification.permission = 'default'; }); return ctx; };
const ctxAdm = await mk(), ctxAna = await mk();
const pa = await ctxAdm.newPage(), pn = await ctxAna.newPage();
const erros = []; for (const pg of [pa, pn]) { pg.on('pageerror', e => erros.push(String(e))); pg.on('console', m => { if (m.type() === 'error') erros.push(m.text()); }); }
const entrar = async (pg, email, senha) => { await pg.goto('file://' + D + 'index_teste.html'); await pg.fill('#email', email); await pg.fill('#senha', senha); await pg.getByRole('button', { name: 'Entrar' }).click(); };
try {
  // Administrador liga Ana ao colaborador pela tela
  await entrar(pa, S.email, 'Teste2026Forte'); await pa.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });
  await pa.evaluate(() => { location.hash = '#/manutencao/colaboradores'; }); await pa.getByRole('button', { name: 'Novo colaborador' }).waitFor();
  const cab = (await pa.locator('thead th').allInnerTexts()).join('|'); assert.ok(cab.includes('Usuário do sistema'), cab); ok('tela de colaboradores (administrador) mostra a coluna "Usuário do sistema"');
  await pa.locator('tr', { hasText: 'Ana' }).getByRole('button', { name: /Editar/ }).click();
  await pa.selectOption('#c-USUARIO_ID', idAna); await pa.getByRole('button', { name: 'Salvar' }).click(); await pa.waitForTimeout(900);
  assert.strictEqual((await S.sql`select usuario_id from colaboradores where id = ${ana.ID}`)[0].usuario_id, idAna); ok('administrador liga o usuário Ana ao colaborador Ana pela tela');
  // tentativa de ligar o mesmo usuário ao Bruno
  await pa.locator('tr', { hasText: 'Bruno' }).getByRole('button', { name: /Editar/ }).click(); await pa.selectOption('#c-USUARIO_ID', idAna); await pa.getByRole('button', { name: 'Salvar' }).click();
  await pa.locator('.aviso').waitFor(); assert.ok((await pa.locator('.aviso').innerText()).includes('só pode ficar em um colaborador')); ok('mesmo usuário em dois colaboradores: mensagem clara'); await pa.getByRole('button', { name: 'Cancelar' }).click();

  // Ana entra (já com processo esperando, de antes de entrar)
  await api('diario.criar', { dados: { PROCESSO_SEI: sei(1), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: ana.ID } });
  const senha = cu.senhaTemporaria; await entrar(pn, 'ana@x.com', senha);
  await pn.locator('#atual').waitFor({ timeout: 8000 });
  await pn.fill('#atual', senha); await pn.fill('#nova', 'Senha2026Forte'); await pn.fill('#repetir', 'Senha2026Forte');
  await pn.getByRole('button', { name: 'Salvar nova senha' }).click();
  await pn.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 10000 });
  await pn.locator('#aviso-processos').waitFor({ timeout: 8000 });
  const t1 = await pn.locator('#aviso-processos').innerText(); assert.ok(t1.includes(sei(1)) && t1.includes('EMPRESA TESTE') && /Desde o último aviso, chegou 1 processo/.test(t1), t1); ok('Ana entra e vê o popup com o processo que chegou antes: ' + t1.replace(/\s+/g, ' ').slice(0, 110));
  assert.ok(await pn.locator('#convite-aviso').count() === 1); ok('o sistema pergunta se Ana quer o aviso do navegador');
  await pn.getByRole('button', { name: 'Ativar o aviso' }).click(); await pn.waitForTimeout(300); assert.strictEqual(await pn.locator('#convite-aviso').count(), 0); ok('Ana ativa o aviso do navegador');
  await pn.getByRole('button', { name: 'Fechar' }).click(); assert.strictEqual(await pn.locator('#aviso-processos').count(), 0);

  // recarregar: não repete (já foi visto)
  await pn.reload(); await pn.getByRole('heading', { name: 'Dashboard' }).waitFor(); await pn.waitForTimeout(1500);
  assert.strictEqual(await pn.locator('#aviso-processos').count(), 0); ok('ao recarregar, o aviso já visto não volta');
  await pn.evaluate(() => { Notification.permission = 'granted'; });   // o navegador de verdade guarda a permissão; o falso recomeça a cada carga

  // o administrador distribui mais um para a Ana: o popup aparece sozinho em até ~1 minuto (aqui acelero o relógio)
  await api('diario.criar', { dados: { PROCESSO_SEI: sei(2), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: ana.ID } });
  await pn.evaluate(() => __teste.consultarAvisos()); await pn.locator('#aviso-processos').waitFor({ timeout: 8000 });
  const t2 = await pn.locator('#aviso-processos').innerText(); assert.ok(t2.includes(sei(2)) && /Chegou 1 processo para você/.test(t2) && !t2.includes(sei(1)), t2); ok('processo novo: o popup aparece e traz só o novo');
  // aba em segundo plano: notificação do navegador
  await pn.getByRole('button', { name: 'Fechar' }).click();
  await api('diario.criar', { dados: { PROCESSO_SEI: sei(3), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: ana.ID } });
  await pn.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); return __teste.consultarAvisos(); });
  await pn.locator('#aviso-processos').waitFor({ timeout: 8000 });
  const nt = await pn.evaluate(() => window.__notif); assert.strictEqual(nt.length, 1); assert.ok(nt[0].o.body.includes(sei(3)), JSON.stringify(nt)); ok('com a aba em segundo plano, o navegador mostra o aviso do sistema: "' + nt[0].o.body + '"');
  await pn.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });
  // reatribuição manual de outro colaborador
  const d1 = (await S.sql`select id from diario where processo_sei = ${sei(1)}`)[0].id;
  await api('diario.atualizar', { ID: d1, dados: { COLABORADOR_ID: bruno.ID } }); await api('diario.atualizar', { ID: d1, dados: { COLABORADOR_ID: ana.ID } });
  await pn.getByRole('button', { name: 'Ver no Diário' }).click(); await pn.getByRole('heading', { name: 'Diário' }).waitFor();
  await pn.evaluate(() => __teste.consultarAvisos()); await pn.locator('#aviso-processos').waitFor({ timeout: 8000 });
  assert.ok((await pn.locator('#aviso-processos').innerText()).includes(sei(1))); ok('processo devolvido para Ana pelo Diário também avisa');
  await pn.screenshot({ path: D + 'p_aviso_processos.png' });
  // quem distribui para si não recebe aviso: Ana registra um para ela mesma pela tela
  await pn.getByRole('button', { name: 'Fechar' }).click();
  await pn.fill('#d-PROCESSO_SEI', sei(9)); await pn.locator('#d-FORNECEDOR_ID').click(); await pn.keyboard.type('EMPRESA'); await pn.waitForTimeout(250); await pn.locator('#d-FORNECEDOR_ID-lista [role=option]').first().click();
  await pn.selectOption('#d-COLABORADOR_ID', ana.ID); await pn.getByRole('button', { name: 'Registrar e distribuir' }).click(); await pn.locator('#envios').waitFor({ state: 'detached', timeout: 15000 });
  await pn.evaluate(() => __teste.consultarAvisos()); await pn.waitForTimeout(800); assert.strictEqual(await pn.locator('#aviso-processos').count(), 0); ok('o que Ana mesma distribui para ela não gera popup');
  // quem não tem colaborador: nada de consulta
  assert.ok(await pa.evaluate(() => __teste.avisos().ativo === false), 'administrador sem colaborador não fica consultando'); ok('quem não tem colaborador ligado deixa de consultar (sem custo)');
  // sair para a consulta
  await pn.getByRole('button', { name: 'Sair' }).click(); await pn.getByRole('heading', { name: 'Notas fiscais de serviços' }).waitFor();
  assert.ok(await pn.evaluate(() => __teste.avisos().ativo === false && __teste.avisos().relogio === null)); ok('ao sair, a consulta é desligada');
  assert.deepStrictEqual(erros.filter(e => !/401|Failed to load resource/.test(e)), []); ok('sem erros de JavaScript');
} catch (e) {
  console.error('FALHOU:', e.message); await pn.screenshot({ path: D + 'falha_ui_av_ana.png' }); await pa.screenshot({ path: D + 'falha_ui_av_adm.png' }); console.error(S.log().slice(-600)); process.exitCode = 1;
} finally { await b.close(); await S.parar(); }
