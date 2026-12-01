// Aviso no computador (push), na função de verdade (Deno + PostgreSQL) com um "serviço de push" falso.
process.env.NF_PUSH_LOCAL = '1';      // só no teste: deixa o endereço ser http://127.0.0.1
import { subirServidor } from './servidor_deno.mjs';
import assert from 'node:assert';
import http from 'node:http';
import crypto from 'node:crypto';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);

// serviço de push falso: guarda o que recebeu; o caminho /morto devolve 410
const recebidos = [];
const falso = http.createServer((req, res) => {
  let corpo = ''; req.on('data', d => { corpo += d; });
  req.on('end', () => { recebidos.push({ url: req.url, metodo: req.method, h: req.headers, corpo }); res.statusCode = req.url.startsWith('/morto') ? 410 : 201; res.end(); });
});
await new Promise(r => falso.listen(9911, '127.0.0.1', r));
const ep = nome => 'http://127.0.0.1:9911/' + nome + '-' + 'x'.repeat(30);

const S = await subirServidor('nf_push');
try {
  const api = (acao, dados, token) => S.chamar({ acao, dados, token });
  let r = await api('entrar', { email: S.email, senha: S.senhaTemporaria });
  r = await api('trocarSenha', { senhaAtual: S.senhaTemporaria, novaSenha: 'Instala2026Forte' }, r.dados.token);
  const admin = r.dados.token;
  const entrar = async (email, perfil) => {
    const c = await api('usuarios.criar', { NOME: perfil + ' ' + email.split('@')[0], EMAIL: email, PERFIL: perfil }, admin);
    let x = await api('entrar', { email, senha: c.dados.senhaTemporaria });
    x = await api('trocarSenha', { senhaAtual: c.dados.senhaTemporaria, novaSenha: 'Senha2026Forte' }, x.dados.token);
    return x.dados.token;
  };
  const tAna = await entrar('ana@x.com', 'OPERADOR'), tBruno = await entrar('bruno@x.com', 'OPERADOR');
  const idDe = async e => (await S.sql`select id from usuarios where email = ${e}`)[0].id;
  const idAna = await idDe('ana@x.com'), idBruno = await idDe('bruno@x.com');
  const srv = (await api('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'S' } }, admin)).dados.registro;
  const forn = (await api('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' } }, admin)).dados.registro;
  const ana = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Ana' } }, admin)).dados.registro;
  const bruno = (await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Bruno' } }, admin)).dados.registro;
  await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: ana.ID, dados: { USUARIO_ID: idAna } }, admin);
  await api('cadastros.atualizar', { cadastro: 'colaboradores', ID: bruno.ID, dados: { USUARIO_ID: idBruno } }, admin);
  const sei = k => '04016-00130700/2026-' + String(k).padStart(2, '0');
  const reg = (k, colab, token = admin) => api('diario.criar', { dados: { PROCESSO_SEI: sei(k), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: colab } }, token);

  // 1) chave: criada sozinha, só para quem está logado, e guardada no banco
  r = await api('push.obter', {}); assert.strictEqual(r.ok, false);
  r = await api('push.obter', {}, tAna); assert.ok(r.ok, JSON.stringify(r));
  const chave = r.dados.chave; assert.ok(/^[A-Za-z0-9_-]{87}$/.test(chave), 'chave pública no formato esperado: ' + chave);
  assert.strictEqual(r.dados.registrado, false);
  r = await api('push.obter', {}, tBruno); assert.strictEqual(r.dados.chave, chave);
  assert.strictEqual((await S.sql`select count(*)::int c from config where chave = 'vapid'`)[0].c, 1);
  ok('a chave é criada sozinha na primeira vez, é a mesma para todos e fica no banco');

  // 2) endereços inválidos são recusados
  for (const ruim of ['', 'https://example.com/push/abc'.padEnd(40, 'x'), 'https://fcm.googleapis.com.evil.com/x'.padEnd(40, 'x'), 'ftp://fcm.googleapis.com/fcm/send/xxxxxxxxxxxxxxxxxx', 'https://evil.com/fcm.googleapis.com/'.padEnd(50, 'x')]) {
    r = await api('push.inscrever', { endpoint: ruim }, tAna); assert.strictEqual(r.ok, false, 'aceitou: ' + ruim);
  }
  r = await api('push.inscrever', { endpoint: 'https://fcm.googleapis.com/fcm/send/' + 'a'.repeat(100) }, tAna); assert.ok(r.ok, JSON.stringify(r));
  r = await api('push.cancelar', { endpoint: 'https://fcm.googleapis.com/fcm/send/' + 'a'.repeat(100) }, tAna); assert.ok(r.ok);
  ok('só endereços dos serviços de push dos navegadores são aceitos (site qualquer, http e domínio parecido: recusados)');

  // 3) inscrever / listar / mesma inscrição não duplica
  r = await api('push.inscrever', { endpoint: ep('ana1') }, tAna); assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.dados.total, 1);
  r = await api('push.inscrever', { endpoint: ep('ana1') }, tAna); assert.strictEqual(r.dados.total, 1);
  r = await api('push.obter', { endpoint: ep('ana1') }, tAna); assert.strictEqual(r.dados.registrado, true);
  r = await api('push.obter', { endpoint: ep('outro') }, tAna); assert.strictEqual(r.dados.registrado, false);
  r = await api('push.inscrever', { endpoint: ep('bruno1') }, tBruno); assert.ok(r.ok);
  ok('registrar duas vezes o mesmo computador não duplica; a tela consegue perguntar se já está registrado');

  // 4) o admin entrega um processo para a Ana: o push chega, sem texto de processo, com assinatura válida
  recebidos.length = 0;
  r = await reg(1, ana.ID); assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(recebidos.length, 1, 'esperava 1 push, veio ' + recebidos.length);
  const p = recebidos[0];
  assert.strictEqual(p.metodo, 'POST'); assert.ok(p.url.startsWith('/ana1')); assert.strictEqual(p.corpo, '');
  assert.ok(Number(p.h.ttl) > 0);
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(p.h.authorization); assert.ok(m, p.h.authorization); assert.strictEqual(m[2], chave);
  const [cab, corpo, ass] = m[1].split('.');
  assert.deepStrictEqual(JSON.parse(Buffer.from(cab, 'base64url')), { typ: 'JWT', alg: 'ES256' });
  const dados = JSON.parse(Buffer.from(corpo, 'base64url'));
  assert.strictEqual(dados.aud, 'http://127.0.0.1:9911'); assert.ok(dados.exp > Date.now() / 1000 && dados.exp <= Date.now() / 1000 + 86400); assert.strictEqual(dados.sub, 'mailto:admin@igesdf.org.br');
  const bruta = Buffer.from(chave, 'base64url'); assert.strictEqual(bruta.length, 65); assert.strictEqual(bruta[0], 4);
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: bruta.subarray(1, 33).toString('base64url'), y: bruta.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(cab + '.' + corpo), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(ass, 'base64url')), 'assinatura inválida');
  assert.ok(!JSON.stringify(p).includes(sei(1)) && !JSON.stringify(p).includes('EMPRESA'));
  ok('processo entregue à Ana: 1 push só para o computador dela, sem corpo, com assinatura VAPID válida e sem dado do processo');

  // 5) quem registra para si mesmo não recebe; quem não tem push não recebe; Bruno recebe só o dele
  recebidos.length = 0;
  r = await reg(2, ana.ID, tAna); assert.ok(r.ok); assert.strictEqual(recebidos.length, 0);
  r = await reg(3, bruno.ID, tAna); assert.ok(r.ok); assert.strictEqual(recebidos.length, 1); assert.ok(recebidos[0].url.startsWith('/bruno1'));
  ok('quem entrega para si mesmo não recebe push; Bruno recebe só o que é dele');

  // 6) trocar o colaborador de um processo avisa o novo; mudar outra coisa não avisa
  recebidos.length = 0;
  const dia = r.dados.registro;
  r = await api('diario.atualizar', { ID: dia.ID, dados: { COLABORADOR_ID: ana.ID } }, admin); assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(recebidos.length, 1); assert.ok(recebidos[0].url.startsWith('/ana1'));
  recebidos.length = 0;
  r = await api('diario.atualizar', { ID: dia.ID, dados: { SITUACAO: 'LANCADA' } }, admin); assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(recebidos.length, 0);
  ok('trocar o colaborador avisa quem recebeu; alterar outro campo não avisa');

  // 7) dois computadores: os dois recebem; endereço morto (410) sai da lista
  r = await api('push.inscrever', { endpoint: ep('ana2') }, tAna); assert.strictEqual(r.dados.total, 2);
  r = await api('push.inscrever', { endpoint: ep('morto') }, tAna); assert.strictEqual(r.dados.total, 3);
  recebidos.length = 0;
  r = await reg(4, ana.ID); assert.ok(r.ok);
  assert.deepStrictEqual(recebidos.map(x => x.url.split('-')[0]).sort(), ['/ana1', '/ana2', '/morto']);
  const lista = JSON.parse((await S.sql`select valor from config where chave = ${'push_u:' + idAna}`)[0].valor);
  assert.strictEqual(lista.length, 2); assert.ok(!lista.some(x => x.includes('/morto')));
  ok('os dois computadores recebem; o endereço que o serviço diz não existir mais (410) é tirado da lista');

  // 8) trocar de usuário no mesmo navegador: o endereço passa para o novo usuário e sai do antigo
  r = await api('push.inscrever', { endpoint: ep('ana1') }, tBruno); assert.ok(r.ok);
  const listaAna = JSON.parse((await S.sql`select valor from config where chave = ${'push_u:' + idAna}`)[0].valor);
  assert.ok(!listaAna.some(x => x.includes('/ana1')) && listaAna.some(x => x.includes('/ana2')));
  recebidos.length = 0; r = await reg(5, ana.ID); assert.deepStrictEqual(recebidos.map(x => x.url.split('-')[0]), ['/ana2']);
  recebidos.length = 0; r = await reg(6, bruno.ID); assert.deepStrictEqual(recebidos.map(x => x.url.split('-')[0]).sort(), ['/ana1', '/bruno1']);
  ok('o mesmo navegador usado por outra pessoa passa a avisar a nova pessoa e deixa de avisar a anterior');

  // 9) cancelar; limite por usuário; usuário/colaborador inativos
  r = await api('push.cancelar', { endpoint: ep('ana2') }, tAna); assert.ok(r.ok); assert.strictEqual(r.dados.total, 0);
  recebidos.length = 0; r = await reg(7, ana.ID); assert.strictEqual(recebidos.length, 0);
  for (let i = 0; i < 10; i++) r = await api('push.inscrever', { endpoint: ep('lim' + i) }, tAna);
  assert.strictEqual(r.dados.total, 8);
  recebidos.length = 0;
  r = await api('cadastros.inativar', { cadastro: 'colaboradores', ID: ana.ID }, admin);
  r = await api('diario.criar', { dados: { PROCESSO_SEI: sei(8), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: bruno.ID } }, admin); assert.ok(r.ok);
  assert.deepStrictEqual(recebidos.map(x => x.url.split('-')[0]).sort(), ['/ana1', '/bruno1']);   // só os computadores do Bruno
  assert.ok(recebidos.every(x => !x.url.startsWith('/lim')));
  ok('cancelar para de avisar; o limite é de 8 computadores por pessoa; colaborador inativo não recebe');

  // 9b) aviso de teste: devolve o que cada serviço respondeu e só mexe nos computadores da própria pessoa
  r = await api('push.testar', {}, admin); assert.strictEqual(r.ok, false); assert.ok(/Nenhum computador/.test(r.erro));
  r = await api('push.cancelar', { endpoint: ep('lim9') }, tAna);
  for (let i = 0; i < 8; i++) r = await api('push.cancelar', { endpoint: ep('lim' + i) }, tAna);
  r = await api('push.inscrever', { endpoint: ep('ana-teste') }, tAna); r = await api('push.inscrever', { endpoint: ep('morto-teste') }, tAna);
  recebidos.length = 0;
  r = await api('push.testar', {}, tAna); assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.dados.resultados.some(x => x.status === 201) && r.dados.resultados.some(x => x.status === 410));
  assert.ok(r.dados.resultados.every(x => x.servico === '127.0.0.1') && !JSON.stringify(r.dados).includes('ana-teste'));
  assert.ok(recebidos.every(x => !x.url.startsWith('/bruno1')) && recebidos.length === r.dados.resultados.length);
  r = await api('push.testar', {}, tBruno); assert.ok(r.ok); assert.ok(r.dados.resultados.every(x => x.status === 201));
  ok('aviso de teste: cada computador recebe e a resposta traz o código de cada serviço (sem mostrar o endereço); só os da própria pessoa');
  r = await api('push.cancelar', { endpoint: ep('ana-teste') }, tAna);

  // 10) falha do serviço de push não derruba o Diário
  falso.close(); await new Promise(r => setTimeout(r, 100));
  r = await api('diario.criar', { dados: { PROCESSO_SEI: sei(9), DATA: '2026-11-16', FORNECEDOR_ID: forn.ID, COLABORADOR_ID: bruno.ID } }, admin);
  assert.ok(r.ok, 'o Diário deve gravar mesmo sem o serviço de push: ' + JSON.stringify(r));
  assert.strictEqual((await S.sql`select count(*)::int c from diario where processo_sei = ${sei(9)}`)[0].c, 1);
  ok('serviço de push fora do ar: o processo é gravado do mesmo jeito');

  // 11) a chave privada não vaza em nenhuma resposta nem no backup
  const priv = JSON.parse((await S.sql`select valor from config where chave = 'vapid'`)[0].valor).d;
  const bk = await api('backup.exportar', {}, admin); assert.ok(bk.ok);
  assert.ok(!JSON.stringify(bk).includes(priv) && !JSON.stringify(bk).includes('push_u:') && !JSON.stringify(bk).includes('127.0.0.1:9911'));
  assert.ok(!JSON.stringify(await api('push.obter', {}, tAna)).includes(priv));
  ok('a chave privada e os endereços não aparecem no backup nem nas respostas');

  console.log('Servidor sem erros inesperados:', /Erro no servidor/.test(S.log()) ? 'HÁ ERROS\n' + S.log() : 'ok');
  console.log(n + ' testes ok.');
} finally { await S.parar(); falso.close(); }
