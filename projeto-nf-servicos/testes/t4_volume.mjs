// Mede o tempo do motor com bastante dado (5.000 notas, 20.000 impostos de nota, 30.000 linhas de histórico).
import { subirServidor } from './servidor_deno.mjs';
import assert from 'node:assert';
const S = await subirServidor('nf_vol');
const { sql, chamar } = S;
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Volume2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const t = async (nome, corpo) => { const t0 = performance.now(); const x = await chamar({ ...corpo, token }); const ms = Math.round(performance.now() - t0); console.log(`  ${nome.padEnd(46)} ${String(ms).padStart(5)} ms  (servidor: ${x.ms} ms)  ${x.ok ? 'ok' : 'ERRO ' + x.erro}`); return x; };
// massa de dados
await sql`insert into fornecedores (id, cnpj, razao_social, cprb, simples, status) select 'FOR-' || lpad(g::text, 5, '0'), lpad(g::text, 14, '0'), 'FORNECEDOR ' || g, 'NAO', 'NAO', 'ATIVO' from generate_series(1, 150) g`;
await sql`insert into servicos (id, codigo, descricao, status) select 'SRV-' || lpad(g::text, 5, '0'), g::text, 'SERVIÇO ' || g, 'ATIVO' from generate_series(1, 60) g`;
await sql`insert into centros_custo (id, codigo, descricao, status) select 'CCU-' || lpad(g::text, 5, '0'), g::text, 'CENTRO ' || g, 'ATIVO' from generate_series(1, 30) g`;
await sql`insert into notas_fiscais (id, processo_sei, numero_nf, fornecedor_id, servico_id, centro_custo_id, competencia, data_emissao, vencimento, valor_bruto, total_retencoes, valor_liquido, situacao, historico_mv, status, criado_em, criado_por, atualizado_em, atualizado_por)
  select 'NF-' || lpad(g::text, 5, '0'), '04016-' || lpad(g::text, 8, '0') || '/2026-11', g::text, 'FOR-' || lpad((1 + g % 150)::text, 5, '0'), 'SRV-' || lpad((1 + g % 60)::text, 5, '0'), 'CCU-' || lpad((1 + g % 30)::text, 5, '0'),
    '2026-10', date '2026-01-01' + (g % 300), date '2026-02-01' + (g % 300), 1000 + g, 200, 800 + g, case when g % 3 = 0 then 'LANCADA' else 'PENDENTE' end, 'PROCESSO: x - COMP. SERVIÇO 10/2026', 'ATIVO', '2026-11-01 10:00:00', 'carga', '2026-11-01 10:00:00', 'carga'
  from generate_series(1, 5000) g`;
await sql`insert into nota_impostos (id, nota_id, imposto_id, base_calculo, aliquota, valor_imposto, origem_base, status)
  select 'NIM-' || lpad(((n - 1) * 4 + i)::text, 5, '0'), 'NF-' || lpad(n::text, 5, '0'), 'IMP-0000' || i, 1000 + n, 0.05, 50, 'BRUTO', 'ATIVO' from generate_series(1, 5000) n, generate_series(1, 4) i`;
await sql`insert into historico (data_hora, tabela, registro_id, acao, antes, depois, usuario) select '2026-11-01 10:00:00', 'NOTAS_FISCAIS', 'NF-' || lpad((1 + g % 5000)::text, 5, '0'), 'ALTERAR', repeat('x', 200), repeat('y', 200), 'carga' from generate_series(1, 30000) g`;
await sql`insert into oficinas (id, codigo, nome, servico_id, status) values ('OFI-00001', '1', 'OFICINA 1', 'SRV-00001', 'ATIVO')`;
await sql`insert into fornecedor_servicos (id, fornecedor_id, servico_id, status) values ('FSE-00001', 'FOR-00001', 'SRV-00001', 'ATIVO')`;
await sql`insert into colaboradores (id, nome, status) values ('COL-00001', 'COLABORADOR TESTE', 'ATIVO')`;
await sql`insert into diario (id, processo_sei, data, fornecedor_id, colaborador_id, situacao, status) select 'DIA-' || lpad(g::text, 5, '0'), '04016-' || lpad(g::text, 8, '0') || '/2026-11', date '2026-10-01' + (g % 40), 'FOR-' || lpad((1 + g % 150)::text, 5, '0'), 'COL-00001', 'PENDENTE', 'ATIVO' from generate_series(1, 4000) g`.catch(e => console.log('diario:', e.message));
await sql`update versoes set versao = versao + 1`;
await sql`analyze`;
console.log('Dados: 5.000 notas, 20.000 impostos de nota, 30.000 históricos');
await t('1ª leitura: notas.listar (carrega tudo)', { acao: 'notas.listar', dados: {} });
await t('2ª leitura: notas.listar (memória)', { acao: 'notas.listar', dados: {} });
await t('notas.obter (com histórico)', { acao: 'notas.obter', dados: { ID: 'NF-00100' } });
await t('lote: eu + fornecedores + serviços + centros', { acao: 'lote', dados: { pedidos: [{ acao: 'eu' }, { acao: 'cadastros.listar', dados: { cadastro: 'fornecedores' } }, { acao: 'cadastros.listar', dados: { cadastro: 'servicos' } }, { acao: 'cadastros.listar', dados: { cadastro: 'centros' } }] } });
await t('tributacao.resumo (150 fornecedores)', { acao: 'tributacao.resumo', dados: {} });
await t('diario.listar', { acao: 'diario.listar', dados: {} });
await t('cadastros.criar (grava; tabela pequena)', { acao: 'cadastros.criar', dados: { cadastro: 'colaboradores', dados: { NOME: 'Ana' } } });
const f = await sql`select id from fornecedores where id = 'FOR-00001'`;
await sql`insert into fornecedor_impostos (id, fornecedor_id, imposto_id, aliquota, tipo_base, status) values ('FIM-00001', 'FOR-00001', 'IMP-00002', 0.05, 'BRUTO', 'ATIVO')`; await sql`update versoes set versao = versao + 1 where tabela = 'FORNECEDOR_IMPOSTOS'`;
const dados = { NUMERO_NF: '99999', FORNECEDOR_ID: 'FOR-00001', SERVICO_ID: 'SRV-00001', OFICINA_ID: 'OFI-00001', CENTRO_CUSTO_ID: 'CCU-00001', COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-03', VALOR_BRUTO: '1000', PROCESSO_SEI: '04016-99999999/2026-11' };
await t('notas.criar com 5.000 notas (grava + devolve lista)', { acao: 'notas.criar', dados: { dados }, depois: [{ acao: 'notas.listar', dados: {} }] });
await t('notas.situacao + depois notas.listar', { acao: 'notas.situacao', dados: { ID: 'NF-00001', situacao: 'LANCADA' }, depois: [{ acao: 'notas.listar', dados: {} }] });
await t('entrar (PBKDF2 2.000 voltas aqui)', { acao: 'entrar', dados: { email: S.email, senha: 'Volume2026Forte' } });
const reg = await Promise.all(Array.from({ length: 20 }, (_, i) => { const t0 = performance.now(); return chamar({ acao: 'notas.listar', dados: {}, token }).then(x => Math.round(performance.now() - t0)); }));
console.log('  20 leituras de notas.listar ao mesmo tempo: pior ' + Math.max(...reg) + ' ms, média ' + Math.round(reg.reduce((a, b) => a + b) / reg.length) + ' ms');
await t('backup.exportar com 5.000 notas, 20.000 impostos, 30.000 históricos (manual)', { acao: 'backup.exportar', dados: {} });
await sql`update config set valor = valor where false`;
const rk = await chamar({ acao: 'backup.chave', dados: {}, token }); const chaveV = rk.dados.chave;
await t('backup.automatico (a rotina do Drive) com o mesmo volume', { acao: 'backup.automatico', dados: { chave: chaveV } });
const rb = await chamar({ acao: 'backup.exportar', dados: {}, token }); console.log('  tamanho da resposta do backup: ' + (JSON.stringify(rb).length / 1e6).toFixed(1) + ' MB');
await S.parar();
