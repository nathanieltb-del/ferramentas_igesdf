// Teste de ponta a ponta: a tela (versão Supabase) conversa com a função de verdade (Deno) e o banco (PostgreSQL).
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);

const S = await subirServidor('nf_ui');
const { chamar } = S;
// 1) entra como administrador (pela API) e prepara os dados de exemplo
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
const tk0 = r.dados.token;
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: tk0 });
const token = r.dados.token;
const api = async (acao, dados) => { const x = await chamar({ acao, dados, token }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '100', DESCRICAO: 'MANUTENÇÃO PREDIAL' } })).registro;
const forn = (await api('cadastros.criar', { cadastro: 'fornecedores', dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' }, servicos: [srv.ID] })).registro;
await api('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '10', NOME: 'PREDIAL', SERVICO_ID: srv.ID } });
const ctr = (await api('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '878', DESCRICAO: 'UPA TESTE' } })).registro;
for (const nome of ['Ana', 'Bruno']) await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: nome } });
const imps = (await api('cadastros.listar', { cadastro: 'impostos' })).registros;
for (const [sigla, aliq] of [['CSRF', '0,0465'], ['INSS', '0,11'], ['IRRF', '0,015'], ['ISS', '0,05']]) {
  await api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: forn.ID, dados: { IMPOSTO_ID: imps.find(i => i.SIGLA === sigla).ID, ALIQUOTA: aliq, TIPO_BASE: 'BRUTO' } });
}
await api('usuarios.criar', { NOME: 'Maria Consulta', EMAIL: 'maria@igesdf.org.br', PERFIL: 'CONSULTA' });
ok('servidor Deno no ar, administrador instalado e dados de exemplo criados');

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } });
const p = await ctx.newPage();
const erros = []; p.on('pageerror', e => erros.push(String(e))); p.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
const irPara = async x => { await p.evaluate(h => { location.hash = '#/' + h; }, x); await p.waitForTimeout(300); };
try {
  await p.goto('file://' + D + 'index_teste.html');
  await p.getByRole('heading', { name: 'Notas fiscais de serviços' }).waitFor();
  await p.fill('#email', S.email); await p.fill('#senha', 'errada1234'); await p.getByRole('button', { name: 'Entrar' }).click();
  await p.locator('.aviso').waitFor(); assert.ok((await p.locator('.aviso').innerText()).includes('E-mail ou senha incorretos')); ok('senha errada: mensagem clara em português');
  await p.fill('#senha', 'Teste2026Forte'); await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 }); ok('login pela tela, direto no Dashboard');

  // Diário: registra e vê na lista
  await irPara('diario'); await p.getByRole('button', { name: 'Registrar e distribuir' }).waitFor();
  const registrar = async sei => {
    await p.fill('#d-PROCESSO_SEI', sei); await p.locator('#d-FORNECEDOR_ID').click(); await p.keyboard.type('EMPRESA'); await p.waitForTimeout(250); await p.locator('[role=option]').first().click();
    await p.getByRole('button', { name: 'Registrar e distribuir' }).click();
  };
  await registrar('04016-00130700/2026-57'); await registrar('04016-00130700/2026-58');
  await p.locator('#envios').waitFor({ state: 'detached', timeout: 15000 });
  await p.waitForFunction(() => document.querySelectorAll('table tbody tr').length >= 2, null, { timeout: 8000 });
  assert.strictEqual((await S.sql`select count(*)::int n from diario`)[0].n, 2); ok('Diário: dois processos registrados, sem repetição, gravados no PostgreSQL');
  const col = await S.sql`select distinct colaborador_id from diario`; assert.strictEqual(col.length, 2); ok('a distribuição automática repartiu entre Ana e Bruno');

  // Nota
  await irPara('notas/nova'); await p.locator('#n-PROCESSO_SEI').waitFor();
  await p.locator('#n-FORNECEDOR_ID').click(); await p.keyboard.type('EMPRESA'); await p.waitForTimeout(250); await p.locator('#n-FORNECEDOR_ID-lista [role=option]').first().click();
  await p.locator('#n-SERVICO_ID').click(); await p.waitForTimeout(150); await p.locator('#n-SERVICO_ID-lista [role=option]').first().click();
  await p.waitForTimeout(150); assert.ok((await p.locator('#n-OFICINA_ID').inputValue()) !== '', 'oficina única já vem escolhida');
  await p.locator('#n-CENTRO_CUSTO_ID').click(); await p.waitForTimeout(150); await p.locator('#n-CENTRO_CUSTO_ID-lista [role=option]').first().click();
  await p.fill('#n-NUMERO_NF', '2002'); await p.fill('#n-PROCESSO_SEI', '04016001307002026'); await p.type('#n-PROCESSO_SEI', '57'); await p.fill('#n-COMPETENCIA', '2026-10'); await p.fill('#n-DATA_EMISSAO', '2026-11-03'); await p.fill('#n-VALOR_BRUTO', '10000');
  await p.waitForTimeout(800);
  await p.getByRole('button', { name: 'Registrar nota' }).click();
  await p.locator('.aviso-toque', { hasText: 'Nota registrada' }).waitFor({ timeout: 10000 }); await p.getByRole('heading', { name: 'Nota 2002' }).waitFor();
  const nf = (await S.sql`select total_retencoes::float8 t, valor_liquido::float8 l from notas_fiscais where numero_nf = '2002'`)[0];
  assert.strictEqual(nf.t, 2215); assert.strictEqual(nf.l, 77850 / 10); ok('Nota registrada pela tela: retenções R$ 2.215,00 e líquido R$ 7.785,00 gravados no banco');
  const sit = (await S.sql`select situacao from diario where processo_sei = '04016-00130700/2026-57'`)[0].situacao; ok('o Diário seguiu a nota: situação "' + sit + '"');

  // Velocidade e Uso
  await irPara('notas'); await p.getByRole('heading', { name: 'Notas fiscais' }).waitFor();
  await irPara('manutencao/painel'); await p.getByRole('heading', { name: 'Painel do administrador' }).waitFor();
  await p.getByText('Ver a tabela de cada dia').click(); await p.locator('details table tbody tr').first().waitFor();
  const linha = (await p.locator('details table tbody tr').first().innerText()).replace(/\s+/g, ' ');
  assert.ok(/min/.test(linha) && !/%/.test(linha), linha); ok('painel de uso (sem a coluna do limite do Google): ' + linha.slice(0, 120));
  await p.screenshot({ path: D + 'p_uso_supabase.png' });

  // sair
  await p.getByRole('button', { name: 'Sair' }).click(); await p.getByRole('heading', { name: 'Notas fiscais de serviços' }).waitFor(); ok('sair volta ao login');
  await p.fill('#email', 'maria@igesdf.org.br'); await p.fill('#senha', 'qualquercoisa1'); await p.getByRole('button', { name: 'Entrar' }).click(); await p.locator('.aviso').waitFor(); ok('usuário com senha errada é recusado');
  assert.deepStrictEqual(erros.filter(e => !/401|Failed to load resource/.test(e)), []); ok('sem erros de JavaScript');
} catch (e) {
  console.error('FALHOU:', e.message); await p.screenshot({ path: D + 'falha_ui.png' }); console.error(S.log().slice(-800)); process.exitCode = 1;
} finally { await b.close(); await S.parar(); }
console.log(n + ' passos ok.');
