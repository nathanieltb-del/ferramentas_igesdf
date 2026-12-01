// Tela com as regras novas: serviços do fornecedor, oficina do serviço, nota filtrada, Diário "Registrado por", MV e Relatório Detalhado.
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const cnpj = base12 => { const dv = (d, pesos) => { const s = d.split('').reduce((a, c, i) => a + Number(c) * pesos[i], 0) % 11; return s < 2 ? 0 : 11 - s; };
  const a = dv(base12, [5,4,3,2,9,8,7,6,5,4,3,2]); const b = dv(base12 + a, [6,5,4,3,2,9,8,7,6,5,4,3,2]); return base12 + a + b; };

const S = await subirServidor('nf_nr');
const { chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = async (acao, dados) => { const x = await chamar({ acao, dados, token }); assert.ok(x.ok, acao + ' ' + JSON.stringify(x)); return x.dados; };
const s1 = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '101', DESCRICAO: 'ELETRICA' } })).registro;
const s2 = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '102', DESCRICAO: 'HIDRAULICA' } })).registro;
await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '103', DESCRICAO: 'SEM FORNECEDOR' } });
const of1 = (await api('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '10', NOME: 'ELETRICA A', SERVICO_ID: s1.ID } })).registro;
await api('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '11', NOME: 'ELETRICA B', SERVICO_ID: s1.ID } });
await api('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '20', NOME: 'HIDRAULICA A', SERVICO_ID: s2.ID } });
const f2 = (await api('cadastros.criar', { cadastro: 'fornecedores', dados: { CNPJ: cnpj('002223330001'), RAZAO_SOCIAL: 'SO HIDRAULICA LTDA' }, servicos: [s2.ID] })).registro;
const f3 = (await api('cadastros.criar', { cadastro: 'fornecedores', dados: { CNPJ: cnpj('003334440001'), RAZAO_SOCIAL: 'AMBOS LTDA' }, servicos: [s1.ID, s2.ID] })).registro;
await api('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '878', DESCRICAO: 'UPA TESTE' } });
for (const nome of ['Ana', 'Bruno']) await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: nome } });
const imps = (await api('cadastros.listar', { cadastro: 'impostos' })).registros;
const tributar = async fid => { for (const [sigla, aliq] of [['CSRF', '0,0465'], ['INSS', '0,11'], ['IRRF', '0,015'], ['ISS', '0,05']])
  await api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: fid, dados: { IMPOSTO_ID: imps.find(i => i.SIGLA === sigla).ID, ALIQUOTA: aliq, TIPO_BASE: 'BRUTO' } }); };
ok('dados de exemplo criados');

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
const erros = []; p.on('pageerror', e => erros.push(String(e))); p.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
const irPara = async x => { await p.evaluate(h => { location.hash = '#/' + h; }, x); await p.waitForTimeout(350); };
const escolher = async (id, texto) => { await p.locator('#' + id).click(); await p.keyboard.press('Control+A'); await p.keyboard.type(texto); await p.waitForTimeout(250); await p.locator('#' + id + '-lista [role=option]').first().click(); };
try {
  await p.goto('file://' + D + 'index_teste.html');
  await p.fill('#email', S.email); await p.fill('#senha', 'Teste2026Forte'); await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByRole('heading', { name: 'Dashboard' }).waitFor({ timeout: 8000 });

  // 1) Fornecedor novo: sem serviço não salva
  await irPara('manutencao/fornecedores'); await p.getByRole('button', { name: 'Novo fornecedor' }).click();
  await p.fill('#c-CNPJ', '11222333000181'); await p.fill('#c-RAZAO_SOCIAL', 'ELETRICA SA');
  await p.getByRole('button', { name: 'Incluir' }).click();
  await p.locator('.aviso').waitFor(); assert.ok((await p.locator('.aviso').innerText()).includes('pelo menos um serviço')); ok('fornecedor sem serviço: a tela avisa e não salva');
  await p.locator('#c-SERVICOS').click(); await p.keyboard.type('101'); await p.waitForTimeout(250); await p.locator('#c-SERVICOS-lista [role=option]').first().click();
  assert.strictEqual(await p.locator('.chip').count(), 1);
  await p.locator('#c-SERVICOS').click(); await p.keyboard.type('102'); await p.waitForTimeout(250); await p.locator('#c-SERVICOS-lista [role=option]').first().click();
  assert.strictEqual(await p.locator('.chip').count(), 2);
  await p.getByRole('button', { name: /Tirar 102/ }).click(); assert.strictEqual(await p.locator('.chip').count(), 1);
  await p.getByRole('button', { name: 'Incluir' }).click(); await p.locator('dialog').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
  await p.waitForFunction(() => /ELETRICA SA/.test(document.body.innerText), null, { timeout: 8000 });
  const f1 = (await S.sql`select id from fornecedores where razao_social = 'ELETRICA SA'`)[0].id; await tributar(f1);
  const lig = await S.sql`select servico_id from fornecedor_servicos where fornecedor_id = ${f1} and status = 'ATIVO'`; assert.deepStrictEqual(lig.map(x => x.servico_id), [s1.ID]);
  const linha = (await p.locator('tr', { hasText: 'ELETRICA SA' }).innerText()).replace(/\s+/g, ' ');
  assert.ok(linha.includes('101'), linha); ok('fornecedor incluído com 1 serviço; a lista mostra o código: ' + linha.slice(0, 90));
  // editar: trocar o serviço
  await p.locator('tr', { hasText: 'ELETRICA SA' }).getByRole('button', { name: /Editar/ }).click();
  assert.strictEqual(await p.locator('.chip').count(), 1);
  await p.getByRole('button', { name: /Tirar 101/ }).click(); await p.getByRole('button', { name: 'Salvar' }).click();
  await p.locator('.aviso').waitFor(); ok('na edição, tirar o último serviço também é barrado');
  await p.locator('#c-SERVICOS').click(); await p.keyboard.type('101'); await p.waitForTimeout(250); await p.locator('#c-SERVICOS-lista [role=option]').first().click();
  await p.getByRole('button', { name: 'Salvar' }).click(); await p.waitForTimeout(800);

  // 2) Oficina: serviço obrigatório
  await irPara('manutencao/oficinas'); await p.getByRole('button', { name: 'Nova oficina' }).click();
  await p.fill('#c-CODIGO', '30'); await p.fill('#c-NOME', 'OFICINA SEM SERVICO');
  await p.getByRole('button', { name: 'Incluir' }).click(); await p.locator('.aviso').waitFor();
  assert.ok(/serviço da oficina/.test(await p.locator('.aviso').innerText())); ok('oficina sem serviço: a tela pede o serviço');
  for (const cod of ['102', '101']) { await p.locator('#c-SERVICOS').click(); await p.keyboard.type(cod); await p.waitForTimeout(250); await p.locator('#c-SERVICOS-lista [role=option]').first().click(); }
  await p.getByRole('button', { name: 'Incluir' }).click(); await p.waitForTimeout(800);
  assert.deepStrictEqual((await S.sql`select s.codigo from oficina_servicos v join servicos s on s.id = v.servico_id join oficinas o on o.id = v.oficina_id where o.codigo = '30' and v.status = 'ATIVO' order by s.codigo`).map(x => x.codigo), ['101', '102']); ok('oficina gravada com 2 serviços');
  await irPara('manutencao/oficinas'); await p.waitForTimeout(400);
  const linha30 = p.locator('tr', { hasText: 'OFICINA SEM SERVICO' }); assert.ok((await linha30.innerText()).includes('101') && (await linha30.innerText()).includes('102')); ok('a lista de oficinas mostra os 2 serviços');

  // 3) Nota: serviço do fornecedor e oficina do serviço
  await irPara('notas/nova'); await p.locator('#n-PROCESSO_SEI').waitFor();
  assert.ok(await p.locator('#n-SERVICO_ID').isDisabled(), 'serviço trava até escolher o fornecedor');
  assert.ok(await p.locator('#n-OFICINA_ID').isDisabled()); ok('antes do fornecedor, serviço e oficina ficam travados');
  await escolher('n-FORNECEDOR_ID', 'AMBOS'); await p.waitForTimeout(500);
  await p.locator('#n-SERVICO_ID').click(); await p.keyboard.press('Control+A'); await p.keyboard.press('Backspace'); await p.waitForTimeout(250);
  const ofertados = await p.locator('#n-SERVICO_ID-lista [role=option]').allInnerTexts();
  assert.strictEqual(ofertados.length, 2, JSON.stringify(ofertados)); assert.ok(!ofertados.join().includes('103')); ok('fornecedor com 2 serviços: só os 2 aparecem (o 103 não): ' + ofertados.join(' | '));
  await p.locator('#n-SERVICO_ID-lista [role=option]', { hasText: '101' }).click(); await p.waitForTimeout(200);
  let ofs = await p.locator('#n-OFICINA_ID option').allInnerTexts(); assert.strictEqual(ofs.length, 4, JSON.stringify(ofs)); assert.ok(ofs.join().includes('10 —') && ofs.join().includes('11 —') && ofs.join().includes('30 —') && !ofs.join().includes('20 —')); ok('serviço 101: as oficinas 10, 11 e a 30 (que atende os dois serviços)');
  assert.strictEqual(await p.locator('#n-OFICINA_ID').inputValue(), '');
  await p.locator('#n-SERVICO_ID').click(); await p.keyboard.press('Control+A'); await p.keyboard.type('102'); await p.waitForTimeout(250); await p.locator('#n-SERVICO_ID-lista [role=option]').first().click(); await p.waitForTimeout(200);
  ofs = await p.locator('#n-OFICINA_ID option').allInnerTexts(); assert.ok(ofs.join().includes('20 —') && ofs.join().includes('30 —') && !ofs.join().includes('10 —')); ok('trocar para o serviço 102 troca a lista de oficinas (20 e 30)');
  await escolher('n-FORNECEDOR_ID', 'SO HIDRAULICA'); await p.waitForTimeout(500);
  assert.ok((await p.locator('#n-SERVICO_ID').inputValue()).includes('102'), 'serviço único é escolhido sozinho'); ok('fornecedor com 1 serviço: o serviço vem escolhido');
  await escolher('n-FORNECEDOR_ID', 'ELETRICA SA'); await p.waitForTimeout(500);
  assert.ok((await p.locator('#n-SERVICO_ID').inputValue()).includes('101')); ok('trocar de fornecedor troca o serviço');
  await escolher('n-CENTRO_CUSTO_ID', '878');
  await p.fill('#n-NUMERO_NF', '3001'); await p.fill('#n-PROCESSO_SEI', ''); await p.type('#n-PROCESSO_SEI', '040160013070020' + '2657'); await p.fill('#n-COMPETENCIA', '2026-10'); await p.fill('#n-DATA_EMISSAO', '2026-11-03'); await p.fill('#n-DATA_ATESTO', '2026-11-05'); await p.fill('#n-VALOR_BRUTO', '10000,00');
  await p.waitForTimeout(700);
  await p.getByRole('button', { name: 'Registrar nota' }).click();
  await p.locator('.aviso').filter({ hasText: 'Oficina' }).waitFor({ timeout: 4000 }); ok('sem oficina: a tela barra e cita "Oficina"');
  await p.selectOption('#n-OFICINA_ID', of1.ID); await p.getByRole('button', { name: 'Registrar nota' }).click();
  await p.getByRole('heading', { name: 'Nota 3001' }).waitFor({ timeout: 10000 });
  assert.strictEqual((await S.sql`select oficina_id from notas_fiscais where numero_nf = '3001'`)[0].oficina_id, of1.ID); ok('nota gravada com serviço do fornecedor e oficina do serviço');

  // 4) Diário: Registrado por
  const nomeAdm = (await S.sql`select nome from usuarios limit 1`)[0].nome;
  await irPara('diario'); await p.getByRole('button', { name: 'Registrar e distribuir' }).waitFor();
  await p.fill('#d-PROCESSO_SEI', '04016-00130700/2026-57'); await escolher('d-FORNECEDOR_ID', 'ELETRICA'); await p.getByRole('button', { name: 'Registrar e distribuir' }).click();
  await p.locator('#envios').waitFor({ state: 'detached', timeout: 15000 }); await p.waitForTimeout(600);
  const cab = (await p.locator('thead th').allInnerTexts()).join('|'); assert.ok(/Colaborador\|Registrado por\|Notas/.test(cab), cab);
  const lin = (await p.locator('tbody tr').first().innerText()).replace(/\s+/g, ' ');
  assert.ok(lin.includes(nomeAdm), lin + ' / ' + nomeAdm); ok('Diário: coluna "Registrado por" ao lado do Colaborador mostra ' + nomeAdm);

  // 5) MV
  await irPara('notas'); await p.getByRole('button', { name: /Dados do MV da nota 3001/ }).click();
  await p.locator('dialog, .jan-corpo').first().waitFor(); await p.waitForTimeout(500);
  const textoMv = await p.locator('.jan-corpo').innerText();
  const pos = ['Vlr total da NF', 'Base do INSS (R$)', 'Base do IRRF (R$)', 'Base do ISS (R$)', 'Observações'].map(t => textoMv.indexOf(t)); assert.ok(pos.every(x => x >= 0) && pos.every((x, i) => i === 0 || x > pos[i - 1]), JSON.stringify(pos));
  ok('tela do MV: as três bases vêm logo abaixo de "Vlr total da NF"');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  // 6) Relatório detalhado: mais duas notas
  await tributar(f3.ID);
  await api('notas.criar', { dados: { PROCESSO_SEI: '04016-00130700/2026-61', NUMERO_NF: '3003', FORNECEDOR_ID: f3.ID, SERVICO_ID: s2.ID, OFICINA_ID: (await S.sql`select id from oficinas where codigo = '20'`)[0].id, CENTRO_CUSTO_ID: (await S.sql`select id from centros_custo limit 1`)[0].id, COMPETENCIA: '2026-09', DATA_EMISSAO: '2026-10-02', DATA_ATESTO: '2026-10-05', VALOR_BRUTO: '500,00', SITUACAO: 'PENDENTE' } });
  await p.reload(); await p.waitForTimeout(800);
  await irPara('relatorios'); await p.getByRole('button', { name: 'Relatório detalhado' }).click(); await p.waitForTimeout(400);
  let cabRel = (await p.locator('.tabela-relatorio thead th').allInnerTexts()).join('|');
  assert.ok(cabRel.startsWith('Nº da NF|Processo SEI|Fornecedor|Competência|Emissão|Atesto|Vencimento|Situação no MV|Valor da NF|INSS|IRRF|ISS|CSRF|Total retido|Valor líquido'), cabRel); ok('Relatório detalhado: colunas ' + cabRel.replace(/\|/g, ' | '));
  const linhasRel = await p.locator('.tabela-relatorio tbody tr').count(); assert.ok(linhasRel >= 2, 'linhas ' + linhasRel);
  const opPeriodo = await p.locator('#rel-periodo option').allInnerTexts(); assert.deepStrictEqual(opPeriodo, ['Data de emissão', 'Data do atesto', 'Data de vencimento']); ok('período: escolhe emissão, atesto ou vencimento');
  await p.fill('#rel-comp-de', '2026-10'); await p.waitForTimeout(300);
  const txt = await p.locator('.tabela-relatorio tbody').innerText(); assert.ok(txt.includes('3001') && !txt.includes('3003'), txt); ok('filtro de competência (a partir de 10/2026) deixa só a nota 3001');
  await p.fill('#rel-comp-de', ''); await escolher('rel-fornecedor', 'AMBOS'); await p.waitForTimeout(300);
  const txt2 = await p.locator('.tabela-relatorio tbody').innerText(); assert.ok(!txt2.includes('3001') && txt2.includes('3003'), txt2); ok('filtro de fornecedor funciona');
  await p.locator('#rel-fornecedor').fill(''); await p.getByRole('button', { name: 'Limpar filtros' }).click(); await p.waitForTimeout(300);
  await p.check('#rel-bases'); await p.waitForTimeout(300);
  cabRel = (await p.locator('.tabela-relatorio thead th').allInnerTexts()).join('|'); assert.ok(cabRel.includes('Base INSS|Base IRRF|Base ISS|Base CSRF'), cabRel); ok('opção "Mostrar a base de cálculo" acrescenta as 4 bases');
  const l3001 = (await p.locator('.tabela-relatorio tbody tr', { hasText: '3001' }).innerText()).replace(/\s+/g, ' '); assert.ok(/10\.000,00/.test(l3001) && /2\.215,00/.test(l3001) && /7\.785,00/.test(l3001), l3001); ok('linha da nota 3001: valor da NF 10.000,00, total retido 2.215,00 e líquido 7.785,00');
  const [dx] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar Excel' }).click()]);
  const bx = await (await import('node:fs/promises')).readFile(await dx.path()); assert.strictEqual(bx.slice(0, 2).toString(), 'PK'); assert.ok(dx.suggestedFilename().endsWith('.xlsx')); ok('Excel baixado: ' + dx.suggestedFilename());
  const [dp] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Baixar PDF' }).click()]);
  const bp = await (await import('node:fs/promises')).readFile(await dp.path()); assert.strictEqual(bp.slice(0, 4).toString(), '%PDF'); await (await import('node:fs/promises')).writeFile(D + 'detalhado_teste.pdf', bp); ok('PDF baixado: ' + dp.suggestedFilename());
  await p.screenshot({ path: D + 'p_relatorio_detalhado.png' });
  assert.deepStrictEqual(erros.filter(e => !/401|Failed to load resource/.test(e)), []); ok('sem erros de JavaScript');
} catch (e) {
  console.error('FALHOU:', e.message); await p.screenshot({ path: D + 'falha_ui_nr.png' }); console.error(S.log().slice(-800)); process.exitCode = 1;
} finally { await b.close(); await S.parar(); }
