/* ============================================================================
 * NÚCLEO PARA O SUPABASE
 * ----------------------------------------------------------------------------
 *  Este trecho troca o "armário" (a planilha do Google) pelo banco de dados.
 *  Todo o resto do motor (cadastros, notas, tributação, diário, login) é o
 *  mesmo código do Code.gs, sem mudanças de regra.
 *
 *  Como funciona um pedido:
 *   1. A camada de fora (atender.js) lê do banco as tabelas e entrega aqui, em memória.
 *   2. O motor roda do mesmo jeito de sempre e, em vez de gravar, anota o que
 *      precisa gravar numa lista (_ops).
 *   3. A camada de fora grava a lista inteira de uma vez, numa transação só:
 *      ou grava tudo, ou não grava nada.
 * ========================================================================== */

/* ---------- utilitários ---------- */

const FORMATO_FUSO = new Intl.DateTimeFormat('en-CA', {
  timeZone: CFG.FUSO, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
});

function formatarData_(v, formato) {
  const p = {};
  FORMATO_FUSO.formatToParts(v).forEach(function (x) { p[x.type] = x.value; });
  return formato.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day)
    .replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second);
}

function agora_() {
  return formatarData_(new Date(), 'yyyy-MM-dd HH:mm:ss');
}

function uuid_() {
  return randomUUID();
}

// Erro de programa (não de preenchimento): a pessoa vê uma mensagem simples e o detalhe vai para os LOGS.
function interno_(mensagem) {
  const e = new Error(mensagem);
  e.name = 'ErroInterno';
  return e;
}

// No Supabase não existe a "trava da planilha": a trava de verdade fica na camada de fora (atender.js).
function comTrava_(funcao) {
  return funcao();
}

/* ---------- segurança (senha) ---------- */

function novoSal_() {
  return uuid_().replace(/-/g, '');
}

function sha256Hex_(texto) {
  return createHash('sha256').update(texto, 'utf8').digest('hex');
}

// Jeito antigo (Apps Script): a senha embaralhada várias vezes com SHA-256. Só serve para conferir senhas migradas.
function embaralhar_(senha, sal, voltas) {
  let h = sal + ':' + senha;
  for (let i = 0; i < voltas; i++) h = sha256Hex_(h + sal);
  return h;
}

// Jeito novo: PBKDF2-SHA256. O hash guarda o número de voltas:  3$voltas$hex
function hashSenha_(senha, sal, voltas) {
  const n = voltas || CFG.PBKDF2_VOLTAS;
  return '3$' + n + '$' + pbkdf2Sync(String(senha), String(sal), n, 32, 'sha256').toString('hex');
}

// Devolve true se o hash guardado ainda não está no jeito novo (ou usa menos voltas do que o atual).
function hashAntigo_(hashGuardado) {
  const m = /^3\$(\d+)\$/.exec(String(hashGuardado));
  return !m || Number(m[1]) < CFG.PBKDF2_VOLTAS;
}

function conferirSenha_(senha, sal, hashGuardado) {
  const guardado = String(hashGuardado);
  let calculado;
  const novo = /^3\$(\d+)\$/.exec(guardado);
  if (novo) calculado = hashSenha_(senha, sal, Number(novo[1]));
  else if (guardado.substring(0, 2) === '2$') calculado = '2$' + embaralhar_(senha, sal, CFG.HASH_VOLTAS);
  else calculado = embaralhar_(senha, sal, CFG.HASH_VOLTAS_ANTIGO);
  return iguais_(calculado, guardado);
}

function gerarSenhaTemporaria_() {
  const alfabeto = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const hex = (uuid_() + uuid_()).replace(/-/g, '');
  let senha = '';
  for (let i = 0; i < 12; i++) {
    senha += alfabeto.charAt(parseInt(hex.substr(i * 2, 2), 16) % alfabeto.length);
  }
  return senha;
}

/* ============================================================================
 * ACESSO AOS DADOS (tabelas em memória + lista de gravações)
 *  Regras que valem para todas as tabelas (as mesmas do Code.gs):
 *   - Todo registro recebe um ID único (ex.: FOR-00001).
 *   - Nada é apagado: o registro é INATIVADO.
 *   - Toda gravação confere tipo, campos obrigatórios, repetições e vínculos.
 *   - Toda alteração é anotada na tabela HISTORICO.
 * ========================================================================== */

let _t = {};                // tabelas deste pedido (listas de registros, em memória)
let _ops = [];              // o que gravar no banco, em ordem
let _tocadas = {};          // tabelas alteradas neste pedido
let _memoAuth = {};         // tokens já conferidos neste pedido
let _filaHistorico = [];
let _filaLogs = [];
let _tentLocal = {};        // tentativas de senha contadas neste pedido
let _pushTeste = '';          // pedido de aviso de teste (o envio é feito depois)
let _presenca = '';           // id de quem pediu a lista de online (a atividade é gravada depois, sem passar pela memória)
let _push = [];             // usuários que devem receber o aviso no computador (o envio é feito depois da gravação)
let _semCopia = false;      // importação: ler_ devolve a própria lista (sem copiar), para ser rápido com muitas linhas
let _importando = false;    // importação em andamento (a repetição de NF já foi conferida pela importação)
let _pre = { segredo: '', revogados: {}, tentativas: {}, historico: {}, uso: null };

function copiaRasa_(lista) {
  return lista.map(function (r) { return Object.assign({}, r); });
}

function tabelaCarregada_(tabela) {
  def_(tabela);
  if (!_t[tabela]) throw interno_('A tabela ' + tabela + ' não foi carregada para este pedido.');
  return _t[tabela];
}

function ler_(tabela) {
  return _semCopia ? tabelaCarregada_(tabela) : copiaRasa_(tabelaCarregada_(tabela));
}

function idsDe_(tabela) {
  const mapa = {};
  tabelaCarregada_(tabela).forEach(function (r) { if (r.ID !== '') mapa[String(r.ID)] = true; });
  return mapa;
}

// Consulta. "filtro" pode ser um objeto {CAMPO: valor} ou uma função(registro) que devolve true/false.
function listar_(tabela, filtro) {
  const todos = ler_(tabela);
  if (!filtro) return todos;
  if (typeof filtro === 'function') return todos.filter(filtro);
  return todos.filter(function (r) {
    return Object.keys(filtro).every(function (k) {
      return String(r[k]).toLowerCase() === String(filtro[k]).toLowerCase();
    });
  });
}

function obter_(tabela, id) {
  const achados = tabelaCarregada_(tabela).filter(function (r) { return r.ID === id; });
  return achados.length ? Object.assign({}, achados[0]) : null;
}

/* ---------- validação (igual ao Code.gs) ---------- */

function normalizar_(col, v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') v = v.trim();
  if (v === '') return '';
  const rotulo = col.n;
  switch (col.t) {
    case 'numero':
    case 'moeda': {
      const n = numero_(v);
      if (n === null) throw new Error(rotulo + ': informe um número.');
      return n;
    }
    case 'pct': {
      const n = numero_(v);
      if (n === null || n < 0 || n > 1) {
        throw new Error(rotulo + ': informe a alíquota como fração entre 0 e 1 (ex.: 0,0465 para 4,65%).');
      }
      return n;
    }
    case 'data': {
      const s = (v instanceof Date) ? formatarData_(v, 'yyyy-MM-dd') : String(v);
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
      const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
      if (!d || d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) {
        throw new Error(rotulo + ': data inválida (use aaaa-mm-dd).');
      }
      return s;
    }
    case 'mes': {
      const s = (v instanceof Date) ? formatarData_(v, 'yyyy-MM') : String(v);
      const m = /^(\d{4})-(\d{2})$/.exec(s);
      if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new Error(rotulo + ': mês inválido (use aaaa-mm).');
      return s;
    }
    case 'sn': {
      const s = String(v).toUpperCase().replace('Ã', 'A');
      if (s !== 'SIM' && s !== 'NAO') throw new Error(rotulo + ': use SIM ou NAO.');
      return s;
    }
    case 'lista': {
      const item = col.lista.filter(function (x) { return x.toUpperCase() === String(v).toUpperCase(); })[0];
      if (!item) throw new Error(rotulo + ': valor inválido ("' + v + '"). Permitidos: ' + col.lista.join(', ') + '.');
      return item;
    }
    default: {
      const s = String(v);
      if (col.valida === 'cnpj') {
        if (!cnpjValido_(s)) throw new Error(rotulo + ': CNPJ inválido ("' + s + '").');
        return cnpjFormatado_(s);
      }
      return s;
    }
  }
}

function prepararRegistro_(tabela, dados, base) {
  const def = def_(tabela);
  const reg = {};
  def.colunas.forEach(function (c) { reg[c.n] = base ? base[c.n] : ''; });
  Object.keys(dados || {}).forEach(function (k) {
    if (k.charAt(0) === '_') return;
    const col = def.mapa[k];
    if (!col) throw new Error('Campo desconhecido em ' + tabela + ': ' + k + '.');
    if (CAMPOS_SISTEMA.indexOf(k) >= 0) throw new Error('O campo ' + k + ' é controlado pelo sistema.');
    reg[k] = normalizar_(col, dados[k]);
  });
  if (!base && def.mapa.STATUS && !reg.STATUS) reg.STATUS = 'ATIVO';
  def.colunas.forEach(function (c) {
    if (c.req && c.n !== 'ID' && (reg[c.n] === '' || reg[c.n] === null || reg[c.n] === undefined)) {
      throw new Error('Preencha o campo ' + c.n + ' (' + tabela + ').');
    }
  });
  return reg;
}

function verificarUnicos_(tabela, regs, ignorarId) {
  const def = def_(tabela);
  if (!def.unicos || !def.unicos.length) return;
  const existentes = ler_(tabela);
  def.unicos.forEach(function (campos) {
    const chave = function (r) {
      return campos.map(function (c) { return String(r[c]).toLowerCase(); }).join('|');
    };
    const vistos = {};
    existentes.forEach(function (r) { if (r.ID !== ignorarId) vistos[chave(r)] = true; });
    regs.forEach(function (r) {
      const k = chave(r);
      if (vistos[k]) throw new Error('Já existe um registro com o mesmo ' + campos.join(' + ') + ' em ' + tabela + ' (' + r[campos[0]] + ').');
      vistos[k] = true;
    });
  });
}

function verificarRefs_(tabela, regs) {
  const def = def_(tabela);
  const cache = {};
  def.colunas.forEach(function (c) {
    if (!c.ref) return;
    regs.forEach(function (r) {
      const v = r[c.n];
      if (!v) return;
      if (!cache[c.ref]) cache[c.ref] = idsDe_(c.ref);
      if (!cache[c.ref][v]) throw new Error(c.n + ': o registro "' + v + '" não existe em ' + c.ref + '.');
    });
  });
}

/* ---------- escrita (em memória + lista de gravações) ---------- */

function proximosIds_(tabela, quantidade) {
  const def = def_(tabela);
  let maior = 0;
  const re = new RegExp('^' + def.prefixo + '-(\\d+)$');
  tabelaCarregada_(tabela).forEach(function (r) { const m = re.exec(String(r.ID)); if (m) maior = Math.max(maior, Number(m[1])); });
  const ids = [];
  for (let i = 1; i <= quantidade; i++) ids.push(def.prefixo + '-' + String(maior + i).padStart(5, '0'));
  return ids;
}

// Acrescenta registros no fim da tabela (em memória) e anota a gravação. HISTORICO e LOGS não ficam em memória:
// o banco numera sozinho (ID não vai na gravação).
function anexar_(tabela, regs, sempre) {
  if (!regs.length) return;
  const def = def_(tabela);
  const copias = regs.map(function (r) { return Object.assign({}, r); });
  if (def.imutavel) {
    copias.forEach(function (r) { delete r.ID; });
  } else {
    const lista = tabelaCarregada_(tabela);
    copias.forEach(function (r) { lista.push(Object.assign({}, r)); });
    _tocadas[tabela] = true;
  }
  _ops.push({ t: 'ins', tabela: tabela, regs: copias, sempre: !!sempre });
}

// Muda só algumas colunas de um registro (sem histórico). Usado pelo login (último acesso, troca do hash antigo).
function atualizarColunas_(tabela, id, colunas) {
  const lista = tabelaCarregada_(tabela);
  for (let i = 0; i < lista.length; i++) {
    if (lista[i].ID === id) { lista[i] = Object.assign({}, lista[i], colunas); break; }
  }
  _tocadas[tabela] = true;
  if (tabela === 'USUARIOS') _memoAuth = {};
  _ops.push({ t: 'upd', tabela: tabela, id: id, colunas: Object.assign({}, colunas) });
}

// Apaga de vez um ou mais registros (memória e banco). Só o Mapa usa: o que foi apagado fica registrado no histórico e nos logs.
function excluirRegistros_(tabela, ids) {
  const alvo = {};
  (ids || []).forEach(function (id) { alvo[id] = true; });
  const lista = tabelaCarregada_(tabela);
  const restantes = lista.filter(function (r) { return !alvo[r.ID]; });
  if (restantes.length === lista.length) return 0;
  const apagados = lista.length - restantes.length;
  lista.length = 0;
  restantes.forEach(function (r) { lista.push(r); });
  _tocadas[tabela] = true;
  _ops.push({ t: 'excluir', tabela: tabela, ids: Object.keys(alvo) });
  return apagados;
}

function mascarar_(reg) {
  const copia = {};
  Object.keys(reg).forEach(function (k) {
    if (k.charAt(0) === '_') return;
    copia[k] = (k === 'SENHA_HASH' || k === 'SAL') && reg[k] ? '***' : reg[k];
  });
  return copia;
}

function textoLongo_(obj) {
  const s = obj === null || obj === undefined ? '' : JSON.stringify(obj);
  return s.length > 40000 ? s.substring(0, 40000) + '…' : s;
}

// Anota no HISTORICO. Entra na fila e é gravado junto com o resto do pedido.
function historico_(tabela, registroId, acao, antes, depois, usuario) {
  _filaHistorico.push({
    DATA_HORA: agora_(), TABELA: tabela, REGISTRO_ID: registroId, ACAO: acao,
    ANTES: textoLongo_(antes), DEPOIS: textoLongo_(depois), USUARIO: usuario || 'sistema'
  });
}

// Anota nos LOGS. Nunca dá erro. Os logs são gravados mesmo quando o pedido falha.
function log_(nivel, evento, detalhe, usuario) {
  _filaLogs.push({
    DATA_HORA: agora_(), NIVEL: nivel, USUARIO: usuario || 'sistema', EVENTO: evento,
    DETALHE: String(detalhe || '').substring(0, 5000)
  });
}

// Passa as filas para a lista de gravações. Chamado uma vez, no fim do pedido.
function descarregarFilas_() {
  if (_filaHistorico.length) anexar_('HISTORICO', _filaHistorico.splice(0, _filaHistorico.length), false);
  if (_filaLogs.length) anexar_('LOGS', _filaLogs.splice(0, _filaLogs.length), true);
}

// Histórico de um registro: o que já está no banco (carregado antes) mais o que acabou de acontecer neste pedido.
function historicoDoRegistro_(tabela, registroId) {
  const guardado = (_pre.historico[tabela + '|' + registroId] || []).slice();
  _filaHistorico.forEach(function (h) {
    if (h.TABELA === tabela && h.REGISTRO_ID === registroId) guardado.push({ DATA_HORA: h.DATA_HORA, ACAO: h.ACAO, USUARIO: h.USUARIO });
  });
  return guardado.sort(function (a, b) { return String(b.DATA_HORA).localeCompare(String(a.DATA_HORA)); });
}

// Grava vários registros de uma vez (tudo ou nada na validação).
function inserirLote_(tabela, lista, usuario, semHistoricoPorLinha) {
  const def = def_(tabela);
  if (def.imutavel) throw new Error('A tabela ' + tabela + ' não aceita gravação direta.');
  if (!lista.length) return [];
  const quem = usuario || 'sistema';
  const regs = lista.map(function (d) { return prepararRegistro_(tabela, d, null); });
  verificarUnicos_(tabela, regs, null);
  verificarRefs_(tabela, regs);
  const ids = proximosIds_(tabela, regs.length);
  const agora = agora_();
  regs.forEach(function (r, i) {
    r.ID = ids[i];
    r.CRIADO_EM = agora;
    r.CRIADO_POR = quem;
    r.ATUALIZADO_EM = agora;
    r.ATUALIZADO_POR = quem;
  });
  anexar_(tabela, regs);
  if (semHistoricoPorLinha === 'NENHUM') {
    // sem histórico (controles internos, como os alertas já vistos)
  } else if (semHistoricoPorLinha) {
    historico_(tabela, '(lote)', 'INSERIR_LOTE', null, { quantidade: regs.length, de: ids[0], ate: ids[ids.length - 1] }, quem);
  } else {
    regs.forEach(function (r) { historico_(tabela, r.ID, 'INSERIR', null, mascarar_(r), quem); });
  }
  return regs;
}

function inserir_(tabela, dados, usuario) {
  return inserirLote_(tabela, [dados], usuario, false)[0];
}

function diferencas_(antes, depois) {
  const a = {}, d = {};
  Object.keys(depois).forEach(function (k) {
    if (k.charAt(0) === '_') return;
    if (String(antes[k]) !== String(depois[k])) { a[k] = antes[k]; d[k] = depois[k]; }
  });
  return { antes: mascarar_(a), depois: mascarar_(d) };
}

function alterar_(tabela, id, mudancas, usuario, acao) {
  const def = def_(tabela);
  if (def.imutavel) throw new Error('A tabela ' + tabela + ' não aceita alteração.');
  const quem = usuario || 'sistema';
  const lista = tabelaCarregada_(tabela);
  let posicao = -1;
  for (let i = 0; i < lista.length; i++) { if (lista[i].ID === id) { posicao = i; break; } }
  if (posicao < 0) throw new Error('Registro não encontrado: ' + id + ' em ' + tabela + '.');
  const atual = Object.assign({}, lista[posicao]);
  const novo = prepararRegistro_(tabela, mudancas, atual);
  novo.ATUALIZADO_EM = agora_();
  novo.ATUALIZADO_POR = quem;
  verificarUnicos_(tabela, [novo], id);
  verificarRefs_(tabela, [novo]);
  const colunas = {};
  def.colunas.forEach(function (c) {
    if (c.n !== 'ID' && String(atual[c.n]) !== String(novo[c.n])) colunas[c.n] = novo[c.n];
  });
  lista[posicao] = Object.assign({}, novo);
  _tocadas[tabela] = true;
  if (tabela === 'USUARIOS') _memoAuth = {};
  _ops.push({ t: 'upd', tabela: tabela, id: id, colunas: colunas });
  if (acao !== 'SEM_HISTORICO') {
    const dif = diferencas_(atual, novo);
    historico_(tabela, id, acao || 'ALTERAR', dif.antes, dif.depois, quem);
  }
  return novo;
}

function atualizar_(tabela, id, mudancas, usuario) {
  return alterar_(tabela, id, mudancas, usuario, 'ALTERAR');
}

function inativar_(tabela, id, usuario) {
  return alterar_(tabela, id, { STATUS: 'INATIVO' }, usuario, 'INATIVAR');
}

function reativar_(tabela, id, usuario) {
  return alterar_(tabela, id, { STATUS: 'ATIVO' }, usuario, 'REATIVAR');
}

/* ============================================================================
 * SESSÃO E LOGIN (mesmas regras do Code.gs; o estado fica no banco)
 * ========================================================================== */

function segredo_() {
  if (!_pre.segredo) throw negocio_('O sistema ainda não foi instalado.', 'INTERNO');
  return _pre.segredo;
}

function assinar_(corpo) {
  return createHmac('sha256', segredo_()).update(corpo, 'utf8').digest('base64url');
}

function base64url_(texto) {
  return Buffer.from(texto, 'utf8').toString('base64url');
}

function agoraSegundos_() {
  return Math.floor(new Date().getTime() / 1000);
}

// Muda quando a senha muda (assim o token antigo deixa de valer).
function marcaSenha_(hash) {
  return sha256Hex_(String(hash)).substring(0, 10);
}

function criarToken_(usuario) {
  const carga = {
    u: usuario.ID,
    e: agoraSegundos_() + Math.round(CFG.SESSAO_HORAS * 3600),
    j: novoSal_().substring(0, 12),
    h: marcaSenha_(usuario.SENHA_HASH)
  };
  const corpo = base64url_(JSON.stringify(carga));
  return { token: corpo + '.' + assinar_(corpo), expiraEm: carga.e };
}

function revogarToken_(carga) {
  _pre.revogados[carga.j] = true;
  _ops.push({ t: 'rev', jti: carga.j, ate: carga.e });
}

// Lê o código de sessão (jti) de um token, sem conferir a assinatura. Serve só para a camada de fora
// saber o que buscar no banco; quem confere de verdade é autenticar_.
function leitorDoToken_(token) {
  try {
    const p = String(token).split('.');
    const c = JSON.parse(Buffer.from(p[0], 'base64url').toString('utf8'));
    return { j: c.j ? String(c.j) : '', u: c.u ? String(c.u) : '' };
  } catch (e) {
    return { j: '', u: '' };
  }
}

// Confere o token e devolve { usuario, carga }. Se algo estiver errado, dá erro NAO_AUTENTICADO.
function autenticar_(token) {
  const invalido = function () { return negocio_('Sessão inválida ou expirada. Entre novamente.', 'NAO_AUTENTICADO'); };
  if (typeof token !== 'string' || token.length < 20 || token.length > 1000) throw invalido();
  if (_memoAuth[token]) return _memoAuth[token];
  const partes = token.split('.');
  if (partes.length !== 2) throw invalido();
  if (!iguais_(assinar_(partes[0]), partes[1])) throw invalido();
  let carga;
  try {
    carga = JSON.parse(Buffer.from(partes[0], 'base64url').toString('utf8'));
  } catch (e) {
    throw invalido();
  }
  if (!carga || typeof carga.e !== 'number' || carga.e < agoraSegundos_()) throw invalido();
  if (_pre.revogados[carga.j]) throw invalido();
  const usuario = obter_('USUARIOS', String(carga.u));
  if (!usuario || usuario.STATUS !== 'ATIVO') throw invalido();
  if (marcaSenha_(usuario.SENHA_HASH) !== carga.h) throw invalido();
  _memoAuth[token] = { usuario: usuario, carga: carga };
  return _memoAuth[token];
}

// ---------- bloqueio por tentativas ----------

function chaveTentativas_(email) {
  return sha256Hex_(String(email)).substring(0, 32);
}

function tentativas_(email) {
  const k = chaveTentativas_(email);
  if (_tentLocal[k] !== undefined) return _tentLocal[k];
  return Number(_pre.tentativas[k] || 0);
}

function registrarFalha_(email) {
  const n = tentativas_(email) + 1;
  const k = chaveTentativas_(email);
  _tentLocal[k] = n;
  _ops.push({ t: 'tent_mais', chave: k, minutos: CFG.BLOQUEIO_MINUTOS, sempre: true });
  return n;
}

function limparTentativas_(email) {
  const k = chaveTentativas_(email);
  _tentLocal[k] = 0;
  _ops.push({ t: 'tent_zerar', chave: k });
}

function exigirSemBloqueio_(email) {
  if (tentativas_(email) >= CFG.MAX_TENTATIVAS) {
    throw negocio_('Muitas tentativas. Aguarde ' + CFG.BLOQUEIO_MINUTOS + ' minutos e tente de novo.', 'BLOQUEADO');
  }
}

function registrarAcesso_(usuario) {
  const agora = agora_();
  atualizarColunas_('USUARIOS', usuario.ID, { ULTIMO_ACESSO: agora });
}

// Troca a senha guardada no jeito antigo pelo jeito novo, sem a pessoa perceber.
function modernizarSenha_(usuario, senha) {
  const novo = hashSenha_(senha, usuario.SAL);
  atualizarColunas_('USUARIOS', usuario.ID, { SENHA_HASH: novo });
  usuario.SENHA_HASH = novo;
}

/* ============================================================================
 * PORTA DE ENTRADA (a parte que não depende do banco)
 * ========================================================================== */

function acaoUsoResumo_() {
  const u = _pre.uso || { dias: [], acoes: [] };
  const dias = u.dias.map(function (d) {
    const acoes = u.acoes.filter(function (a) { return a.dia === d.dia; })
      .map(function (a) { return { acao: a.acao, pedidos: Number(a.pedidos), segundos: Math.round(Number(a.ms_total)) / 1000 }; })
      .sort(function (a, b) { return b.segundos - a.segundos; }).slice(0, 6);
    return {
      data: d.dia, pedidos: Number(d.pedidos), segundos: Math.round(Number(d.ms_total)) / 1000,
      maiorSegundos: Math.round(Number(d.ms_max)) / 1000, erros: Number(d.erros), acoes: acoes
    };
  });
  return { dias: dias, referenciaMin: 0 };
}

function processarUm_(pedido) {
  let acao = '';
  try {
    if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) throw negocio_('Pedido inválido.');
    acao = String(pedido.acao || '');
    if (!Object.prototype.hasOwnProperty.call(ACOES, acao)) throw negocio_('Ação desconhecida.');
    const def = ACOES[acao];
    const dados = pedido.dados && typeof pedido.dados === 'object' ? pedido.dados : {};
    let ctx = {};
    if (!def.publico) {
      ctx = autenticar_(pedido.token);
      if (ctx.usuario.TROCAR_SENHA === 'SIM' && !def.senhaPendente) {
        throw negocio_('Troque a senha temporária antes de continuar.', 'TROCAR_SENHA');
      }
      if (def.minimo && NIVEL_PERFIL[ctx.usuario.PERFIL] < NIVEL_PERFIL[def.minimo]) {
        log_('AVISO', 'SEM_PERMISSAO', acao, ctx.usuario.EMAIL);
        throw negocio_('Você não tem permissão para esta ação.', 'SEM_PERMISSAO');
      }
    }
    return { ok: true, dados: def.fn(ctx, dados) };
  } catch (e) {
    return respostaErro_(e, acao);
  }
}

/*  Recebe o pedido já em formato de objeto e devolve a resposta (mesmo contrato do Apps Script):
 *   - acao "lote": dados.pedidos é uma lista de consultas; a resposta traz uma lista, na mesma ordem.
 *   - "depois": lista de consultas que rodam logo após uma gravação que deu certo.
 */
function processar_(pedido) {
  if (pedido && typeof pedido === 'object' && pedido.acao === 'lote') {
    const lista = pedido.dados && Array.isArray(pedido.dados.pedidos) ? pedido.dados.pedidos : null;
    if (!lista || !lista.length) return { ok: false, erro: 'Pedido inválido.', codigo: 'VALIDACAO' };
    return { ok: true, dados: consultas_(lista, pedido.token) };
  }
  const resposta = processarUm_(pedido);
  if (resposta.ok && pedido && Array.isArray(pedido.depois) && pedido.depois.length) {
    const token = resposta.dados && resposta.dados.token ? resposta.dados.token : pedido.token;
    resposta.depois = consultas_(pedido.depois, token);
  }
  return resposta;
}

// Diz, sem tocar no banco, o que o pedido precisa: se grava, quais consultas pedem histórico etc.
function classificar_(pedido) {
  const info = { valido: false, grava: false, semBanco: false, acoes: [], notasObter: [], uso: false, token: '', email: '' };
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) return info;
  const acao = String(pedido.acao || '');
  info.token = typeof pedido.token === 'string' ? pedido.token : '';
  const itens = [];
  if (acao === 'lote') {
    const lista = pedido.dados && Array.isArray(pedido.dados.pedidos) ? pedido.dados.pedidos : [];
    lista.slice(0, CFG.MAX_LOTE).forEach(function (p) { itens.push(p); });
    info.valido = lista.length > 0;
  } else {
    if (!Object.prototype.hasOwnProperty.call(ACOES, acao)) return info;
    info.valido = true;
    info.acoes.push(acao);
    info.grava = ACOES[acao].grava === true || !(ACOES[acao].publico || SO_CONSULTA.test(acao));   // ação pública que grava (ex.: rotina diária) avisa com grava: true
    info.semBanco = acao === 'ping';
    if (acao === 'entrar' && pedido.dados && typeof pedido.dados === 'object') {
      info.email = String(pedido.dados.email || '').trim().toLowerCase();
    }
    (Array.isArray(pedido.depois) ? pedido.depois : []).slice(0, CFG.MAX_LOTE).forEach(function (p) { itens.push(p); });
  }
  itens.forEach(function (p) {
    const a = String((p && p.acao) || '');
    info.acoes.push(a);
    if (a === 'notas.obter' && p.dados && p.dados.ID) info.notasObter.push(String(p.dados.ID));
    if (a === 'uso.resumo') info.uso = true;
    if (/^push\./.test(a)) info.push = true;
    if (/^(mapa|alertas)\./.test(a)) info.alerta = true;
  });
  if (acao === 'uso.resumo') info.uso = true;
  if (acao === 'online.listar') info.online = true;
  if (acao === 'painel.resumo') { info.uso = true; info.contagens = true; info.backupInfo = true; info.painel = true; }
  if (acao === 'migracao.conferir') info.contagens = true;
  if (acao === 'backup.exportar' || acao === 'backup.automatico') info.backup = true;
  if (acao === 'backup.automatico') { info.backupHash = true; info.email = 'backup-automatico'; }
  if (acao === 'backup.resumo') info.backupInfo = true;
  if (/^(mapa|alertas)\./.test(acao)) info.alerta = true;
  if (acao === 'mapa.rotina') { info.rotinaHash = true; info.email = 'rotina-automatica'; }
  if (acao === 'notas.obter' && pedido.dados && pedido.dados.ID) info.notasObter.push(String(pedido.dados.ID));
  if (/^push\./.test(acao)) {
    info.push = true;
    if (pedido.dados && typeof pedido.dados === 'object' && typeof pedido.dados.endpoint === 'string') info.pushEndpoint = pedido.dados.endpoint.substring(0, 800);
  }
  return info;
}

// Roda o motor (sem esperar nada: tudo que ele precisa já veio de fora). Devolve a resposta e a lista de gravações.
function rodar_(pedido, contexto) {
  _t = contexto.tabelas || {};
  _pre = Object.assign({ segredo: '', revogados: {}, tentativas: {}, historico: {}, uso: null }, contexto.pre || {});
  _ops = []; _tocadas = {}; _memoAuth = {}; _filaHistorico = []; _filaLogs = []; _tentLocal = {}; _push = []; _pushTeste = ''; _presenca = '';
  _semCopia = false; _importando = false;
  let resposta;
  try {
    resposta = processar_(pedido);
  } catch (e) {
    resposta = respostaErro_(e, pedido && pedido.acao);
  }
  descarregarFilas_();
  const saida = { resposta: resposta, ops: _ops, tocadas: Object.keys(_tocadas), tabelas: _t, push: _push, pushTeste: _pushTeste, presenca: _presenca };
  _t = {}; _ops = []; _tocadas = {}; _memoAuth = {}; _filaHistorico = []; _filaLogs = []; _tentLocal = {}; _push = []; _pushTeste = ''; _presenca = '';
  _semCopia = false; _importando = false;
  _pre = { segredo: '', revogados: {}, tentativas: {}, historico: {}, uso: null };
  return saida;
}
