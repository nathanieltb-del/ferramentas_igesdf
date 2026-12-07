import { readFileSync } from 'node:fs';
import { sistemaInstalado, atender, teste, fim, erro, assert } from './ambiente.mjs';

const S = await sistemaInstalado('nf_t1');
const { sql } = S;
let token = S.token;
const api = (acao, dados, extra) => atender(sql, Object.assign({ acao, dados, token }, extra || {}));

teste('ping não precisa do banco e traz a versão', async () => {
  const r = await atender(null, { acao: 'ping' });
  assert.ok(r.ok && r.dados.versao === JSON.parse(readFileSync(new URL('../fonte/versao.json', import.meta.url), 'utf8')).numero, JSON.stringify(r));
});
teste('ação desconhecida e pedido inválido dão mensagem clara', async () => {
  erro(await atender(sql, { acao: 'xyz' }), 'Ação desconhecida');
  erro(await atender(sql, null), 'Pedido inválido');
  erro(await atender(sql, { acao: 'lote', dados: {} }), 'Pedido inválido');
});
teste('sem token: recusa; token falso: recusa', async () => {
  const r = await atender(sql, { acao: 'eu' }); erro(r, 'Sessão inválida'); assert.strictEqual(r.codigo, 'NAO_AUTENTICADO');
  erro(await atender(sql, { acao: 'eu', token: token.slice(0, -3) + 'abc' }), 'Sessão inválida');
});
teste('eu: devolve o administrador, sem senha nem hash', async () => {
  const r = await api('eu'); assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.dados.usuario.PERFIL, 'ADMIN'); assert.strictEqual(r.dados.trocarSenha, false);
  assert.ok(!JSON.stringify(r).includes('SENHA_HASH') && !JSON.stringify(r).includes('"SAL"'));
});
teste('senha errada 5 vezes bloqueia o e-mail; a senha certa também fica bloqueada', async () => {
  for (let i = 0; i < 5; i++) { const r = await atender(sql, { acao: 'entrar', dados: { email: S.email, senha: 'errada' + i } }); erro(r, 'E-mail ou senha incorretos'); }
  const r = await atender(sql, { acao: 'entrar', dados: { email: S.email, senha: S.senha } }); erro(r, 'Muitas tentativas'); assert.strictEqual(r.codigo, 'BLOQUEADO');
  await sql`delete from tentativas`;   // (o tempo de bloqueio é de 15 minutos: aqui só limpamos)
  const ok = await atender(sql, { acao: 'entrar', dados: { email: S.email, senha: S.senha } }); assert.ok(ok.ok, JSON.stringify(ok));
  token = ok.dados.token;
});
teste('e-mail inexistente dá a mesma mensagem (não revela quem existe)', async () => {
  erro(await atender(sql, { acao: 'entrar', dados: { email: 'ninguem@x.com', senha: 'abc12345' } }), 'E-mail ou senha incorretos');
});
teste('sair invalida o token', async () => {
  const e = await atender(sql, { acao: 'entrar', dados: { email: S.email, senha: S.senha } });
  const t2 = e.dados.token;
  assert.ok((await atender(sql, { acao: 'eu', token: t2 })).ok);
  assert.ok((await atender(sql, { acao: 'sair', token: t2 })).ok);
  erro(await atender(sql, { acao: 'eu', token: t2 }), 'Sessão inválida');
});

let forn, imp, srv, ctr, col, ofi;
teste('cadastros: criar imposto, serviço, centro de custo e fornecedor (CNPJ validado)', async () => {
  const lis = await api('cadastros.listar', { cadastro: 'impostos' }); assert.ok(lis.ok, JSON.stringify(lis));
  assert.strictEqual(lis.dados.registros.length, 7);   // INSS, ISS, IRRF, CSRF + PIS, COFINS, CSLL (v2.5)
  const s = await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '100', DESCRICAO: 'MANUTENÇÃO PREDIAL' } }); assert.ok(s.ok, JSON.stringify(s)); srv = s.dados.registro;
  erro(await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11.111.111/1111-11', RAZAO_SOCIAL: 'X' } }), 'CNPJ');
  const f = await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' } });
  assert.ok(f.ok, JSON.stringify(f)); forn = f.dados.registro; assert.strictEqual(forn.CNPJ, '11.222.333/0001-81'); assert.strictEqual(forn.ID, 'FOR-00001');
  // v2.4: o mesmo CNPJ pode ter outro cadastro; o sistema salva e só alerta
  const dup = await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11.222.333/0001-81', RAZAO_SOCIAL: 'OUTRA' } });
  assert.ok(dup.ok, JSON.stringify(dup)); assert.strictEqual(dup.dados.avisos.length, 1); assert.ok(dup.dados.avisos[0].includes('também está em outro cadastro: EMPRESA TESTE LTDA'), dup.dados.avisos[0]);
  assert.deepStrictEqual(f.dados.avisos, [], 'o primeiro cadastro não tem alerta');
  const alterar = await api('cadastros.atualizar', { cadastro: 'fornecedores', ID: dup.dados.registro.ID, dados: { CPRB: 'SIM' } }); assert.ok(alterar.ok); assert.deepStrictEqual(alterar.dados.avisos, [], 'mudar só a CPRB não repete o alerta');
  const alterar2 = await api('cadastros.atualizar', { cadastro: 'fornecedores', ID: dup.dados.registro.ID, dados: { CNPJ: '11222333000181' } }); assert.strictEqual(alterar2.dados.avisos.length, 1, 'regravar o CNPJ alerta de novo');
  assert.ok((await api('cadastros.inativar', { cadastro: 'fornecedores', ID: dup.dados.registro.ID })).ok);
  const of = await api('cadastros.criar', { cadastro: 'oficinas', dados: { CODIGO: '10', NOME: 'OFICINA CENTRAL', SERVICO_ID: srv.ID } }); assert.ok(of.ok, JSON.stringify(of)); ofi = of.dados.registro;
  const c = await api('cadastros.criar', { cadastro: 'centros', dados: { CODIGO: '878', DESCRICAO: 'UPA TESTE' } }); assert.ok(c.ok, JSON.stringify(c)); ctr = c.dados.registro;
  const o = await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Ana' } }); assert.ok(o.ok, JSON.stringify(o)); col = o.dados.registro;
  imp = (await api('cadastros.listar', { cadastro: 'impostos' })).dados.registros;
});
teste('tributação do fornecedor: 4 impostos ativos', async () => {
  for (const [sigla, aliq] of [['CSRF', '0,0465'], ['INSS', '0,11'], ['IRRF', '0,015'], ['ISS', '0,05']]) {
    const id = imp.find(i => i.SIGLA === sigla).ID;
    const r = await api('cadastros.criar', { cadastro: 'fornecedor_impostos', pai: forn.ID, dados: { IMPOSTO_ID: id, ALIQUOTA: aliq, TIPO_BASE: 'BRUTO' } });
    assert.ok(r.ok, sigla + ' ' + JSON.stringify(r));
  }
  const t = await api('tributacao.listar', { fornecedorId: forn.ID }); assert.ok(t.ok, JSON.stringify(t)); assert.strictEqual(t.dados.impostos.length, 4);
});
let nota;
teste('nota: prévia não grava; criar calcula 10.000 → retenções 2.215, líquido 7.785', async () => {
  const dados = { NUMERO_NF: '1001', FORNECEDOR_ID: forn.ID, SERVICO_ID: srv.ID, OFICINA_ID: ofi.ID, CENTRO_CUSTO_ID: ctr.ID, COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-03', VALOR_BRUTO: '10.000,00', PROCESSO_SEI: '04016-00144870/2026-19' };
  const p = await api('notas.calcular', { dados }); assert.ok(p.ok, JSON.stringify(p)); assert.strictEqual(p.dados.totalRetencoes, 2215);
  assert.strictEqual((await sql`select count(*)::int n from notas_fiscais`)[0].n, 0);
  const r = await api('notas.criar', { dados }); assert.ok(r.ok, JSON.stringify(r)); nota = r.dados.registro;
  assert.strictEqual(nota.TOTAL_RETENCOES, 2215); assert.strictEqual(nota.VALOR_LIQUIDO, 7785);
  const imps = await sql`select count(*)::int n from nota_impostos where nota_id = ${nota.ID}`; assert.strictEqual(imps[0].n, 4);
  const h = await sql`select acao from historico where registro_id = ${nota.ID}`; assert.ok(h.length >= 1);
});
teste('nota: criar com erro não deixa nada pela metade (nota repetida, sem fornecedor)', async () => {
  const antes = (await sql`select count(*)::int n from notas_fiscais`)[0].n;
  erro(await api('notas.criar', { dados: { NUMERO_NF: '1', FORNECEDOR_ID: 'FOR-99999', SERVICO_ID: srv.ID, CENTRO_CUSTO_ID: ctr.ID, COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-03', VALOR_BRUTO: '100', PROCESSO_SEI: '04016-00144870/2026-19' } }), 'Fornecedor');
  assert.strictEqual((await sql`select count(*)::int n from notas_fiscais`)[0].n, antes);
});
teste('notas.obter traz impostos e histórico; atualizar e mudar situação funcionam', async () => {
  const r = await api('notas.obter', { ID: nota.ID }); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.impostos.length, 4); assert.ok(r.dados.historico.length >= 1);
  const u = await api('notas.atualizar', { ID: nota.ID, dados: { OBSERVACOES: 'conferida' } }, { depois: [{ acao: 'notas.obter', dados: { ID: nota.ID } }] });
  assert.ok(u.ok, JSON.stringify(u)); assert.ok(u.depois[0].ok); assert.ok(u.depois[0].dados.historico.length >= 2, 'histórico novo aparece na mesma viagem');
  const s = await api('notas.situacao', { ID: nota.ID, situacao: 'LANCADA' }); assert.ok(s.ok, JSON.stringify(s));
  const l = await api('notas.listar', {}); assert.ok(l.ok, JSON.stringify(l)); assert.strictEqual(l.dados.registros.length, 1); assert.strictEqual(l.dados.registros[0].SITUACAO, 'LANCADA');
});
teste('diário: criar com colaborador, a situação segue a nota (lançada)', async () => {
  const r = await api('diario.criar', { dados: { PROCESSO_SEI: '04016-00144870/2026-19', DATA: '2026-11-04', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: col.ID } });
  assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.registro.SITUACAO, 'LANCADA');
  const c = await api('diario.cargas', { data: '2026-11-04' }); assert.ok(c.ok); assert.strictEqual(c.dados.colaboradores[0].CARGA, 1);
});
teste('lote: várias consultas numa viagem só; lote com gravação é recusado item a item', async () => {
  const r = await api('lote', { pedidos: [{ acao: 'eu' }, { acao: 'cadastros.listar', dados: { cadastro: 'impostos' } }, { acao: 'cadastros.criar', dados: { cadastro: 'colaboradores', dados: { NOME: 'Zé' } } }] });
  assert.ok(r.ok); assert.ok(r.dados[0].ok && r.dados[1].ok); assert.strictEqual(r.dados[2].ok, false); assert.ok(r.dados[2].erro.includes('consultas'));
  assert.strictEqual((await sql`select count(*)::int n from colaboradores`)[0].n, 1);
});
teste('usuários: criar OPERADOR; operador não grava cadastro; consulta não grava nota', async () => {
  const c = await api('usuarios.criar', { NOME: 'Operador Um', EMAIL: 'op@igesdf.org.br', PERFIL: 'OPERADOR' }); assert.ok(c.ok, JSON.stringify(c));
  const e = await atender(sql, { acao: 'entrar', dados: { email: 'op@igesdf.org.br', senha: c.dados.senhaTemporaria } }); assert.ok(e.ok); assert.strictEqual(e.dados.trocarSenha, true);
  erro(await atender(sql, { acao: 'cadastros.listar', dados: { cadastro: 'impostos' }, token: e.dados.token }), 'Troque a senha');
  const t = await atender(sql, { acao: 'trocarSenha', dados: { senhaAtual: c.dados.senhaTemporaria, novaSenha: 'OperadorNovo1' }, token: e.dados.token }); assert.ok(t.ok, JSON.stringify(t));
  const r = await atender(sql, { acao: 'cadastros.criar', dados: { cadastro: 'colaboradores', dados: { NOME: 'X' } }, token: t.dados.token });
  erro(r, 'permissão'); assert.strictEqual(r.codigo, 'SEM_PERMISSAO');
  erro(await atender(sql, { acao: 'usuarios.listar', token: t.dados.token }), 'permissão');
  // o token antigo (antes da troca de senha) deixou de valer
  erro(await atender(sql, { acao: 'eu', token: e.dados.token }), 'Sessão inválida');
});
teste('logs e histórico foram gravados (e as senhas nunca aparecem neles)', async () => {
  const logs = await sql`select evento from logs`; assert.ok(logs.length > 5); assert.ok(logs.some(l => l.evento === 'LOGIN_FALHA'));
  const h = await sql`select antes, depois from historico`; assert.ok(!JSON.stringify(h).match(/3\$\d+\$[0-9a-f]{20}/), 'hash de senha vazou no histórico');
  const ids = await sql`select id from historico order by length(id), id`; assert.strictEqual(ids[0].id, 'HIS-00001');
});
teste('painel de uso: administrador vê o dia de hoje', async () => {
  await new Promise(r => setTimeout(r, 200));
  const r = await api('uso.resumo'); assert.ok(r.ok, JSON.stringify(r)); assert.ok(r.dados.dias.length >= 1); assert.ok(r.dados.dias[0].pedidos > 10);
});
teste('troca de senha: a senha antiga deixa de entrar; a nova entra', async () => {
  erro(await atender(sql, { acao: 'entrar', dados: { email: S.email, senha: S.temp } }), 'incorretos');
  assert.ok((await atender(sql, { acao: 'entrar', dados: { email: S.email, senha: S.senha } })).ok);
});
await fim();
await sql.end();
