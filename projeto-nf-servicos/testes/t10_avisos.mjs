// Avisos do Diário: colaborador ligado a usuário, processos novos, "visto", regras e permissões.
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender } from './ambiente.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await sistemaInstalado('nf_avisos');
const { sql } = S;
const api = (acao, dados, token = S.token) => atender(sql, { acao, dados, token });
const entrar = async (email, perfil) => {
  const c = await api('usuarios.criar', { NOME: perfil + ' ' + email.split('@')[0], EMAIL: email, PERFIL: perfil });
  let r = await atender(sql, { acao: 'entrar', dados: { email, senha: c.dados.senhaTemporaria } });
  r = await atender(sql, { acao: 'trocarSenha', dados: { senhaAtual: c.dados.senhaTemporaria, novaSenha: 'Senha2026Forte' }, token: r.dados.token });
  return { token: r.dados.token, id: c.dados.registro ? c.dados.registro.ID : null };
};
const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'S' } })).dados.registro;
const forn = (await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' } })).dados.registro;
const ana = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Ana' } })).dados.registro;
const bruno = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Bruno' } })).dados.registro;
const uAna = await entrar('ana@x.com', 'OPERADOR');
const uBruno = await entrar('bruno@x.com', 'OPERADOR');
const uCons = await entrar('cons@x.com', 'CONSULTA');
const idDe = async email => (await sql`select id from usuarios where email = ${email}`)[0].id;
const idAna = await idDe('ana@x.com'), idBruno = await idDe('bruno@x.com'), idCons = await idDe('cons@x.com');
const sei = k => '04016-00130700/2026-' + String(k).padStart(2, '0');

let r = await api('avisos.meus', {}, uAna.token); assert.ok(r.ok); assert.strictEqual(r.dados.vinculado, false); assert.deepStrictEqual(r.dados.novos, []);
ok('usuário sem colaborador ligado: "vinculado: false", nada para avisar');

// ligar
r = await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: ana.ID, dados: { USUARIO_ID: idAna } }); assert.ok(r.ok, JSON.stringify(r));
assert.strictEqual(Number((await sql`select aviso_visto_seq from colaboradores where id = ${ana.ID}`)[0].aviso_visto_seq), 0, 'marca o início dos avisos (nenhuma distribuição antes)');
r = await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: bruno.ID, dados: { USUARIO_ID: idAna } });
assert.strictEqual(r.ok, false); assert.ok(r.erro.includes('já está ligado ao colaborador Ana'), r.erro);
ok('liga o usuário ao colaborador; o mesmo usuário em dois colaboradores é barrado');
r = await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: bruno.ID, dados: { USUARIO_ID: 'USR-99999' } }); assert.strictEqual(r.ok, false);
r = await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: bruno.ID, dados: { USUARIO_ID: idBruno } }); assert.ok(r.ok);
ok('usuário que não existe é recusado; Bruno ligado ao dele');

// operador não mexe em cadastros
r = await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: bruno.ID, dados: { USUARIO_ID: idCons } }, uAna.token); assert.strictEqual(r.codigo, 'SEM_PERMISSAO');
// a lista esconde as ligações de quem não é gestor
r = await api('cadastros.listar', { cadastro: 'colaboradores' }, uAna.token); assert.ok(r.ok);
assert.ok(r.dados.registros.every(x => x.USUARIO_ID === '') && r.dados.referencias.USUARIO_ID.length === 0); assert.ok(!JSON.stringify(r.dados).includes('@x.com'));
r = await api('cadastros.listar', { cadastro: 'colaboradores' }); assert.ok(r.dados.registros.find(x => x.ID === ana.ID).USUARIO_ID === idAna); assert.ok(r.dados.referencias.USUARIO_ID.some(o => o.rotulo.includes('ana@x.com')));
ok('quem não é gestor não vê quais usuários estão ligados (nem e-mails); o administrador vê');

// antes de chegar processo: nada
r = await api('avisos.meus', {}, uAna.token); assert.strictEqual(r.dados.vinculado, true); assert.strictEqual(r.dados.total, 0);
ok('ligado e sem processo novo: total 0');

// o admin registra 2 para a Ana e 1 para o Bruno
const reg = async (k, colab) => (await api('diario.criar', { dados: { PROCESSO_SEI: sei(k), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: colab } }));
r = await reg(1, ana.ID); assert.ok(r.ok, JSON.stringify(r));
const d2 = await reg(2, ana.ID); await reg(3, bruno.ID);
r = await api('avisos.meus', {}, uAna.token); assert.strictEqual(r.dados.total, 2); assert.strictEqual(r.dados.novos.length, 2);
assert.deepStrictEqual(r.dados.novos.map(x => x.PROCESSO_SEI), [sei(1), sei(2)]); assert.strictEqual(r.dados.novos[0].FORNECEDOR, 'EMPRESA TESTE LTDA');
r = await api('avisos.meus', {}, uBruno.token); assert.strictEqual(r.dados.total, 1);
ok('Ana vê só os 2 dela e Bruno só o dele');

// quem registra para si mesmo não é avisado
await api('diario.criar', { dados: { PROCESSO_SEI: sei(4), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: ana.ID } }, uAna.token);
r = await api('avisos.meus', {}, uAna.token); assert.strictEqual(r.dados.total, 2);
ok('processo que a própria Ana registrou para ela não gera aviso');

// "visto"
const ate = r.dados.ate;
const antesHist = (await sql`select count(*)::int n from historico where tabela = 'COLABORADORES' and registro_id = ${ana.ID}`)[0].n;
r = await api('avisos.visto', { ate }, uAna.token); assert.ok(r.ok, JSON.stringify(r));
r = await api('avisos.meus', {}, uAna.token); assert.strictEqual(r.dados.total, 0);
assert.strictEqual((await sql`select count(*)::int n from historico where tabela = 'COLABORADORES' and registro_id = ${ana.ID}`)[0].n, antesHist);
ok('depois do "visto" não aparece de novo, e isso não polui o histórico');
r = await api('avisos.meus', {}, uBruno.token); assert.strictEqual(r.dados.total, 1);
ok('o "visto" da Ana não mexe nos avisos do Bruno');

// reatribuir manualmente
r = await api('diario.atualizar', { ID: d2.dados.registro.ID, dados: { COLABORADOR_ID: bruno.ID } }); assert.ok(r.ok, JSON.stringify(r));
r = await api('avisos.meus', {}, uBruno.token); assert.strictEqual(r.dados.total, 2); assert.ok(r.dados.novos.some(x => x.PROCESSO_SEI === sei(2)));
r = await api('avisos.meus', {}, uAna.token); assert.strictEqual(r.dados.total, 0);
ok('mudar o colaborador no Diário avisa quem recebeu (e não quem perdeu)');
// mudar só a situação não vira aviso
await api('diario.atualizar', { ID: d2.dados.registro.ID, dados: { COLABORADOR_ID: bruno.ID } });
await api('diario.situacao', { ID: d2.dados.registro.ID, situacao: 'LANCADA' });
await api('avisos.visto', { ate: (await api('avisos.meus', {}, uBruno.token)).dados.ate }, uBruno.token);
await api('diario.situacao', { ID: d2.dados.registro.ID, situacao: 'PENDENTE' });
r = await api('avisos.meus', {}, uBruno.token); assert.strictEqual(r.dados.total, 0);
ok('mudar só a situação do processo não gera aviso novo');

// excluído não aparece; inativo
const d5 = await reg(5, bruno.ID); r = await api('avisos.meus', {}, uBruno.token); assert.strictEqual(r.dados.total, 1);
await api('diario.inativar', { ID: d5.dados.registro.ID }); r = await api('avisos.meus', {}, uBruno.token); assert.strictEqual(r.dados.total, 0);
ok('processo excluído do Diário some do aviso');

// consulta sem ligação e token ruim
r = await api('avisos.meus', {}, uCons.token); assert.strictEqual(r.codigo, 'SEM_PERMISSAO', 'v2.7: o Consulta não vê o Diário');
r = await api('avisos.visto', { ate: 1 }, uCons.token); assert.strictEqual(r.codigo, 'SEM_PERMISSAO');
for (const acao of ['diario.listar', 'diario.cargas', 'cadastros.listar', 'tributacao.listar', 'tributacao.resumo']) {
  r = await api(acao, { cadastro: 'fornecedores' }, uCons.token); assert.strictEqual(r.codigo, 'SEM_PERMISSAO', acao);
}
r = await api('notas.listar', {}, uCons.token); assert.ok(r.ok, 'o Consulta continua vendo as notas');
r = await api('notas.mv', {}, uCons.token); assert.ok(r.codigo !== 'SEM_PERMISSAO', 'o Consulta continua com a tela do MV');
r = await api('avisos.meus', {}, 'lixo.lixo.lixo.lixo'); assert.strictEqual(r.ok, false);
ok('sem ligação: nada acontece; sem login: recusado');

// desligar
r = await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: bruno.ID, dados: { USUARIO_ID: '' } }); assert.ok(r.ok);
r = await api('avisos.meus', {}, uBruno.token); assert.strictEqual(r.dados.vinculado, false);
ok('tirar a ligação desliga os avisos');

// "visto" com número inventado (maior que o existente) não esconde processos futuros
await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: bruno.ID, dados: { USUARIO_ID: idBruno } });
await api('avisos.visto', { ate: 999999 }, uBruno.token);
await reg(6, bruno.ID); r = await api('avisos.meus', {}, uBruno.token); assert.strictEqual(r.dados.total, 1);
ok('número inventado no "visto" não esconde processos novos');

// lista grande: só os 30 mais novos, mas o total é verdadeiro
for (let k = 10; k < 45; k++) await reg(k, ana.ID);
r = await api('avisos.meus', {}, uAna.token); assert.strictEqual(r.dados.total, 35); assert.strictEqual(r.dados.novos.length, 30); assert.strictEqual(r.dados.novos[29].PROCESSO_SEI, sei(44));
await api('avisos.visto', { ate: r.dados.ate }, uAna.token); assert.strictEqual((await api('avisos.meus', {}, uAna.token)).dados.total, 0);
ok('35 processos novos: mostra os 30 mais novos, total 35, e um "visto" limpa tudo');
await S.encerrar?.();
console.log(n + ' testes ok.');
process.exit(0);
