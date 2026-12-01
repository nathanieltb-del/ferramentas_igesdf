// Oficina com VÁRIOS serviços: cadastro, lista, nota (oficina precisa atender o serviço), importação e compatibilidade com dado antigo.
import { sistemaInstalado, atender, teste, fim, erro, assert } from './ambiente.mjs';

const S = await sistemaInstalado('nf_t13');
const { sql } = S;
const api = (acao, dados, extra) => atender(sql, Object.assign({ acao, dados, token: S.token }, extra || {}));
const ok = async (acao, dados, extra) => { const r = await api(acao, dados, extra); assert.ok(r.ok, acao + ' ' + JSON.stringify(r)); return r.dados; };
const serv = async (c, d) => (await ok('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: c, DESCRICAO: d } })).registro;
const s1 = await serv('101', 'ELÉTRICA'), s2 = await serv('102', 'HIDRÁULICA'), s3 = await serv('103', 'PINTURA');
const forn = (await ok('cadastros.criar', { cadastro: 'fornecedores', servicos: [s1.ID, s2.ID, s3.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE' } })).registro;
const ctr = (await ok('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '1', DESCRICAO: 'CENTRO' } })).registro;
const imps = (await ok('cadastros.listar', { cadastro: 'impostos' })).registros;
await ok('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: forn.ID, dados: { IMPOSTO_ID: imps.find(i => i.SIGLA === 'ISS').ID, ALIQUOTA: '0,05', TIPO_BASE: 'BRUTO' } });
let seq = 0;
const nota = (servicoId, oficinaId) => ({ dados: { PROCESSO_SEI: '04016-0000' + String(1000 + (++seq)).padStart(4, '0') + '/2026-' + String(10 + seq), NUMERO_NF: String(seq), FORNECEDOR_ID: forn.ID, SERVICO_ID: servicoId, OFICINA_ID: oficinaId, CENTRO_CUSTO_ID: ctr.ID, COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-03', VALOR_BRUTO: '1000' } });
let of1;

teste('cadastrar oficina com 2 serviços: a lista devolve os 2; sem serviço, é recusado', async () => {
  erro(await api('cadastros.criar', { cadastro: 'oficinas', servicos: [], dados: { CODIGO: '10', NOME: 'SEM SERVIÇO' } }), 'ao menos um serviço');
  of1 = (await ok('cadastros.criar', { cadastro: 'oficinas', servicos: [s1.ID, s2.ID, s1.ID], dados: { CODIGO: '10', NOME: 'ELÉTRICA E HIDRÁULICA' } })).registro;
  assert.deepStrictEqual(of1.SERVICOS, [s1.ID, s2.ID]);
  const l = (await ok('cadastros.listar', { cadastro: 'oficinas' }));
  assert.deepStrictEqual(l.registros.find(r => r.ID === of1.ID).SERVICOS, [s1.ID, s2.ID]);
  assert.ok(l.referencias.SERVICOS.length === 3, 'a tela recebe a lista de serviços para escolher');
  assert.strictEqual((await sql`select count(*)::int n from oficina_servicos where oficina_id = ${of1.ID} and status = 'ATIVO'`)[0].n, 2);
  assert.strictEqual((await sql`select servico_id from oficinas where id = ${of1.ID}`)[0].servico_id, s1.ID, 'guarda o 1º serviço no campo antigo');
});
teste('nota: a oficina vale para os 2 serviços e é recusada para o 3º', async () => {
  await ok('notas.criar', nota(s1.ID, of1.ID));
  await ok('notas.criar', nota(s2.ID, of1.ID));
  erro(await api('notas.criar', nota(s3.ID, of1.ID)), 'não atende o serviço escolhido');
});
teste('a lista de oficinas da nota traz os serviços de cada uma', async () => {
  const o = (await ok('notas.obter', {})).referencias;
  const x = o.OFICINA_ID.find(y => y.id === of1.ID);
  assert.deepStrictEqual(x.servicos, [s1.ID, s2.ID]); assert.strictEqual(x.servico, s1.ID);
});
teste('editar: trocar para outros serviços tira os antigos e a nota passa a ser recusada', async () => {
  const r = (await ok('cadastros.atualizar', { cadastro: 'oficinas', ID: of1.ID, servicos: [s2.ID, s3.ID], dados: { CODIGO: '10', NOME: 'ELÉTRICA E HIDRÁULICA' } })).registro;
  assert.deepStrictEqual(r.SERVICOS, [s2.ID, s3.ID]);
  erro(await api('notas.criar', nota(s1.ID, of1.ID)), 'não atende o serviço escolhido');
  await ok('notas.criar', nota(s3.ID, of1.ID));
  assert.strictEqual((await sql`select servico_id from oficinas where id = ${of1.ID}`)[0].servico_id, s2.ID);
  erro(await api('cadastros.atualizar', { cadastro: 'oficinas', ID: of1.ID, servicos: [], dados: { CODIGO: '10', NOME: 'X' } }), 'ao menos um serviço');
  // voltar a um serviço que já teve reaproveita o vínculo (não duplica)
  await ok('cadastros.atualizar', { cadastro: 'oficinas', ID: of1.ID, servicos: [s1.ID, s2.ID], dados: { CODIGO: '10', NOME: 'ELÉTRICA E HIDRÁULICA' } });
  assert.strictEqual((await sql`select count(*)::int n from oficina_servicos where oficina_id = ${of1.ID} and servico_id = ${s2.ID}`)[0].n, 1);
});
teste('mudar só o nome (sem mandar serviços) não mexe nos serviços', async () => {
  const r = (await ok('cadastros.atualizar', { cadastro: 'oficinas', ID: of1.ID, dados: { CODIGO: '10', NOME: 'NOME NOVO' } })).registro;
  assert.deepStrictEqual(r.SERVICOS, [s1.ID, s2.ID]);
});
teste('oficina antiga (só com serviço_id, sem vínculo) continua valendo; a tela antiga (SERVICO_ID em dados) ainda cadastra', async () => {
  await sql`insert into oficinas (id, codigo, nome, servico_id, status) values ('OFI-00050', '50', 'ANTIGA', ${s3.ID}, 'ATIVO')`;
  await ok('cadastros.listar', { cadastro: 'oficinas' });
  await sql`update versoes set versao = versao + 1 where tabela = 'OFICINAS'`;
  const l = await ok('cadastros.listar', { cadastro: 'oficinas' });
  assert.deepStrictEqual(l.registros.find(r => r.ID === 'OFI-00050').SERVICOS, [s3.ID]);
  await ok('notas.criar', nota(s3.ID, 'OFI-00050'));
  const nova = (await ok('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '51', NOME: 'TELA ANTIGA', SERVICO_ID: s2.ID } })).registro;
  assert.deepStrictEqual(nova.SERVICOS, [s2.ID]);
});
teste('importação: vários códigos separados por ponto e vírgula; nome antigo da coluna ainda vale; código errado é apontado', async () => {
  const abas = (cabOf, linhas) => ({ 'Oficinas': [cabOf].concat(linhas) });
  const bom = await ok('importacao.conferir', { abas: abas(['Código', 'Nome', 'Códigos dos serviços'], [['60', 'IMP A', '101; 102; 103'], ['61', 'IMP B', '101']]) });
  assert.strictEqual(bom.totalErros, 0); assert.strictEqual(bom.resumo.find(x => x.chave === 'oficinas').novos, 2);
  const velho = await ok('importacao.conferir', { abas: abas(['Código', 'Nome', 'Código do serviço'], [['62', 'IMP C', '102']]) });
  assert.strictEqual(velho.totalErros, 0);
  const ruim = await ok('importacao.conferir', { abas: abas(['Código', 'Nome', 'Códigos dos serviços'], [['63', 'IMP D', '101; 999']]) });
  assert.strictEqual(ruim.totalErros, 1); assert.ok(JSON.stringify(ruim.erros).includes('999'));
  const vazio = await ok('importacao.conferir', { abas: abas(['Código', 'Nome', 'Códigos dos serviços'], [['64', 'IMP E', '']]) });
  assert.strictEqual(vazio.totalErros, 1);
  const g = await ok('importacao.gravar', { abas: abas(['Código', 'Nome', 'Códigos dos serviços'], [['60', 'IMP A', '101; 102; 103']]) });
  assert.ok(g.gravado);
  const l = (await ok('cadastros.listar', { cadastro: 'oficinas' })).registros.find(r => r.CODIGO === '60');
  assert.deepStrictEqual(l.SERVICOS, [s1.ID, s2.ID, s3.ID]);
  await ok('notas.criar', nota(s3.ID, l.ID));
});
teste('o backup inclui a tabela nova', async () => {
  const b = await ok('backup.exportar', {});
  assert.ok(JSON.stringify(b).includes('OFICINA_SERVICOS'));
});
await fim();
await sql.end();
