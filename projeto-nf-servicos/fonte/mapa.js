/* ============================================================================
 * MAPA DE PROCESSOS (versão 1.9)
 * ----------------------------------------------------------------------------
 *  Controla os processos que estão com o setor: prazo, responsável, situação e alertas.
 *
 *  Regras principais:
 *   - Cada processo está em uma FASE (cadastro editável). A fase tem um GRUPO: Em curso (gera alerta de prazo),
 *     Suspenso (não gera alerta) ou Encerrado (concluído/arquivado).
 *   - Processo em curso precisa ter prazo (uma data) ou a marca "Sem prazo".
 *   - Responsável principal e acompanhantes são usuários do sistema.
 *   - Alertas: cada usuário escolhe quantos dias antes do prazo quer ser avisado (padrão 7, 3 e 1).
 *     Também avisa no dia do prazo e, depois dele, todo dia enquanto o processo estiver vencido.
 *   - O alerta aparece em um popup quando a pessoa entra no sistema (uma vez por faixa de dias)
 *     e também como aviso no computador (push), enviado pela rotina diária ou na hora em que
 *     alguém é indicado como responsável/acompanhante.
 *   - Quem pode: Operador, Gestor e Administrador cadastram, mudam prazo e fase.
 *     Consulta só vê. Inativar, reativar e excluir: Gestor e Administrador.
 *   - O aviso no computador nunca leva dados do processo (o texto é fixo, escrito pela tela).
 * ========================================================================== */

const MAPA_DIAS_PADRAO = [7, 3, 1];
const MAPA_MAX_ACOMPANHANTES = 20;
const MAPA_MAX_DIAS_ALERTA = 8;
const MAPA_ROTULOS = {
  NUMERO_SEI: 'Nº do processo SEI', ASSUNTO: 'Assunto', ETIQUETA_ID: 'Etiqueta',
  TIPO_ID: 'Tipo de processo', UNIDADE_ID: 'Unidade', FASE_ID: 'Fase', PRIORIDADE: 'Prioridade',
  DATA_RECEBIMENTO: 'Data de abertura', PRAZO: 'Prazo', SEM_PRAZO: 'Sem prazo', RESPONSAVEL_ID: 'Responsável',
  PALAVRA_CHAVE: 'Palavra-chave', OBSERVACAO: 'Observação'
};
const MAPA_CAMPOS = ['NUMERO_SEI', 'ASSUNTO', 'ETIQUETA_ID', 'TIPO_ID', 'UNIDADE_ID', 'FASE_ID', 'PRIORIDADE', 'DATA_RECEBIMENTO',
  'PRAZO', 'SEM_PRAZO', 'RESPONSAVEL_ID', 'PALAVRA_CHAVE', 'OBSERVACAO'];
const MAPA_CAMPOS_VISTO = { faixa: 'FAIXA_VISTA', prazo: 'PRAZO_VISTO', em: 'VISTO_EM' };
const MAPA_CAMPOS_PUSH = { faixa: 'FAIXA_PUSH', prazo: 'PRAZO_PUSH', em: 'PUSH_EM' };

ACOES['mapa.listar'] = { minimo: 'OPERADOR', fn: acaoMapaListar_ };
ACOES['mapa.meus'] = { minimo: 'OPERADOR', fn: acaoMapaMeus_ };
ACOES['mapa.visto'] = { minimo: 'OPERADOR', fn: acaoMapaVisto_ };
ACOES['mapa.criar'] = { minimo: 'OPERADOR', fn: acaoMapaCriar_ };
ACOES['mapa.atualizar'] = { minimo: 'OPERADOR', fn: acaoMapaAtualizar_ };
ACOES['mapa.criar_item'] = { minimo: 'OPERADOR', fn: acaoMapaCriarItem_ };
ACOES['mapa.situacao'] = { minimo: 'OPERADOR', fn: acaoMapaSituacao_ };
ACOES['mapa.excluir'] = { minimo: 'GESTOR', fn: acaoMapaExcluir_ };
ACOES['mapa.inativar'] = { minimo: 'GESTOR', fn: acaoMapaInativar_ };
ACOES['mapa.reativar'] = { minimo: 'GESTOR', fn: acaoMapaReativar_ };
ACOES['alertas.obter'] = { minimo: 'OPERADOR', fn: acaoAlertasObter_ };
ACOES['alertas.salvar'] = { minimo: 'OPERADOR', fn: acaoAlertasSalvar_ };
ACOES['alertas.padrao'] = { minimo: 'ADMIN', fn: acaoAlertasPadrao_ };
// Rotina diária (agendada no banco): pública, mas só responde com a chave certa. Grava (marca os alertas enviados).
ACOES['mapa.rotina'] = { publico: true, grava: true, fn: acaoMapaRotina_ };

/* ---------- datas e dias de alerta ---------- */

function mapaHoje_() { return agora_().substring(0, 10); }

// Quantos dias faltam de "de" até "ate" (datas aaaa-mm-dd). Negativo = já passou.
function mapaDias_(de, ate) {
  const a = String(de).split('-'), b = String(ate).split('-');
  return Math.round((Date.UTC(Number(b[0]), Number(b[1]) - 1, Number(b[2])) - Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]))) / 86400000);
}

// Lê "7, 3, 1" (vírgula, ponto e vírgula ou espaço). Devolve os números, do maior para o menor, sem repetição.
// O zero é sempre incluído sozinho (avisa no dia do prazo), então não entra na lista.
function mapaLerDias_(texto, estrito) {
  const partes = String(texto === null || texto === undefined ? '' : texto).split(/[\s,;]+/).filter(function (x) { return x !== ''; });
  const lista = [];
  partes.forEach(function (p) {
    if (!/^\d{1,3}$/.test(p)) { if (estrito) throw negocio_('Dias de alerta: use só números inteiros separados por vírgula. Exemplo: 7, 3, 1.'); return; }
    const n = Number(p);
    if (n > 365) { if (estrito) throw negocio_('Dias de alerta: o máximo é 365 dias.'); return; }
    if (n > 0 && lista.indexOf(n) < 0) lista.push(n);
  });
  if (estrito && lista.length > MAPA_MAX_DIAS_ALERTA) throw negocio_('Dias de alerta: use no máximo ' + MAPA_MAX_DIAS_ALERTA + ' datas.');
  return lista.sort(function (a, b) { return b - a; });
}

function mapaPadrao_() {
  const t = String(_pre.alertaPadrao || '').trim();
  return t === '' ? MAPA_DIAS_PADRAO.slice() : mapaLerDias_(t, false);
}

function mapaDiasDoUsuario_(usuario) {
  const t = String((usuario && usuario.ALERTA_DIAS) || '').trim();
  return t === '' ? mapaPadrao_() : mapaLerDias_(t, false);
}

// Faixa do alerta: -1 = vencido; 0 = vence hoje; N = o menor dia de alerta que ainda não passou. Fora da janela: null.
function mapaFaixa_(dias, limites) {
  if (dias < 0) return -1;
  const ordem = limites.concat([0]).sort(function (a, b) { return a - b; });
  for (let i = 0; i < ordem.length; i++) if (dias <= ordem[i]) return ordem[i];
  return null;
}

// Fase do processo (lê direto da tabela carregada: são poucas linhas) e o grupo dela.
function mapaFase_(id) {
  const lista = tabelaCarregada_('FASES_PROCESSO');
  for (let i = 0; i < lista.length; i++) if (lista[i].ID === id) return lista[i];
  return null;
}
function mapaGrupo_(r) { const f = mapaFase_(r.FASE_ID); return f ? f.GRUPO : 'EM_CURSO'; }
function mapaAberto_(r) { return r.STATUS === 'ATIVO' && mapaGrupo_(r) === 'EM_CURSO'; }
function mapaTemPrazo_(r) { return !!r.PRAZO && r.SEM_PRAZO !== 'SIM'; }

function mapaSemaforo_(r, hoje, limiteAmarelo) {
  if (r.STATUS !== 'ATIVO') return 'INATIVO';
  const grupo = mapaGrupo_(r);
  if (grupo === 'ENCERRADO') return 'FECHADO';
  if (grupo === 'SUSPENSO') return 'SUSPENSO';
  if (!mapaTemPrazo_(r)) return 'SEM_PRAZO';
  const dias = mapaDias_(hoje, r.PRAZO);
  if (dias < 0) return 'VERMELHO';
  return dias <= limiteAmarelo ? 'AMARELO' : 'VERDE';
}

/* ---------- consultas internas ---------- */

function mapaUsuariosPorId_() {
  const m = {};
  ler_('USUARIOS').forEach(function (u) { m[u.ID] = u; });
  return m;
}

// processo -> ids dos acompanhantes (vínculos ativos)
function mapaAcompanhantes_() {
  const m = {}, vistos = {};
  ler_('MAPA_ACOMPANHANTES').forEach(function (r) {
    if (r.STATUS !== 'ATIVO' || !r.USUARIO_ID) return;
    const k = r.PROCESSO_ID + '|' + r.USUARIO_ID;
    if (vistos[k]) return;
    vistos[k] = true;
    (m[r.PROCESSO_ID] = m[r.PROCESSO_ID] || []).push(r.USUARIO_ID);
  });
  return m;
}

// "processo|usuário" -> linha de controle dos alertas
function mapaEstado_() {
  const m = {};
  ler_('MAPA_AVISOS').forEach(function (r) {
    const k = r.PROCESSO_ID + '|' + r.USUARIO_ID;
    if (!m[k]) m[k] = r;
  });
  return m;
}

// Quem recebe os alertas do processo: o responsável e os acompanhantes (só usuários ativos).
function mapaDestinatarios_(proc, acomp, usuarios) {
  const lista = [];
  const poe = function (uid, papel) {
    const u = usuarios[uid];
    if (!uid || !u || u.STATUS !== 'ATIVO' || u.PERFIL === 'CONSULTA') return;   // v2.7: o perfil Consulta não vê o Mapa
    if (lista.some(function (x) { return x.uid === uid; })) return;
    lista.push({ uid: uid, papel: papel });
  };
  poe(proc.RESPONSAVEL_ID, 'RESPONSAVEL');
  (acomp[proc.ID] || []).forEach(function (uid) { poe(uid, 'ACOMPANHANTE'); });
  return lista;
}

// O alerta desta faixa ainda não foi dado para esta pessoa? (campos = onde o controle anota: "visto" ou "push")
function mapaPendente_(est, faixa, prazo, hoje, campos) {
  if (faixa === null) return false;
  if (!est || vazio_(est[campos.faixa])) return true;
  if (String(est[campos.prazo]) !== String(prazo)) return true;
  if (faixa < Number(est[campos.faixa])) return true;
  if (faixa === -1 && String(est[campos.em]).substring(0, 10) !== hoje) return true;
  return false;
}

function mapaRotulo_(texto) {
  let t = String(texto);
  Object.keys(MAPA_ROTULOS).forEach(function (n) { t = t.replace(new RegExp('\\b' + n + '\\b', 'g'), MAPA_ROTULOS[n]); });
  return t;
}

function mapaExecutar_(trabalho) {
  try {
    return trabalho();
  } catch (e) {
    if (e && e.name === 'Error' && !e.codigo) {
      if (/^Já existe um registro com o mesmo/.test(e.message)) throw negocio_('Este processo SEI já está no Mapa.');
      throw negocio_(mapaRotulo_(e.message));
    }
    throw e;
  }
}

function mapaPublico_(r, acomp, hoje, limiteAmarelo) {
  const saida = { ID: r.ID, STATUS: r.STATUS, ATUALIZADO_EM: r.ATUALIZADO_EM, ATUALIZADO_POR: r.ATUALIZADO_POR, CRIADO_EM: r.CRIADO_EM, CRIADO_POR: r.CRIADO_POR };
  MAPA_CAMPOS.forEach(function (n) { saida[n] = r[n]; });
  saida.DATA_CONCLUSAO = r.DATA_CONCLUSAO;
  saida.GRUPO = mapaGrupo_(r);
  saida.ACOMPANHANTES = (acomp[r.ID] || []).slice();
  saida.DIAS = mapaTemPrazo_(r) ? mapaDias_(hoje, r.PRAZO) : null;
  saida.SEMAFORO = mapaSemaforo_(r, hoje, limiteAmarelo);
  return saida;
}

function mapaLimiteAmarelo_(limites) { return limites.length ? limites[0] : 3; }

// Fases para a tela: na ordem do cadastro (posição e, depois, nome).
function mapaFases_() {
  return ler_('FASES_PROCESSO').map(function (r) { return { id: r.ID, rotulo: r.NOME, grupo: r.GRUPO, ativo: r.STATUS === 'ATIVO', ordem: Number(r.ORDEM) || 0 }; })
    .sort(function (x, y) { return x.ordem - y.ordem || x.rotulo.localeCompare(y.rotulo, 'pt-BR'); });
}

// Lista simples (id, nome) de um cadastro, em ordem alfabética.
function mapaOpcoes_(tabela) {
  return ler_(tabela).map(function (r) { return { id: r.ID, rotulo: r.NOME, ativo: r.STATUS === 'ATIVO', descricao: r.DESCRICAO || '' }; })
    .sort(function (x, y) { return x.rotulo.localeCompare(y.rotulo, 'pt-BR'); });
}


/* ---------- criar item na hora (v2.0) ----------
   Quem cadastra processo cria tipo, unidade, fase ou etiqueta sem sair do formulário.
   Gestor e Administrador continuam renomeando e inativando em Manutenção. */
const MAPA_ITENS = {
  tipo: { cadastro: 'tipos_processo', tabela: 'TIPOS_PROCESSO', nome: 'tipo de processo', um: 'um' },
  unidade: { cadastro: 'unidades_sei', tabela: 'UNIDADES_SEI', nome: 'unidade', um: 'uma' },
  fase: { cadastro: 'fases_processo', tabela: 'FASES_PROCESSO', nome: 'fase', um: 'uma' },
  etiqueta: { cadastro: 'etiquetas', tabela: 'ETIQUETAS_SEI', nome: 'etiqueta', um: 'uma' }
};

function mapaChaveNome_(t) {
  return String(t === null || t === undefined ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function acaoMapaCriarItem_(ctx, d) {
  const cfg = MAPA_ITENS[String(d.item || '')];
  if (!cfg) throw negocio_('Escolha o que criar: tipo, unidade, fase ou etiqueta.');
  const nome = String(d.NOME === undefined || d.NOME === null ? '' : d.NOME).replace(/\s+/g, ' ').trim();
  if (!nome) throw negocio_('Escreva o nome do novo item.');
  if (nome.length > 120) throw negocio_('Nome: use no máximo 120 letras.');
  const lista = ler_(cfg.tabela);
  const igual = lista.filter(function (r) { return mapaChaveNome_(r.NOME) === mapaChaveNome_(nome); })[0];
  let registro = igual, criado = false;
  if (igual) {
    if (igual.STATUS !== 'ATIVO') throw negocio_('Já existe ' + cfg.um + ' ' + cfg.nome + ' com este nome, mas ele está inativo. Peça a um gestor para reativá-lo.');
  } else {
    const dados = { NOME: nome };
    if (d.item === 'fase') {
      const grupo = String(d.GRUPO || 'EM_CURSO');
      if (CFG.GRUPOS_FASE.indexOf(grupo) < 0) throw negocio_('Escolha o grupo da fase: Em curso, Suspenso ou Encerrado.');
      dados.GRUPO = grupo;
      dados.ORDEM = lista.reduce(function (m, r) { return Math.max(m, Number(r.ORDEM) || 0); }, 0) + 1;
    }
    registro = executarCadastro_(cadastro_({ cadastro: cfg.cadastro }), function () { return inserir_(cfg.tabela, dados, ctx.usuario.EMAIL); });
    criado = true;
    log_('INFO', 'MAPA_ITEM_CRIADO', cfg.nome + ': ' + nome, ctx.usuario.EMAIL);
  }
  return {
    criado: criado,
    item: { id: registro.ID, rotulo: registro.NOME, grupo: registro.GRUPO || '', ativo: true, ordem: Number(registro.ORDEM) || 0 },
    lista: d.item === 'fase' ? mapaFases_() : mapaOpcoes_(cfg.tabela)
  };
}

/* ---------- listar ---------- */

function acaoMapaListar_(ctx) {
  const hoje = mapaHoje_();
  const eu = obter_('USUARIOS', ctx.usuario.ID) || ctx.usuario;
  const limites = mapaDiasDoUsuario_(eu);
  const amarelo = mapaLimiteAmarelo_(limites);
  const acomp = mapaAcompanhantes_();
  const registros = ler_('MAPA_PROCESSOS').map(function (r) { return mapaPublico_(r, acomp, hoje, amarelo); });
  return {
    hoje: hoje,
    registros: registros,
    fases: mapaFases_(),
    referencias: {
      ETIQUETAS: mapaOpcoes_('ETIQUETAS_SEI'), TIPOS: mapaOpcoes_('TIPOS_PROCESSO'), UNIDADES: mapaOpcoes_('UNIDADES_SEI'),
      USUARIOS: opcoesDeUsuarios_()
    },
    alertas: { meus: String(eu.ALERTA_DIAS || ''), efetivos: limites, padrao: mapaPadrao_() }
  };
}

/* ---------- alertas do usuário (popup) ---------- */

function acaoMapaMeus_(ctx) {
  const hoje = mapaHoje_();
  const eu = obter_('USUARIOS', ctx.usuario.ID) || ctx.usuario;
  const limites = mapaDiasDoUsuario_(eu);
  const usuarios = mapaUsuariosPorId_();
  const acomp = mapaAcompanhantes_();
  const estado = mapaEstado_();
  const itens = [];
  let semResponsavel = 0;
  const gestor = NIVEL_PERFIL[ctx.usuario.PERFIL] >= NIVEL_PERFIL.GESTOR;
  ler_('MAPA_PROCESSOS').forEach(function (r) {
    if (!mapaAberto_(r)) return;
    if (gestor) {
      const resp = usuarios[r.RESPONSAVEL_ID];
      if (!resp || resp.STATUS !== 'ATIVO') semResponsavel++;
    }
    const meu = mapaDestinatarios_(r, acomp, usuarios).filter(function (x) { return x.uid === ctx.usuario.ID; })[0];
    if (!meu) return;
    const dias = mapaTemPrazo_(r) ? mapaDias_(hoje, r.PRAZO) : null;
    const faixa = dias === null ? null : mapaFaixa_(dias, limites);
    const est = estado[r.ID + '|' + ctx.usuario.ID];
    const novo = !!est && vazio_(est.VISTO_EM);
    if (!novo && !mapaPendente_(est, faixa, r.PRAZO, hoje, MAPA_CAMPOS_VISTO)) return;
    itens.push({ ID: r.ID, NUMERO_SEI: r.NUMERO_SEI, ASSUNTO: r.ASSUNTO, PRAZO: mapaTemPrazo_(r) ? r.PRAZO : '', DIAS: dias, FAIXA: faixa, PAPEL: meu.papel, NOVO: novo });
  });
  itens.sort(function (a, b) {
    const da = a.DIAS === null ? 99999 : a.DIAS, db = b.DIAS === null ? 99999 : b.DIAS;
    return da - db || String(a.NUMERO_SEI).localeCompare(String(b.NUMERO_SEI));
  });
  return { hoje: hoje, itens: itens.slice(0, 50), total: itens.length, semResponsavel: semResponsavel };
}

// A pessoa viu o popup: anota a faixa de cada processo mostrado (a faixa é recalculada aqui; a tela não manda número).
function acaoMapaVisto_(ctx, d) {
  const ids = (Array.isArray(d.ids) ? d.ids : []).map(String).slice(0, 100);
  if (!ids.length) return { marcados: 0 };
  const hoje = mapaHoje_();
  const agora = agora_();
  const eu = obter_('USUARIOS', ctx.usuario.ID) || ctx.usuario;
  const limites = mapaDiasDoUsuario_(eu);
  const usuarios = mapaUsuariosPorId_();
  const acomp = mapaAcompanhantes_();
  const estado = mapaEstado_();
  const novos = [];
  let marcados = 0;
  ids.forEach(function (id) {
    const r = obter_('MAPA_PROCESSOS', id);
    if (!r || !mapaAberto_(r)) return;
    if (!mapaDestinatarios_(r, acomp, usuarios).some(function (x) { return x.uid === ctx.usuario.ID; })) return;
    const faixa = mapaTemPrazo_(r) ? mapaFaixa_(mapaDias_(hoje, r.PRAZO), limites) : null;
    const mudanca = { FAIXA_VISTA: faixa === null ? '' : faixa, PRAZO_VISTO: mapaTemPrazo_(r) ? r.PRAZO : '', VISTO_EM: agora };
    const est = estado[id + '|' + ctx.usuario.ID];
    if (est) alterar_('MAPA_AVISOS', est.ID, mudanca, ctx.usuario.EMAIL, 'SEM_HISTORICO');
    else novos.push(Object.assign({ PROCESSO_ID: id, USUARIO_ID: ctx.usuario.ID }, mudanca));
    marcados++;
  });
  if (novos.length) inserirLote_('MAPA_AVISOS', novos, ctx.usuario.EMAIL, 'NENHUM');
  return { marcados: marcados };
}

/* ---------- validação e gravação do processo ---------- */

function mapaDataValida_(campo, valor) {
  return normalizar_(def_('MAPA_PROCESSOS').mapa[campo], valor);
}

// Confere um campo que aponta para um cadastro (tipo, unidade, etiqueta...). Vazio é permitido.
function mapaRef_(id, tabela, rotulo, idAtual) {
  if (!id) return '';
  const r = obter_(tabela, id);
  if (!r) throw negocio_(rotulo + ': item não encontrado.');
  if (r.STATUS !== 'ATIVO' && idAtual !== id) throw negocio_('O item "' + r.NOME + '" (' + rotulo + ') está inativo. Escolha outro.');
  return id;
}

// Junta o que veio da tela com o que já existe, confere tudo e devolve os campos prontos para gravar.
function mapaDados_(entrada, atual) {
  const e = entrada || {};
  const v = function (n) { return Object.prototype.hasOwnProperty.call(e, n) ? e[n] : (atual ? atual[n] : ''); };
  const txt = function (n) { const x = v(n); return x === null || x === undefined ? '' : String(x).trim(); };
  const dados = {};

  dados.NUMERO_SEI = txt('NUMERO_SEI');
  if (!dados.NUMERO_SEI) throw negocio_('Informe o número do processo SEI.');
  if (!FORMATO_SEI.test(dados.NUMERO_SEI)) throw negocio_('Nº do processo SEI: use o formato 00000-00000000/0000-00. Exemplo: 04016-00130700/2026-57.');
  const repetido = ler_('MAPA_PROCESSOS').filter(function (r) {
    return String(r.NUMERO_SEI).toLowerCase() === dados.NUMERO_SEI.toLowerCase() && (!atual || r.ID !== atual.ID);
  })[0];
  if (repetido) throw negocio_('Este processo SEI já está no Mapa' + (repetido.STATUS === 'INATIVO' ? ' (inativo). Peça a um gestor para reativá-lo.' : '.'));

  dados.ASSUNTO = txt('ASSUNTO');
  if (!dados.ASSUNTO) throw negocio_('Informe o assunto do processo.');
  if (dados.ASSUNTO.length > 300) throw negocio_('Assunto: use no máximo 300 letras.');
  dados.OBSERVACAO = txt('OBSERVACAO');
  if (dados.OBSERVACAO.length > 2000) throw negocio_('Observação: use no máximo 2000 letras.');

  dados.ETIQUETA_ID = mapaRef_(txt('ETIQUETA_ID'), 'ETIQUETAS_SEI', 'Etiqueta', atual && atual.ETIQUETA_ID);
  dados.TIPO_ID = mapaRef_(txt('TIPO_ID'), 'TIPOS_PROCESSO', 'Tipo de processo', atual && atual.TIPO_ID);
  dados.UNIDADE_ID = mapaRef_(txt('UNIDADE_ID'), 'UNIDADES_SEI', 'Unidade', atual && atual.UNIDADE_ID);
  dados.PALAVRA_CHAVE = txt('PALAVRA_CHAVE');
  if (dados.PALAVRA_CHAVE.length > 200) throw negocio_('Palavra-chave: use no máximo 200 letras.');
  dados.PRIORIDADE = txt('PRIORIDADE') ? normalizar_(def_('MAPA_PROCESSOS').mapa.PRIORIDADE, txt('PRIORIDADE')) : '';

  dados.DATA_RECEBIMENTO = txt('DATA_RECEBIMENTO') ? mapaDataValida_('DATA_RECEBIMENTO', txt('DATA_RECEBIMENTO')) : '';
  const semPrazoInformado = txt('SEM_PRAZO');
  dados.SEM_PRAZO = semPrazoInformado ? normalizar_(def_('MAPA_PROCESSOS').mapa.SEM_PRAZO, semPrazoInformado) : 'NAO';
  dados.PRAZO = txt('PRAZO') ? mapaDataValida_('PRAZO', txt('PRAZO')) : '';
  if (dados.SEM_PRAZO === 'SIM') dados.PRAZO = '';
  if (dados.PRAZO && dados.DATA_RECEBIMENTO && dados.PRAZO < dados.DATA_RECEBIMENTO) throw negocio_('O prazo não pode ser antes da data de abertura.');

  dados.FASE_ID = txt('FASE_ID');
  if (!dados.FASE_ID) {
    const primeira = mapaFases_().filter(function (f) { return f.ativo && f.grupo === 'EM_CURSO'; })[0];
    if (!primeira) throw negocio_('Escolha a fase do processo.');
    dados.FASE_ID = primeira.id;
  }
  const fase = obter_('FASES_PROCESSO', dados.FASE_ID);
  if (!fase) throw negocio_('Fase não encontrada.');
  if (fase.STATUS !== 'ATIVO' && (!atual || atual.FASE_ID !== dados.FASE_ID)) throw negocio_('A fase "' + fase.NOME + '" está inativa.');
  if (fase.GRUPO === 'EM_CURSO' && !dados.PRAZO && dados.SEM_PRAZO !== 'SIM') {
    throw negocio_('Informe o prazo ou marque "Sem prazo".');
  }
  if (fase.GRUPO === 'ENCERRADO') {
    dados.DATA_CONCLUSAO = atual && mapaGrupo_(atual) === 'ENCERRADO' && atual.DATA_CONCLUSAO ? atual.DATA_CONCLUSAO : mapaHoje_();
  } else {
    dados.DATA_CONCLUSAO = '';
  }

  dados.RESPONSAVEL_ID = txt('RESPONSAVEL_ID');
  if (dados.RESPONSAVEL_ID) {
    const u = obter_('USUARIOS', dados.RESPONSAVEL_ID);
    if (!u) throw negocio_('Responsável não encontrado.');
    if (u.STATUS !== 'ATIVO' && (!atual || atual.RESPONSAVEL_ID !== dados.RESPONSAVEL_ID)) throw negocio_('O usuário ' + u.NOME + ' está inativo.');
  }
  return dados;
}

// Confere a lista de acompanhantes (ids, sem repetição, sem o responsável).
function mapaListaAcompanhantes_(lista, responsavelId, jaTem) {
  const ids = [];
  (Array.isArray(lista) ? lista : []).forEach(function (x) {
    x = String(x || '');
    if (x && x !== responsavelId && ids.indexOf(x) < 0) ids.push(x);
  });
  if (ids.length > MAPA_MAX_ACOMPANHANTES) throw negocio_('Use no máximo ' + MAPA_MAX_ACOMPANHANTES + ' acompanhantes.');
  ids.forEach(function (id) {
    const u = obter_('USUARIOS', id);
    if (!u) throw negocio_('Acompanhante não encontrado.');
    if (u.STATUS !== 'ATIVO' && (jaTem || []).indexOf(id) < 0) throw negocio_('O usuário ' + u.NOME + ' está inativo.');
  });
  return ids;
}

function mapaGravarAcompanhantes_(processoId, ids, usuario) {
  const existentes = ler_('MAPA_ACOMPANHANTES').filter(function (r) { return r.PROCESSO_ID === processoId && r.USUARIO_ID; });
  const novos = [];
  ids.forEach(function (uid) {
    const deste = existentes.filter(function (r) { return r.USUARIO_ID === uid; });
    if (deste.some(function (r) { return r.STATUS === 'ATIVO'; })) return;
    if (deste.length) alterar_('MAPA_ACOMPANHANTES', deste[0].ID, { STATUS: 'ATIVO' }, usuario, 'SEM_HISTORICO');
    else novos.push({ PROCESSO_ID: processoId, USUARIO_ID: uid });
  });
  existentes.forEach(function (r) {
    if (r.STATUS === 'ATIVO' && ids.indexOf(r.USUARIO_ID) < 0) alterar_('MAPA_ACOMPANHANTES', r.ID, { STATUS: 'INATIVO' }, usuario, 'SEM_HISTORICO');
  });
  if (novos.length) inserirLote_('MAPA_ACOMPANHANTES', novos, usuario, 'NENHUM');
}

// Quem passou a ser responsável ou acompanhante: fica com um aviso "novo para você" e recebe o aviso no computador.
function mapaAvisarNovos_(ctx, processo, antes) {
  if (!mapaAberto_(processo)) return;
  const usuarios = mapaUsuariosPorId_();
  const depois = mapaDestinatarios_(processo, mapaAcompanhantes_(), usuarios).map(function (x) { return x.uid; });
  const estado = mapaEstado_();
  const criar = [];
  depois.forEach(function (uid) {
    if (antes.indexOf(uid) >= 0 || uid === ctx.usuario.ID) return;
    const est = estado[processo.ID + '|' + uid];
    if (est) { if (!vazio_(est.VISTO_EM)) alterar_('MAPA_AVISOS', est.ID, { VISTO_EM: '' }, ctx.usuario.EMAIL, 'SEM_HISTORICO'); }
    else criar.push({ PROCESSO_ID: processo.ID, USUARIO_ID: uid });
    if (_push.indexOf(uid) < 0) _push.push(uid);
  });
  if (criar.length) inserirLote_('MAPA_AVISOS', criar, ctx.usuario.EMAIL, 'NENHUM');
}

function mapaDestinoIds_(processo) {
  return mapaDestinatarios_(processo, mapaAcompanhantes_(), mapaUsuariosPorId_()).map(function (x) { return x.uid; });
}

function mapaResposta_(ctx, id) {
  const hoje = mapaHoje_();
  const eu = obter_('USUARIOS', ctx.usuario.ID) || ctx.usuario;
  return { registro: mapaPublico_(obter_('MAPA_PROCESSOS', id), mapaAcompanhantes_(), hoje, mapaLimiteAmarelo_(mapaDiasDoUsuario_(eu))) };
}

function acaoMapaCriar_(ctx, d) {
  return mapaExecutar_(function () {
    const entrada = d.dados || {};
    const dados = mapaDados_(entrada, null);
    const acomp = mapaListaAcompanhantes_(entrada.ACOMPANHANTES, dados.RESPONSAVEL_ID, []);
    const novo = inserir_('MAPA_PROCESSOS', dados, ctx.usuario.EMAIL);
    mapaGravarAcompanhantes_(novo.ID, acomp, ctx.usuario.EMAIL);
    mapaAvisarNovos_(ctx, novo, []);
    log_('INFO', 'MAPA_CRIADO', novo.ID, ctx.usuario.EMAIL);
    return mapaResposta_(ctx, novo.ID);
  });
}

function mapaProcessoAtivo_(id) {
  const atual = obter_('MAPA_PROCESSOS', String(id || ''));
  if (!atual) throw negocio_('Processo não encontrado no Mapa.');
  if (atual.STATUS !== 'ATIVO') throw negocio_('Este processo está inativo. Peça a um gestor para reativá-lo antes de alterar.');
  return atual;
}

function mapaSalvar_(ctx, atual, entrada) {
  const antes = mapaDestinoIds_(atual);
  const antesAcomp = (mapaAcompanhantes_()[atual.ID] || []).slice();
  const dados = mapaDados_(entrada, atual);
  let acomp = null;
  if (Object.prototype.hasOwnProperty.call(entrada, 'ACOMPANHANTES')) {
    acomp = mapaListaAcompanhantes_(entrada.ACOMPANHANTES, dados.RESPONSAVEL_ID, antesAcomp);
  } else if (dados.RESPONSAVEL_ID && antesAcomp.indexOf(dados.RESPONSAVEL_ID) >= 0) {
    // o novo responsável já era acompanhante: sai da lista de acompanhantes (não faz sentido ser os dois)
    acomp = antesAcomp.filter(function (x) { return x !== dados.RESPONSAVEL_ID; });
  }
  const novo = atualizar_('MAPA_PROCESSOS', atual.ID, dados, ctx.usuario.EMAIL);
  if (acomp) {
    mapaGravarAcompanhantes_(atual.ID, acomp, ctx.usuario.EMAIL);
    if (acomp.slice().sort().join(',') !== antesAcomp.slice().sort().join(',')) {
      historico_('MAPA_PROCESSOS', atual.ID, 'ACOMPANHANTES', { ACOMPANHANTES: antesAcomp.join(', ') }, { ACOMPANHANTES: acomp.join(', ') }, ctx.usuario.EMAIL);
    }
  }
  mapaAvisarNovos_(ctx, novo, antes);
  return novo;
}

function acaoMapaAtualizar_(ctx, d) {
  return mapaExecutar_(function () {
    const atual = mapaProcessoAtivo_(d.ID);
    const novo = mapaSalvar_(ctx, atual, d.dados || {});
    return mapaResposta_(ctx, novo.ID);
  });
}

function acaoMapaSituacao_(ctx, d) {
  return mapaExecutar_(function () {
    const atual = mapaProcessoAtivo_(d.ID);
    if (!d.FASE_ID) throw negocio_('Escolha a fase.');
    const entrada = { FASE_ID: d.FASE_ID };
    if (d.PRAZO !== undefined) entrada.PRAZO = d.PRAZO;
    if (d.SEM_PRAZO !== undefined) entrada.SEM_PRAZO = d.SEM_PRAZO;
    const novo = mapaSalvar_(ctx, atual, entrada);
    return mapaResposta_(ctx, novo.ID);
  });
}

// Exclui o processo de vez (e os vínculos de acompanhantes e avisos). Fica registrado quem excluiu e o que foi excluído.
function acaoMapaExcluir_(ctx, d) {
  const atual = obter_('MAPA_PROCESSOS', String(d.ID || ''));
  if (!atual) throw negocio_('Processo não encontrado no Mapa. Talvez já tenha sido excluído.');
  const antes = {};
  MAPA_CAMPOS.forEach(function (n) { antes[n] = atual[n]; });
  antes.ACOMPANHANTES = (mapaAcompanhantes_()[atual.ID] || []).join(', ');
  excluirRegistros_('MAPA_AVISOS', ler_('MAPA_AVISOS').filter(function (r) { return r.PROCESSO_ID === atual.ID; }).map(function (r) { return r.ID; }));
  excluirRegistros_('MAPA_ACOMPANHANTES', ler_('MAPA_ACOMPANHANTES').filter(function (r) { return r.PROCESSO_ID === atual.ID; }).map(function (r) { return r.ID; }));
  excluirRegistros_('MAPA_PROCESSOS', [atual.ID]);
  historico_('MAPA_PROCESSOS', atual.ID, 'EXCLUIR', antes, {}, ctx.usuario.EMAIL);
  log_('AVISO', 'MAPA_EXCLUIDO', atual.NUMERO_SEI + ' — ' + String(atual.ASSUNTO).substring(0, 120), ctx.usuario.EMAIL);
  return { excluido: true, ID: atual.ID, NUMERO_SEI: atual.NUMERO_SEI };
}

function acaoMapaInativar_(ctx, d) {
  const atual = obter_('MAPA_PROCESSOS', String(d.ID || ''));
  if (!atual) throw negocio_('Processo não encontrado no Mapa.');
  if (atual.STATUS === 'INATIVO') return mapaResposta_(ctx, atual.ID);
  inativar_('MAPA_PROCESSOS', atual.ID, ctx.usuario.EMAIL);
  log_('INFO', 'MAPA_INATIVADO', atual.ID, ctx.usuario.EMAIL);
  return mapaResposta_(ctx, atual.ID);
}

function acaoMapaReativar_(ctx, d) {
  const atual = obter_('MAPA_PROCESSOS', String(d.ID || ''));
  if (!atual) throw negocio_('Processo não encontrado no Mapa.');
  if (atual.STATUS === 'ATIVO') return mapaResposta_(ctx, atual.ID);
  reativar_('MAPA_PROCESSOS', atual.ID, ctx.usuario.EMAIL);
  log_('INFO', 'MAPA_REATIVADO', atual.ID, ctx.usuario.EMAIL);
  return mapaResposta_(ctx, atual.ID);
}

/* ---------- dias de alerta ---------- */

function acaoAlertasObter_(ctx) {
  const eu = obter_('USUARIOS', ctx.usuario.ID) || ctx.usuario;
  return { meus: String(eu.ALERTA_DIAS || ''), efetivos: mapaDiasDoUsuario_(eu), padrao: mapaPadrao_() };
}

// Cada pessoa escolhe os próprios dias. Vazio = volta ao padrão do sistema. "0" = só no dia do prazo e quando vencer.
function acaoAlertasSalvar_(ctx, d) {
  const bruto = String(d.dias === null || d.dias === undefined ? '' : d.dias).trim();
  let texto = '';
  if (bruto !== '') {
    const lista = mapaLerDias_(bruto, true);
    texto = lista.length ? lista.join(',') : '0';
  }
  alterar_('USUARIOS', ctx.usuario.ID, { ALERTA_DIAS: texto }, ctx.usuario.EMAIL, 'SEM_HISTORICO');
  const eu = obter_('USUARIOS', ctx.usuario.ID);
  return { meus: texto, efetivos: mapaDiasDoUsuario_(eu), padrao: mapaPadrao_() };
}

// O administrador define o padrão do sistema (vale para quem não escolheu os próprios dias).
function acaoAlertasPadrao_(ctx, d) {
  const bruto = String(d.dias === null || d.dias === undefined ? '' : d.dias).trim();
  const lista = bruto === '' ? MAPA_DIAS_PADRAO.slice() : mapaLerDias_(bruto, true);
  const texto = lista.length ? lista.join(',') : '0';
  _ops.push({ t: 'cfg', chave: 'alerta_dias_padrao', valor: texto });
  log_('INFO', 'ALERTA_PADRAO', 'Dias de alerta padrão: ' + texto, ctx.usuario.EMAIL);
  return { padrao: lista };
}

/* ---------- rotina diária (aviso no computador) ---------- */

function acaoMapaRotina_(ctx, d) {
  const quem = 'rotina-automatica';
  exigirSemBloqueio_(quem);
  const hash = _pre.rotinaHash || '';
  const recebida = String((d && d.chave) || '');
  if (!hash || !recebida || recebida.length > 200 || !iguais_(sha256Hex_(recebida), hash)) {
    registrarFalha_(quem);
    log_('AVISO', 'MAPA_ROTINA_CHAVE_INVALIDA', 'Tentativa da rotina de alertas com chave inválida.', quem);
    throw negocio_('Chave inválida.', 'CREDENCIAIS');
  }
  limparTentativas_(quem);
  const hoje = mapaHoje_();
  const agora = agora_();
  const usuarios = mapaUsuariosPorId_();
  const acomp = mapaAcompanhantes_();
  const estado = mapaEstado_();
  const porUsuario = {};
  const novos = [];
  let itens = 0;
  ler_('MAPA_PROCESSOS').forEach(function (r) {
    if (!mapaAberto_(r) || !mapaTemPrazo_(r)) return;
    const dias = mapaDias_(hoje, r.PRAZO);
    mapaDestinatarios_(r, acomp, usuarios).forEach(function (x) {
      const faixa = mapaFaixa_(dias, mapaDiasDoUsuario_(usuarios[x.uid]));
      const est = estado[r.ID + '|' + x.uid];
      if (!mapaPendente_(est, faixa, r.PRAZO, hoje, MAPA_CAMPOS_PUSH)) return;
      const mudanca = { FAIXA_PUSH: faixa, PRAZO_PUSH: r.PRAZO, PUSH_EM: agora };
      if (est) alterar_('MAPA_AVISOS', est.ID, mudanca, quem, 'SEM_HISTORICO');
      else novos.push(Object.assign({ PROCESSO_ID: r.ID, USUARIO_ID: x.uid }, mudanca));
      porUsuario[x.uid] = (porUsuario[x.uid] || 0) + 1;
      itens++;
    });
  });
  if (novos.length) inserirLote_('MAPA_AVISOS', novos, quem, 'NENHUM');
  Object.keys(porUsuario).forEach(function (uid) { if (_push.indexOf(uid) < 0) _push.push(uid); });
  log_('INFO', 'MAPA_ROTINA', 'Rotina de alertas: ' + itens + ' alerta(s) para ' + Object.keys(porUsuario).length + ' usuário(s).', quem);
  return { alertas: itens, usuarios: Object.keys(porUsuario).length };
}
