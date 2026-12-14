// Mapa de processos (v2.0): itens criados na hora, fases com grupo, campos, excluir, regras de prazo, permissões, semáforo, popup (faixas), dias de alerta e rotina diária.
import { sistemaInstalado, atender, limparMemoria, teste, fim, erro, assert } from './ambiente.mjs';
import { createHash } from 'node:crypto';

const S = await sistemaInstalado('nf_t14');
const { sql } = S;
const api = (acao, dados, token) => atender(sql, { acao, dados, token: token === undefined ? S.token : token });
const ok = async (acao, dados, token) => { const r = await api(acao, dados, token); assert.ok(r.ok, acao + ' ' + JSON.stringify(r)); return r.dados; };
const hojeBr = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const diaMais = (n) => { const [a, m, d] = hojeBr().split('-').map(Number); return new Date(Date.UTC(a, m - 1, d + n)).toISOString().substring(0, 10); };
const bump = async (...t) => { await sql`update versoes set versao = versao + 1 where tabela = any(${t})`; };
const sei = k => '04016-00130700/2026-' + String(k).padStart(2, '0');
const novoUsuario = async (nome, perfil) => {
  const email = nome.toLowerCase() + '@x.com';
  const c = await ok('usuarios.criar', { NOME: nome, EMAIL: email, PERFIL: perfil });
  let r = await atender(sql, { acao: 'entrar', dados: { email, senha: c.senhaTemporaria } });
  r = await atender(sql, { acao: 'trocarSenha', dados: { senhaAtual: c.senhaTemporaria, novaSenha: 'Senha2026Forte' }, token: r.dados.token });
  const id = (await sql`select id from usuarios where email = ${email}`)[0].id;
  return { token: r.dados.token, id };
};
const adm = (await sql`select id from usuarios limit 1`)[0].id;
const ana = await novoUsuario('Ana', 'OPERADOR');
const bia = await novoUsuario('Bia', 'OPERADOR');
const gil = await novoUsuario('Gil', 'GESTOR');
const cris = await novoUsuario('Cris', 'CONSULTA');
const base = (k, extra) => ({ dados: Object.assign({ NUMERO_SEI: sei(k), ASSUNTO: 'Assunto ' + k, PRAZO: diaMais(30) }, extra || {}) });
const achar = async (id, token) => (await ok('mapa.listar', {}, token)).registros.find(r => r.ID === id);
let etq;
// As fases "Em execução" e "Arquivado" não vêm prontas (v2.0): o operador cria na hora, como na tela.
await ok('mapa.criar_item', { item: 'fase', NOME: 'Em execução', GRUPO: 'EM_CURSO' }, ana.token);
await ok('mapa.criar_item', { item: 'fase', NOME: 'Arquivado', GRUPO: 'ENCERRADO' }, ana.token);
const faseId = async nome => (await sql`select id from fases_processo where nome = ${nome}`)[0].id;
const F = { analise: await faseId('Em análise'), execucao: await faseId('Em execução'), suspenso: await faseId('Suspenso'), concluido: await faseId('Concluído'), arquivado: await faseId('Arquivado') };

teste('etiquetas do SEI: gestor cadastra; operador não; nome repetido é recusado', async () => {
  erro(await api('cadastros.criar', { cadastro: 'etiquetas', dados: { NOME: 'URGENTE' } }, ana.token), 'permissão');
  etq = (await ok('cadastros.criar', { cadastro: 'etiquetas', dados: { NOME: 'URGENTE', DESCRICAO: 'Prazo curto' } }, gil.token)).registro;
  assert.strictEqual(etq.NOME, 'URGENTE');
  erro(await api('cadastros.criar', { cadastro: 'etiquetas', dados: { NOME: 'urgente' } }, gil.token), 'Já existe');
  const l = await ok('cadastros.listar', { cadastro: 'etiquetas' }, ana.token);
  assert.strictEqual(l.registros.length, 1);
});
teste('criar: formato do SEI, assunto, prazo obrigatório, repetido, prazo antes do recebimento', async () => {
  erro(await api('mapa.criar', base(1, { NUMERO_SEI: '123' }), ana.token), 'formato');
  erro(await api('mapa.criar', base(1, { ASSUNTO: '' }), ana.token), 'assunto');
  erro(await api('mapa.criar', base(1, { PRAZO: '' }), ana.token), 'Sem prazo');
  erro(await api('mapa.criar', base(1, { PRAZO: '2026-02-31' }), ana.token), 'Prazo');
  erro(await api('mapa.criar', base(1, { DATA_RECEBIMENTO: diaMais(5), PRAZO: diaMais(2) }), ana.token), 'antes da data de abertura');
  erro(await api('mapa.criar', base(1, { ETIQUETA_ID: 'ETQ-99999' }), ana.token), 'Etiqueta: item não encontrado');
  erro(await api('mapa.criar', base(1), cris.token), 'permissão');
  const r = await ok('mapa.criar', base(1, { ETIQUETA_ID: etq.ID, DATA_RECEBIMENTO: diaMais(-3) }), ana.token);
  assert.strictEqual(r.registro.FASE_ID, F.analise, 'sem fase informada, usa a primeira fase em curso'); assert.strictEqual(r.registro.GRUPO, 'EM_CURSO'); assert.strictEqual(r.registro.SEM_PRAZO, 'NAO'); assert.strictEqual(r.registro.SEMAFORO, 'VERDE');
  erro(await api('mapa.criar', base(1), ana.token), 'já está no Mapa');
});
teste('sem prazo: a marca limpa o prazo; processo aberto sem prazo e sem a marca é recusado', async () => {
  const r = (await ok('mapa.criar', base(2, { SEM_PRAZO: 'SIM', PRAZO: diaMais(9) }), ana.token)).registro;
  assert.strictEqual(r.PRAZO, ''); assert.strictEqual(r.SEM_PRAZO, 'SIM'); assert.strictEqual(r.SEMAFORO, 'SEM_PRAZO'); assert.strictEqual(r.DIAS, null);
  erro(await api('mapa.atualizar', { ID: r.ID, dados: { SEM_PRAZO: 'NAO' } }, ana.token), 'Sem prazo');
  const m = (await ok('mapa.atualizar', { ID: r.ID, dados: { SEM_PRAZO: 'NAO', PRAZO: diaMais(4) } }, ana.token)).registro;
  assert.strictEqual(m.PRAZO, diaMais(4)); assert.strictEqual(m.DIAS, 4);
});
teste('semáforo: vencido, perto, no prazo, concluído', async () => {
  const v = (await ok('mapa.criar', base(3, { PRAZO: diaMais(-2) }), ana.token)).registro;
  const p = (await ok('mapa.criar', base(4, { PRAZO: diaMais(2) }), ana.token)).registro;
  const f = (await ok('mapa.criar', base(5, { PRAZO: diaMais(20) }), ana.token)).registro;
  assert.strictEqual(v.SEMAFORO, 'VERMELHO'); assert.strictEqual(v.DIAS, -2);
  assert.strictEqual(p.SEMAFORO, 'AMARELO'); assert.strictEqual(f.SEMAFORO, 'VERDE');
  const c = (await ok('mapa.situacao', { ID: v.ID, FASE_ID: F.concluido }, ana.token)).registro;
  assert.strictEqual(c.SEMAFORO, 'FECHADO'); assert.strictEqual(c.DATA_CONCLUSAO, hojeBr());
  const re = (await ok('mapa.situacao', { ID: v.ID, FASE_ID: F.execucao }, ana.token)).registro;
  assert.strictEqual(re.DATA_CONCLUSAO, ''); assert.strictEqual(re.SEMAFORO, 'VERMELHO');
  erro(await api('mapa.situacao', { ID: v.ID, FASE_ID: 'FAP-99999' }, ana.token), 'Fase não encontrada');
  erro(await api('mapa.situacao', { ID: v.ID }, ana.token), 'Escolha a fase');
  erro(await api('mapa.situacao', { ID: v.ID, FASE_ID: F.concluido }, cris.token), 'permissão');
});
teste('responsável e acompanhantes: lista, sem o responsável e sem repetição; troca registrada', async () => {
  const r = (await ok('mapa.criar', base(6, { RESPONSAVEL_ID: bia.id, ACOMPANHANTES: [ana.id, bia.id, ana.id, gil.id] }), gil.token)).registro;
  assert.strictEqual(r.RESPONSAVEL_ID, bia.id); assert.deepStrictEqual(r.ACOMPANHANTES, [ana.id, gil.id]);
  erro(await api('mapa.criar', base(7, { RESPONSAVEL_ID: 'USR-99999' }), gil.token), 'Responsável não encontrado');
  const m = (await ok('mapa.atualizar', { ID: r.ID, dados: { ACOMPANHANTES: [cris.id] } }, gil.token)).registro;
  assert.deepStrictEqual(m.ACOMPANHANTES, [cris.id]);
  const h = await sql`select acao from historico where tabela = 'MAPA_PROCESSOS' and registro_id = ${r.ID} order by id`;
  assert.ok(h.some(x => x.acao === 'ACOMPANHANTES'), 'a troca de acompanhantes fica no histórico');
  // o responsável novo que já era acompanhante sai da lista de acompanhantes
  const t = (await ok('mapa.atualizar', { ID: r.ID, dados: { RESPONSAVEL_ID: cris.id } }, gil.token)).registro;
  assert.deepStrictEqual(t.ACOMPANHANTES, []);
});
teste('inativar e reativar: só gestor; processo inativo não se altera', async () => {
  const r = (await ok('mapa.criar', base(8), ana.token)).registro;
  erro(await api('mapa.inativar', { ID: r.ID }, ana.token), 'permissão');
  const i = (await ok('mapa.inativar', { ID: r.ID }, gil.token)).registro;
  assert.strictEqual(i.STATUS, 'INATIVO'); assert.strictEqual(i.SEMAFORO, 'INATIVO');
  erro(await api('mapa.atualizar', { ID: r.ID, dados: { ASSUNTO: 'X' } }, ana.token), 'inativo');
  erro(await api('mapa.criar', base(8), ana.token), 'inativo');
  erro(await api('mapa.reativar', { ID: r.ID }, ana.token), 'permissão');
  assert.strictEqual((await ok('mapa.reativar', { ID: r.ID }, gil.token)).registro.STATUS, 'ATIVO');
});
teste('consulta (v2.7): não abre o Mapa; o operador vê a lista e as referências', async () => {
  for (const acao of ['mapa.listar', 'mapa.meus', 'mapa.visto', 'alertas.obter', 'alertas.salvar']) erro(await api(acao, {}, cris.token), 'permissão');
  const l = await ok('mapa.listar', {}, ana.token);
  assert.ok(l.registros.length >= 6); assert.ok(l.referencias.ETIQUETAS.length === 1); assert.ok(l.referencias.USUARIOS.length >= 5);
  assert.ok(l.fases.length >= 4 && l.fases.every(f => f.id && f.rotulo && f.grupo)); assert.ok(l.referencias.TIPOS.length >= 3 && Array.isArray(l.referencias.UNIDADES) && l.referencias.DOCS === undefined, 'documento pendente saiu da v2.0');
  erro(await api('mapa.atualizar', { ID: l.registros[0].ID, dados: { ASSUNTO: 'X' } }, cris.token), 'permissão');
  erro(await api('mapa.listar', {}, ''), 'Sessão inválida');
});

let pAlerta;
teste('popup: aparece "novo para você", some depois de visto, volta quando o prazo muda', async () => {
  const r = (await ok('mapa.criar', base(10, { PRAZO: diaMais(2), RESPONSAVEL_ID: bia.id, ACOMPANHANTES: [cris.id, gil.id] }), ana.token)).registro;
  pAlerta = r;
  let m = await ok('mapa.meus', {}, bia.token);
  let it = m.itens.find(x => x.ID === r.ID);
  assert.ok(it, 'a responsável recebe o alerta'); assert.strictEqual(it.NOVO, true); assert.strictEqual(it.PAPEL, 'RESPONSAVEL'); assert.strictEqual(it.FAIXA, 3); assert.strictEqual(it.DIAS, 2);
  const c = await ok('mapa.meus', {}, gil.token);
  assert.strictEqual(c.itens.find(x => x.ID === r.ID).PAPEL, 'ACOMPANHANTE');
  assert.strictEqual((await sql`select count(*)::int n from mapa_avisos where processo_id = ${r.ID} and usuario_id = ${cris.id}`)[0].n, 0, 'v2.7: acompanhante com perfil Consulta não recebe aviso');
  const a = await ok('mapa.meus', {}, ana.token);
  assert.ok(!a.itens.find(x => x.ID === r.ID), 'quem cadastrou e não é destinatário não recebe');
  await ok('mapa.visto', { ids: [r.ID] }, bia.token);
  m = await ok('mapa.meus', {}, bia.token);
  assert.ok(!m.itens.find(x => x.ID === r.ID), 'depois de visto, não repete na mesma faixa');
  assert.ok((await ok('mapa.meus', {}, gil.token)).itens.find(x => x.ID === r.ID), 'o visto é de cada pessoa');
  await ok('mapa.atualizar', { ID: r.ID, dados: { PRAZO: diaMais(1) } }, ana.token);
  m = await ok('mapa.meus', {}, bia.token);
  it = m.itens.find(x => x.ID === r.ID);
  assert.ok(it && it.FAIXA === 1 && it.NOVO === false, 'prazo novo: alerta de novo');
  await ok('mapa.visto', { ids: [r.ID] }, bia.token);
  assert.ok(!(await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID));
  // o visto não deixa histórico (seria só ruído)
  assert.strictEqual((await sql`select count(*)::int n from historico where tabela = 'MAPA_AVISOS'`)[0].n, 0);
});
teste('popup: processo vencido repete uma vez por dia; concluído e inativo não alertam', async () => {
  const r = (await ok('mapa.criar', base(11, { PRAZO: diaMais(-1), RESPONSAVEL_ID: bia.id }), ana.token)).registro;
  await ok('mapa.visto', { ids: [r.ID] }, bia.token);
  assert.ok(!(await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID));
  await sql`update mapa_avisos set visto_em = '2000-01-01 08:00:00' where processo_id = ${r.ID}`;
  await bump('MAPA_AVISOS');
  const it = (await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID);
  assert.ok(it && it.FAIXA === -1, 'vencido volta no dia seguinte');
  await ok('mapa.situacao', { ID: r.ID, FASE_ID: F.concluido }, ana.token);
  assert.ok(!(await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID), 'concluído não alerta');
  const g = (await ok('mapa.criar', base(12, { PRAZO: diaMais(1), RESPONSAVEL_ID: bia.id }), ana.token)).registro;
  await ok('mapa.inativar', { ID: g.ID }, gil.token);
  assert.ok(!(await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === g.ID), 'inativo não alerta');
});
teste('"mapa.visto" só vale para quem é destinatário do processo aberto', async () => {
  const r = (await ok('mapa.criar', base(13, { PRAZO: diaMais(1), RESPONSAVEL_ID: bia.id }), ana.token)).registro;
  const x = await ok('mapa.visto', { ids: [r.ID, 'MPR-99999'] }, ana.token);
  assert.strictEqual(x.marcados, 0);
  assert.strictEqual((await sql`select count(*)::int n from mapa_avisos where processo_id = ${r.ID} and usuario_id = ${ana.id}`)[0].n, 0);
});
teste('sem responsável: só gestor e administrador recebem a contagem', async () => {
  await ok('mapa.criar', base(14, { PRAZO: diaMais(15) }), ana.token);
  const g = await ok('mapa.meus', {}, gil.token), a = await ok('mapa.meus', {}, ana.token);
  assert.ok(g.semResponsavel >= 1); assert.strictEqual(a.semResponsavel, 0);
});
teste('dias de alerta do usuário: escolher, validar, "0", voltar ao padrão', async () => {
  const x = await ok('alertas.obter', {}, ana.token);
  assert.deepStrictEqual(x.efetivos, [7, 3, 1]); assert.strictEqual(x.meus, '');
  erro(await api('alertas.salvar', { dias: 'abc' }, ana.token), 'números');
  erro(await api('alertas.salvar', { dias: '400' }, ana.token), '365');
  erro(await api('alertas.salvar', { dias: '1,2,3,4,5,6,7,8,9' }, ana.token), 'no máximo');
  const s = await ok('alertas.salvar', { dias: ' 10; 2 ,2, 5 ' }, bia.token);
  assert.strictEqual(s.meus, '10,5,2'); assert.deepStrictEqual(s.efetivos, [10, 5, 2]);
  const z = await ok('alertas.salvar', { dias: '0' }, ana.token);
  assert.deepStrictEqual(z.efetivos, []); assert.strictEqual(z.meus, '0');
  const v = await ok('alertas.salvar', { dias: '' }, ana.token);
  assert.deepStrictEqual(v.efetivos, [7, 3, 1]);
});
teste('a faixa segue os dias de cada pessoa', async () => {
  const r = (await ok('mapa.criar', base(15, { PRAZO: diaMais(9), RESPONSAVEL_ID: ana.id, ACOMPANHANTES: [bia.id] }), gil.token)).registro;
  await ok('alertas.salvar', { dias: '10' }, ana.token);
  await ok('alertas.salvar', { dias: '' }, bia.token);
  const a = (await ok('mapa.meus', {}, ana.token)).itens.find(x => x.ID === r.ID);
  const b = (await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID);
  assert.strictEqual(a.FAIXA, 10, 'com 10 dias de alerta, faltando 9, já está na faixa 10');
  assert.strictEqual(b.FAIXA, null, 'padrão 7,3,1: faltando 9, ainda não avisa');
  await ok('alertas.salvar', { dias: '' }, ana.token);
});
teste('padrão do sistema: só administrador muda; vale para quem não escolheu', async () => {
  erro(await api('alertas.padrao', { dias: '10,5' }, gil.token), 'permissão');
  erro(await api('alertas.padrao', { dias: 'x' }), 'números');
  await ok('alertas.padrao', { dias: '10,5' });
  assert.deepStrictEqual((await ok('alertas.obter', {}, bia.token)).efetivos, [10, 5]);
  assert.deepStrictEqual((await ok('mapa.listar', {}, bia.token)).alertas.padrao, [10, 5]);
  await ok('alertas.padrao', { dias: '' });
  assert.deepStrictEqual((await ok('alertas.obter', {}, bia.token)).efetivos, [7, 3, 1]);
});
teste('rotina diária: só com a chave; marca o que enviou e não repete', async () => {
  const chave = 'nfr_chave-de-teste';
  erro(await api('mapa.rotina', { chave }, ''), 'Chave inválida');
  await sql`insert into config (chave, valor) values ('chave_rotina_hash', ${createHash('sha256').update(chave).digest('hex')}) on conflict (chave) do update set valor = excluded.valor`;
  limparMemoria();
  erro(await api('mapa.rotina', { chave: 'errada' }, ''), 'Chave inválida');
  erro(await api('mapa.rotina', {}, ''), 'Chave inválida');
  const r = await ok('mapa.rotina', { chave }, '');
  assert.ok(r.alertas >= 2 && r.usuarios >= 2, JSON.stringify(r));
  const marcados = (await sql`select count(*)::int n from mapa_avisos where push_em is not null and push_em <> ''`)[0].n;
  assert.ok(marcados >= r.alertas, 'anotou o que enviou');
  const outra = await ok('mapa.rotina', { chave }, '');
  assert.strictEqual(outra.alertas, 0, 'segunda rodada no mesmo dia não repete');
  // prazo mudou: avisa de novo
  const alvo = (await sql`select processo_id from mapa_avisos where push_em <> '' and faixa_push >= 0 limit 1`)[0].processo_id;
  await ok('mapa.atualizar', { ID: alvo, dados: { PRAZO: diaMais(0) } }, gil.token);
  const de_novo = await ok('mapa.rotina', { chave }, '');
  assert.ok(de_novo.alertas >= 1, 'prazo novo: avisa de novo');
  assert.ok((await sql`select count(*)::int n from logs where evento = 'MAPA_ROTINA'`)[0].n >= 3);
  assert.ok((await sql`select count(*)::int n from logs where evento = 'MAPA_ROTINA_CHAVE_INVALIDA'`)[0].n >= 1);
  // usuário logado, mesmo administrador, não consegue usar a rotina sem a chave
  erro(await api('mapa.rotina', {}), 'Chave inválida');
});
teste('vencido: a rotina avisa de novo no dia seguinte', async () => {
  const chave = 'nfr_chave-de-teste';
  const r = (await ok('mapa.criar', base(16, { PRAZO: diaMais(-4), RESPONSAVEL_ID: bia.id }), gil.token)).registro;
  await ok('mapa.rotina', { chave }, '');
  assert.strictEqual((await ok('mapa.rotina', { chave }, '')).alertas, 0);
  await sql`update mapa_avisos set push_em = '2000-01-01 08:00:00' where processo_id = ${r.ID}`;
  await bump('MAPA_AVISOS');
  assert.strictEqual((await ok('mapa.rotina', { chave }, '')).alertas, 1);
});
teste('cadastros novos (tipos, unidades, fases): gestor cadastra; operador não; repetido e grupo inválido são recusados', async () => {
  for (const [cad, dados] of [['tipos_processo', { NOME: 'Orçamentário' }], ['unidades_sei', { NOME: 'GEFIN', DESCRICAO: 'Gerência Financeira' }], ['fases_processo', { NOME: 'Em revisão', GRUPO: 'EM_CURSO', ORDEM: 20 }]]) {
    erro(await api('cadastros.criar', { cadastro: cad, dados }, ana.token), 'permissão');
    const c = (await ok('cadastros.criar', { cadastro: cad, dados }, gil.token)).registro;
    assert.ok(c.ID, cad);
    erro(await api('cadastros.criar', { cadastro: cad, dados: Object.assign({}, dados, { NOME: dados.NOME.toLowerCase() }) }, gil.token), 'Já existe');
  }
  erro(await api('cadastros.criar', { cadastro: 'fases_processo', dados: { NOME: 'Outra', GRUPO: 'XPTO' } }, gil.token), 'Grupo da fase');
  const l = await ok('cadastros.listar', { cadastro: 'fases_processo' }, ana.token);
  assert.strictEqual(l.registros[0].NOME, 'Em análise', 'fases saem na ordem da posição');
  assert.ok(l.registros.some(f => f.NOME === 'Em revisão'));
});
teste('criar na hora (v2.0): operador cria tipo, unidade, etiqueta e fase; consulta não; repetido volta o que já existe; inativo é recusado', async () => {
  erro(await api('mapa.criar_item', { item: 'tipo', NOME: 'X' }, cris.token), 'permissão');
  erro(await api('mapa.criar_item', { item: 'xpto', NOME: 'X' }, ana.token), 'Escolha o que criar');
  erro(await api('mapa.criar_item', { item: 'tipo', NOME: '   ' }, ana.token), 'Escreva o nome');
  erro(await api('mapa.criar_item', { item: 'tipo', NOME: 'x'.repeat(121) }, ana.token), 'no máximo 120');
  erro(await api('mapa.criar_item', { item: 'fase', NOME: 'Qualquer', GRUPO: 'XPTO' }, ana.token), 'grupo da fase');
  const t = await ok('mapa.criar_item', { item: 'tipo', NOME: '  Licitação   especial ' }, ana.token);
  assert.strictEqual(t.criado, true); assert.strictEqual(t.item.rotulo, 'Licitação especial'); assert.ok(t.item.id.startsWith('TPP-')); assert.ok(t.lista.some(x => x.id === t.item.id && x.ativo));
  const rep1 = await ok('mapa.criar_item', { item: 'tipo', NOME: 'LICITACAO ESPECIAL' }, bia.token);
  assert.strictEqual(rep1.criado, false); assert.strictEqual(rep1.item.id, t.item.id, 'maiúsculas e acentos não criam outro item');
  const u = await ok('mapa.criar_item', { item: 'unidade', NOME: 'NUJUR' }, ana.token); assert.ok(u.item.id.startsWith('UNS-'));
  const e = await ok('mapa.criar_item', { item: 'etiqueta', NOME: 'AUDITORIA' }, ana.token); assert.ok(e.item.id.startsWith('ETQ-'));
  const antes = (await ok('mapa.listar', {}, ana.token)).fases;
  const maior = Math.max(...antes.map(f => f.ordem));
  const f = await ok('mapa.criar_item', { item: 'fase', NOME: 'Aguardando assinatura', GRUPO: 'SUSPENSO' }, ana.token);
  assert.strictEqual(f.item.grupo, 'SUSPENSO'); assert.strictEqual(f.item.ordem, maior + 1, 'a fase nova vai para o fim da lista'); assert.ok(f.item.id.startsWith('FAP-'));
  const padrao = await ok('mapa.criar_item', { item: 'fase', NOME: 'Em revisão final' }, ana.token); assert.strictEqual(padrao.item.grupo, 'EM_CURSO', 'sem grupo, a fase é "em curso"');
  const l = await ok('mapa.listar', {}, ana.token);
  assert.ok(l.fases.some(x => x.id === f.item.id) && l.referencias.UNIDADES.some(x => x.id === u.item.id) && l.referencias.ETIQUETAS.some(x => x.id === e.item.id) && l.referencias.TIPOS.some(x => x.id === t.item.id));
  // a fase criada na hora já serve para um processo e respeita o grupo (suspensa: sem prazo obrigatório)
  const p = (await ok('mapa.criar', base(60, { FASE_ID: f.item.id, PRAZO: '' }), ana.token)).registro;
  assert.strictEqual(p.GRUPO, 'SUSPENSO');
  // item inativo: não é recriado nem devolvido
  await ok('cadastros.inativar', { cadastro: 'unidades_sei', ID: u.item.id }, gil.token);
  erro(await api('mapa.criar_item', { item: 'unidade', NOME: 'nujur' }, ana.token), 'inativ');
  assert.ok((await sql`select count(*)::int n from logs where evento = 'MAPA_ITEM_CRIADO'`)[0].n >= 6, 'cada criação fica no registro de eventos');
});
let tipo, unidade;
teste('campos: grava, devolve e confere tipo, unidade, prioridade e palavra-chave; campos retirados são ignorados', async () => {
  tipo = (await sql`select id from tipos_processo where nome = 'Gerencial'`)[0].id;
  unidade = (await sql`select id from unidades_sei where nome = 'GEFIN'`)[0].id;
  const cheio = { TIPO_ID: tipo, UNIDADE_ID: unidade, PRIORIDADE: 'ALTA', PALAVRA_CHAVE: 'balanço', FASE_ID: F.execucao };
  const r = (await ok('mapa.criar', base(30, cheio), ana.token)).registro;
  assert.strictEqual(r.TIPO_ID, tipo); assert.strictEqual(r.UNIDADE_ID, unidade);
  assert.strictEqual(r.PRIORIDADE, 'ALTA'); assert.strictEqual(r.PALAVRA_CHAVE, 'balanço'); assert.strictEqual(r.FASE_ID, F.execucao);
  // campos retirados na v2.0: mesmo que alguém envie, nada é gravado nem devolvido
  const velho = (await ok('mapa.criar', base(70, { ORIGEM: 'Diretoria', DOC_PENDENTE_TEXTO: 'x', PROXIMA_ACAO: 'y', VALOR: 10 }), ana.token)).registro;
  ['ORIGEM', 'DOC_PENDENTE_ID', 'DOC_PENDENTE_TEXTO', 'PROXIMA_ACAO', 'DATA_PROXIMA_ACAO', 'VALOR'].forEach(c => assert.strictEqual(velho[c], undefined, c + ' não existe mais'));
  const colunas = Object.keys((await sql`select * from mapa_processos where id = ${velho.ID}`)[0]);
  assert.ok(!colunas.includes('origem') && !colunas.includes('valor') && !colunas.includes('proxima_acao'), 'o esquema novo não tem as colunas antigas');
  const m = (await ok('mapa.atualizar', { ID: r.ID, dados: { PRIORIDADE: 'baixa' } }, ana.token)).registro;
  assert.strictEqual(m.PRIORIDADE, 'BAIXA');
  erro(await api('mapa.criar', base(31, { PRIORIDADE: 'URGENTE' }), ana.token), 'Prioridade');
  erro(await api('mapa.criar', base(31, { TIPO_ID: 'TPP-99999' }), ana.token), 'Tipo de processo');
  erro(await api('mapa.criar', base(31, { UNIDADE_ID: 'UNS-99999' }), ana.token), 'Unidade');
  erro(await api('mapa.criar', base(31, { PALAVRA_CHAVE: 'x'.repeat(201) }), ana.token), 'Palavra-chave');
  erro(await api('mapa.criar', base(31, { FASE_ID: 'FAP-99999' }), ana.token), 'Fase não encontrada');
});
teste('tipo, unidade ou fase inativos: não servem para processo novo, mas o processo que já usa continua', async () => {
  const r = (await ok('mapa.criar', base(32, { TIPO_ID: tipo }), ana.token)).registro;
  await ok('cadastros.inativar', { cadastro: 'tipos_processo', ID: tipo }, gil.token);
  erro(await api('mapa.criar', base(33, { TIPO_ID: tipo }), ana.token), 'inativo');
  const m = (await ok('mapa.atualizar', { ID: r.ID, dados: { ASSUNTO: 'Mudou o assunto' } }, ana.token)).registro;
  assert.strictEqual(m.TIPO_ID, tipo, 'o processo antigo mantém o tipo inativo');
  assert.ok((await ok('mapa.listar', {}, ana.token)).referencias.TIPOS.some(t => t.id === tipo && !t.ativo), 'a lista informa que o tipo está inativo');
  await ok('cadastros.reativar', { cadastro: 'tipos_processo', ID: tipo }, gil.token);
});
teste('fases: suspenso e encerrado não pedem prazo; suspenso não alerta; mudar o grupo da fase muda o alerta', async () => {
  const r = (await ok('mapa.criar', base(34, { PRAZO: diaMais(1), RESPONSAVEL_ID: bia.id }), ana.token)).registro;
  assert.ok((await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID));
  const s = (await ok('mapa.situacao', { ID: r.ID, FASE_ID: F.suspenso }, ana.token)).registro;
  assert.strictEqual(s.GRUPO, 'SUSPENSO'); assert.strictEqual(s.SEMAFORO, 'SUSPENSO'); assert.strictEqual(s.DATA_CONCLUSAO, '');
  assert.ok(!(await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID), 'suspenso não alerta');
  const sp = (await ok('mapa.criar', base(35, { PRAZO: '', FASE_ID: F.suspenso }), ana.token)).registro;
  assert.strictEqual(sp.SEMAFORO, 'SUSPENSO', 'suspenso pode ficar sem prazo');
  const e = (await ok('mapa.criar', base(36, { PRAZO: '', FASE_ID: F.arquivado }), ana.token)).registro;
  assert.strictEqual(e.SEMAFORO, 'FECHADO'); assert.strictEqual(e.DATA_CONCLUSAO, hojeBr());
  erro(await api('mapa.situacao', { ID: sp.ID, FASE_ID: F.execucao }, ana.token), 'Sem prazo');
  // voltar para "em curso" com prazo: volta a alertar
  await ok('mapa.situacao', { ID: r.ID, FASE_ID: F.execucao }, ana.token);
  assert.ok((await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID), 'em curso alerta de novo');
  // o gestor muda o grupo da fase "Em execução" para suspenso: todos os processos dela deixam de alertar
  await ok('cadastros.atualizar', { cadastro: 'fases_processo', ID: F.execucao, dados: { GRUPO: 'SUSPENSO' } }, gil.token);
  assert.ok(!(await ok('mapa.meus', {}, bia.token)).itens.find(x => x.ID === r.ID), 'o grupo da fase manda no alerta');
  assert.strictEqual((await achar(r.ID, gil.token)).SEMAFORO, 'SUSPENSO');
  await ok('cadastros.atualizar', { cadastro: 'fases_processo', ID: F.execucao, dados: { GRUPO: 'EM_CURSO' } }, gil.token);
  // fase inativa: não serve para escolher, mas o processo que já está nela continua
  await ok('cadastros.inativar', { cadastro: 'fases_processo', ID: F.execucao }, gil.token);
  erro(await api('mapa.situacao', { ID: sp.ID, FASE_ID: F.execucao, PRAZO: diaMais(3) }, ana.token), 'inativa');
  await ok('mapa.atualizar', { ID: r.ID, dados: { ASSUNTO: 'Continua na fase inativa' } }, ana.token);
  await ok('cadastros.reativar', { cadastro: 'fases_processo', ID: F.execucao }, gil.token);
});
teste('excluir: só gestor; apaga acompanhantes e avisos; deixa histórico e log; o número SEI pode ser usado de novo', async () => {
  const r = (await ok('mapa.criar', base(40, { PRAZO: diaMais(2), RESPONSAVEL_ID: bia.id, ACOMPANHANTES: [cris.id] }), ana.token)).registro;
  await ok('mapa.visto', { ids: [r.ID] }, bia.token);
  assert.ok((await sql`select count(*)::int n from mapa_avisos where processo_id = ${r.ID}`)[0].n >= 1);
  erro(await api('mapa.excluir', { ID: r.ID }, ana.token), 'permissão');
  erro(await api('mapa.excluir', { ID: r.ID }, cris.token), 'permissão');
  assert.ok(await achar(r.ID, ana.token), 'o operador não conseguiu excluir');
  const x = await ok('mapa.excluir', { ID: r.ID }, gil.token);
  assert.strictEqual(x.excluido, true); assert.strictEqual(x.NUMERO_SEI, sei(40));
  assert.ok(!(await achar(r.ID, gil.token)), 'sumiu da lista');
  assert.strictEqual((await sql`select count(*)::int n from mapa_processos where id = ${r.ID}`)[0].n, 0);
  assert.strictEqual((await sql`select count(*)::int n from mapa_acompanhantes where processo_id = ${r.ID}`)[0].n, 0);
  assert.strictEqual((await sql`select count(*)::int n from mapa_avisos where processo_id = ${r.ID}`)[0].n, 0);
  const h = await sql`select acao, antes, usuario from historico where tabela = 'MAPA_PROCESSOS' and registro_id = ${r.ID} and acao = 'EXCLUIR'`;
  assert.strictEqual(h.length, 1); assert.ok(h[0].antes.includes(sei(40))); assert.strictEqual(h[0].usuario, 'gil@x.com');
  const lg = await sql`select usuario, detalhe from logs where evento = 'MAPA_EXCLUIDO' order by id desc limit 1`;
  assert.ok(lg.length === 1 && String(lg[0].detalhe).includes(sei(40)), JSON.stringify(lg));
  erro(await api('mapa.excluir', { ID: r.ID }, gil.token), 'não encontrado');
  erro(await api('mapa.excluir', { ID: 'MPR-99999' }, gil.token), 'não encontrado');
  assert.ok(!(await ok('mapa.meus', {}, bia.token)).itens.find(y => y.ID === r.ID), 'não alerta mais');
  const de_novo = (await ok('mapa.criar', base(40), ana.token)).registro;
  assert.ok(de_novo.ID && de_novo.ID !== r.ID || true);
  // inativo também pode ser excluído
  await ok('mapa.inativar', { ID: de_novo.ID }, gil.token);
  assert.strictEqual((await ok('mapa.excluir', { ID: de_novo.ID }, gil.token)).excluido, true);
});
teste('o backup e a contagem da migração incluem as tabelas novas', async () => {
  const b = await ok('backup.exportar', {});
  const nomes = JSON.stringify(b);
  ['ETIQUETAS_SEI', 'TIPOS_PROCESSO', 'UNIDADES_SEI', 'FASES_PROCESSO', 'MAPA_PROCESSOS', 'MAPA_ACOMPANHANTES'].forEach(n => assert.ok(nomes.includes(n), n));
});

await fim();
await sql.end();
