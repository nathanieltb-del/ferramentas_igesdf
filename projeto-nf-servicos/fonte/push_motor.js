/* ============================================================================
 * PUSH (parte do motor): quem recebe aviso no computador e quando avisar.
 *  O envio de verdade (rede) é feito fora do motor, em fonte/push.js, só DEPOIS que a gravação deu certo.
 *  Os endereços de entrega de cada usuário ficam na tabela "config", na chave "push_u:<ID do usuário>",
 *  como uma lista em JSON. O push vai SEM texto de processo: a mensagem é fixa, escrita na tela.
 * ========================================================================== */

const PUSH_MAX_POR_USUARIO = 8;      // um por computador; o mais antigo sai quando passa disso

ACOES['push.obter'] = { minimo: 'CONSULTA', fn: acaoPushObter_ };
ACOES['push.inscrever'] = { minimo: 'CONSULTA', fn: acaoPushInscrever_ };
ACOES['push.cancelar'] = { minimo: 'CONSULTA', fn: acaoPushCancelar_ };
ACOES['push.testar'] = { minimo: 'CONSULTA', fn: acaoPushTestar_ };

// Só endereços dos serviços de push dos navegadores (evita que alguém faça o servidor chamar um site qualquer).
function pushEndpointValido_(e, permitirLocal) {
  e = String(e || '');
  if (e.length < 20 || e.length > 700) return false;
  if (permitirLocal && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/[^\s"\\]*$/.test(e)) return true;
  return /^https:\/\/(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)\/[^\s"\\]*$/i.test(e);
}

function pushListaDe_(texto) {
  if (!texto) return [];
  try {
    const l = JSON.parse(texto);
    return Array.isArray(l) ? l.filter(function (x) { return typeof x === 'string'; }) : [];
  } catch (e) { return []; }
}

function pushMinhaLista_(ctx) {
  return _pre.pushDe === ctx.usuario.ID ? pushListaDe_(_pre.pushLista) : [];
}

function pushChaveDoUsuario_(ctx) { return 'push_u:' + ctx.usuario.ID; }

// Devolve a chave pública (a tela precisa dela para pedir o push ao navegador) e se este computador já está registrado.
function acaoPushObter_(ctx, d) {
  const lista = pushMinhaLista_(ctx);
  const ep = String((d && d.endpoint) || '');
  return { chave: String(_pre.pushPublica || ''), registrado: !!ep && lista.indexOf(ep) >= 0, total: lista.length };
}

function acaoPushInscrever_(ctx, d) {
  const ep = String((d && d.endpoint) || '');
  if (!pushEndpointValido_(ep, _pre.pushLocal)) throw negocio_('Este navegador não é aceito para o aviso no computador.');
  let lista = pushMinhaLista_(ctx).filter(function (x) { return x !== ep; });
  lista.push(ep);
  if (lista.length > PUSH_MAX_POR_USUARIO) lista = lista.slice(lista.length - PUSH_MAX_POR_USUARIO);
  _ops.push({ t: 'cfg', chave: pushChaveDoUsuario_(ctx), valor: JSON.stringify(lista) });
  // Se este computador estava ligado a OUTRA pessoa (troca de usuário no mesmo navegador), sai da lista dela.
  (_pre.pushOutros || []).forEach(function (o) {
    if (o.chave === pushChaveDoUsuario_(ctx)) return;
    _ops.push({ t: 'cfg', chave: o.chave, valor: JSON.stringify(pushListaDe_(o.valor).filter(function (x) { return x !== ep; })) });
  });
  log_('INFO', 'PUSH_ATIVADO', 'Aviso no computador ligado (' + lista.length + ' computador(es)).', ctx.usuario.EMAIL);
  return { registrado: true, total: lista.length };
}

function acaoPushCancelar_(ctx, d) {
  const ep = String((d && d.endpoint) || '');
  const lista = pushMinhaLista_(ctx).filter(function (x) { return x !== ep; });
  _ops.push({ t: 'cfg', chave: pushChaveDoUsuario_(ctx), valor: JSON.stringify(lista) });
  log_('INFO', 'PUSH_DESLIGADO', 'Aviso no computador desligado.', ctx.usuario.EMAIL);
  return { registrado: false, total: lista.length };
}

// Manda um aviso de teste para os computadores de quem está logado e devolve o que cada serviço respondeu (o envio é feito pela camada do banco).
function acaoPushTestar_(ctx) {
  if (!pushMinhaLista_(ctx).length) throw negocio_('Nenhum computador está ligado para o seu usuário. Ligue os avisos neste computador primeiro.');
  _pushTeste = ctx.usuario.ID;
  return { preparado: true };
}

// Chamada quando um processo do Diário vai para um colaborador. Só marca quem deve ser avisado; o envio vem depois da gravação.
function avisarPush_(colaboradorId, ctx) {
  const c = obter_('COLABORADORES', String(colaboradorId || ''));
  if (!c || c.STATUS !== 'ATIVO' || !c.USUARIO_ID || c.USUARIO_ID === ctx.usuario.ID) return;
  const u = obter_('USUARIOS', c.USUARIO_ID);
  if (!u || u.STATUS !== 'ATIVO' || u.PERFIL === 'CONSULTA') return;   // v2.7: o perfil Consulta não vê o Diário
  if (_push.indexOf(u.ID) < 0) _push.push(u.ID);
}
