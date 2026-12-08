/**
 * ============================================================================
 *  SISTEMA DE REGISTRO E CONTROLE DE NOTAS FISCAIS DE SERVIÇOS — IGESDF
 *  Google Apps Script (backend) + Google Sheets (banco de dados)
 * ============================================================================
 *  Arquivo: Code.gs            Versão: Etapa 8 — planilha na nuvem, com login
 *
 *  O QUE ESTE ARQUIVO FAZ
 *    1. Define as 15 abas da planilha e as colunas de cada uma (seção 2).
 *    2. Cria o que falta na planilha, os 4 impostos e o primeiro administrador (seção 6: instalar).
 *    3. Grava, altera, consulta e inativa registros, com histórico de alterações (HISTORICO) e registro de uso (LOGS).
 *    4. Login com e-mail e senha, sessão com validade e bloqueio por tentativas (seção 9).
 *    5. Perfis de acesso: CONSULTA, OPERADOR, GESTOR e ADMIN; cada ação diz o perfil mínimo (seções 10 e 11).
 *    6. Porta de entrada para o index.html: doGet e doPost (seção 10).
 *    7. Cadastros da Manutenção, tributação por fornecedor, notas fiscais e Diário (seções 12 em diante).
 *    8. Importação de dados por planilha, só para o administrador (seção 16).
 *
 *  COMO INSTALAR: veja o GUIA_INSTALACAO.md.
 *
 *  REGRA DE NOMES
 *   - Função com "_" no final é INTERNA.
 *   - Função sem "_" é PÚBLICA: aparece no menu da planilha ou é a porta de entrada (doGet/doPost).
 *   - O HTML hospedado fora do Google só consegue chamar as ações da lista ACOES (seção 10).
 *
 *  SEÇÕES
 *   1. Configuração          5. Acesso aos dados        9. Sessão e login
 *   2. Estrutura das abas    6. Instalação              10. Porta de entrada (API)
 *   3. Utilitários           8. Diagnóstico e menu      11. Ações de usuários
 *   4. Segurança (senha)                                12. Cadastros e demais ações
 * ============================================================================
 */


/* ============================================================================
 * 1. CONFIGURAÇÃO
 * ========================================================================== */

const CFG = {
  VERSAO: 'Etapa 12 (planilha na nuvem, com login, leitura rápida, painel de uso e importação por planilha)',
  // LOGIN: true  = o sistema pede e-mail e senha e confere o perfil em cada ação (uso normal).
  //        false = só para testes: abre sem login e bloqueia as ações de login. Não use com dados reais.
  EXIGIR_LOGIN: true,
  NOME_SISTEMA: 'Sistema de Notas Fiscais de Serviços — IGESDF',
  FUSO: 'America/Sao_Paulo',

  // E-mail do primeiro administrador. Deixe vazio para usar o e-mail de quem rodar instalar().
  EMAIL_ADMIN: '',

  PERFIS: ['ADMIN', 'GESTOR', 'OPERADOR', 'CONSULTA'],
  STATUS: ['ATIVO', 'INATIVO'],
  GRUPOS_FASE: ['EM_CURSO', 'SUSPENSO', 'ENCERRADO'],      // grupo de cada fase do Mapa: só "em curso" gera alerta de prazo
  PRIORIDADES_MAPA: ['ALTA', 'MEDIA', 'BAIXA'],
  SITUACOES_NF: ['PENDENTE', 'LANCADA'],   // LANCADA = já lançada no MV
  TIPOS_BASE: ['BRUTO', 'MANUAL', 'CALCULADA'],
  TIPOS_BASE_FORNECEDOR: ['BRUTO', 'MANUAL', 'CALCULADA', 'DEDUZIDA'],   // DEDUZIDA = valor bruto menos o valor de outro imposto da nota
  TIPOS_CALCULO: ['PERCENTUAL'],

  // Quantas vezes a senha é "embaralhada" antes de guardar. Mais voltas = mais seguro e mais lento.
  // No Apps Script cada volta custa de 1 a 3 milésimos de segundo. Com 1000 voltas o login levava uns 4 segundos.
  HASH_VOLTAS: 150,          // senhas novas (guardadas com "2$" na frente)
  HASH_VOLTAS_ANTIGO: 1000,  // senhas guardadas antes da Etapa 9; são trocadas sozinhas no próximo login
  MAX_LOTE: 12,              // quantas consultas a tela pode mandar juntas em uma só viagem

  // Sessão e login (Etapa 2)
  SESSAO_HORAS: 6,          // duração do login. Máximo 6 (limite do CacheService, usado para o "sair").
  MAX_TENTATIVAS: 5,        // senhas erradas seguidas antes de bloquear aquele e-mail
  BLOQUEIO_MINUTOS: 15,     // tempo de bloqueio
  SENHA_MINIMA: 8,          // tamanho mínimo da senha
  MAX_PEDIDO: 200000,       // tamanho máximo de um pedido da tela (em caracteres)

  // Cores tiradas do logotipo do IGESDF (a cor AZUL_ESCURO é um tom mais escuro do azul do logotipo).
  CORES: {
    AZUL: '#4491C1',
    TURQUESA: '#55B4C6',
    LIMA: '#C3CF00',
    LARANJA: '#E17611',
    AZUL_ESCURO: '#1F5A7F',
    CINZA: '#5F6B73'
  }
};

// Campos que só o sistema preenche (ninguém grava esses campos diretamente).
const CAMPOS_SISTEMA = ['ID', 'CRIADO_EM', 'CRIADO_POR', 'ATUALIZADO_EM', 'ATUALIZADO_POR'];


/* ============================================================================
 * 2. ESTRUTURA DAS ABAS
 * ----------------------------------------------------------------------------
 *  Tipos de coluna:
 *   id, texto, numero, moeda, pct (alíquota como fração: 0,0465 = 4,65%),
 *   data (aaaa-mm-dd), mes (aaaa-mm), datahora, sn (SIM/NAO), lista.
 *  Opções: req (obrigatório), lista (valores permitidos), ref (aba relacionada),
 *          valida ('cnpj'), larg (largura da coluna na planilha).
 * ========================================================================== */

function c_(nome, tipo, opcoes) {
  return Object.assign({ n: nome, t: tipo || 'texto' }, opcoes || {});
}

const AUDITORIA = [
  c_('STATUS', 'lista', { lista: CFG.STATUS, req: true }),
  c_('CRIADO_EM', 'datahora'),
  c_('CRIADO_POR'),
  c_('ATUALIZADO_EM', 'datahora'),
  c_('ATUALIZADO_POR')
];

const TABELAS = {

  USUARIOS: {
    prefixo: 'USR', grupo: 'sistema', unicos: [['EMAIL']],
    colunas: [
      c_('ID', 'id'),
      c_('NOME', 'texto', { req: true, larg: 220 }),
      c_('EMAIL', 'texto', { req: true, larg: 240 }),
      c_('SENHA_HASH', 'texto', { larg: 120 }),
      c_('SAL', 'texto', { larg: 120 }),
      c_('PERFIL', 'lista', { lista: CFG.PERFIS, req: true }),
      c_('TROCAR_SENHA', 'sn'),
      c_('ULTIMO_ACESSO', 'datahora'),
      c_('ALERTA_DIAS', 'texto')                              // dias de alerta de prazo deste usuário (ex.: 7,3,1). Vazio = padrão do sistema
    ].concat(AUDITORIA)
  },

  FORNECEDORES: {
    prefixo: 'FOR', grupo: 'cadastro', unicos: [],   // v2.4: o mesmo CNPJ pode ter mais de um cadastro (a tela só alerta)
    colunas: [
      c_('ID', 'id'),
      c_('CNPJ', 'texto', { req: true, valida: 'cnpj', larg: 150 }),
      c_('RAZAO_SOCIAL', 'texto', { req: true, larg: 340 }),
      c_('NOME_FANTASIA', 'texto', { larg: 220 }),
      c_('COD_MV', 'numero'),
      c_('ENDERECO', 'texto', { larg: 260 }),
      c_('CONTATOS', 'texto', { larg: 220 }),
      c_('BANCO', 'texto'),
      c_('AGENCIA', 'texto'),
      c_('CONTA', 'texto'),
      c_('CPRB', 'sn'),  // contribuinte da CPRB? (muda a alíquota do INSS do fornecedor)
      c_('SIMPLES', 'sn') // optante pelo Simples Nacional? (na nota, a alíquota do ISS é informada à mão)
    ].concat(AUDITORIA)
  },

  IMPOSTOS: {
    prefixo: 'IMP', grupo: 'cadastro', unicos: [['SIGLA']],
    colunas: [
      c_('ID', 'id'),
      c_('NOME', 'texto', { req: true, larg: 320 }),
      c_('SIGLA', 'texto', { req: true }),
      c_('ALIQUOTA_PADRAO', 'pct'),
      c_('TIPO_CALCULO', 'lista', { lista: CFG.TIPOS_CALCULO, req: true }),
      c_('BASE_PADRAO', 'lista', { lista: CFG.TIPOS_BASE, req: true }),
      c_('RETIDO', 'sn', { req: true })
    ].concat(AUDITORIA)
  },

  // Vínculos: serviço e oficina que o fornecedor costuma prestar (só sugestão ao registrar a nota). Não define imposto.
  FORNECEDOR_SERVICOS: {
    prefixo: 'FSV', grupo: 'cadastro', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('FORNECEDOR_ID', 'id', { req: true, ref: 'FORNECEDORES' }),
      c_('SERVICO_ID', 'id', { ref: 'SERVICOS' }),
      c_('OFICINA_ID', 'id', { ref: 'OFICINAS' }),
      c_('CONTRATO_ID', 'id', { ref: 'CONTRATOS' }),
      c_('CPRB', 'sn'),
      c_('ROTULO', 'texto', { larg: 300 }),
      c_('PENDENCIA', 'texto', { larg: 360 })
    ].concat(AUDITORIA)
  },

  FORNECEDOR_IMPOSTOS: {
    prefixo: 'FIM', grupo: 'cadastro', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('FORNECEDOR_ID', 'id', { req: true, ref: 'FORNECEDORES' }),
      c_('IMPOSTO_ID', 'id', { req: true, ref: 'IMPOSTOS' }),
      c_('ALIQUOTA', 'pct', { req: true }),
      c_('TIPO_BASE', 'lista', { lista: CFG.TIPOS_BASE_FORNECEDOR, req: true }),
      c_('PERCENTUAL_BASE', 'pct'),
      c_('VALOR_BASE_FIXA', 'moeda'),
      c_('VALOR_MINIMO_RETENCAO', 'moeda'),
      c_('REGRA_CALCULO', 'texto', { larg: 240 }),
      c_('VIGENCIA_INICIO', 'data'),
      c_('VIGENCIA_FIM', 'data'),
      c_('IMPOSTO_DEDUZIDO_ID', 'id', { ref: 'IMPOSTOS' })                   // base "DEDUZIDA": o imposto cujo valor sai do valor bruto
    ].concat(AUDITORIA)
  },

  SERVICOS: {
    prefixo: 'SRV', grupo: 'cadastro', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('CODIGO', 'texto', { req: true }),
      c_('DESCRICAO', 'texto', { req: true, larg: 420 }),
      c_('TIPO', 'texto'),
      c_('ALIQUOTA_ISS', 'pct'),
      c_('ALIQUOTA_IRRF', 'pct'),
      c_('ALIQUOTA_INSS', 'pct'),
      c_('ALIQUOTA_CSRF', 'pct'),
      c_('PENDENCIA', 'texto', { larg: 360 })
    ].concat(AUDITORIA)
  },

  OFICINAS: {
    prefixo: 'OFI', grupo: 'cadastro', unicos: [['CODIGO']],
    colunas: [
      c_('ID', 'id'),
      c_('CODIGO', 'texto', { req: true }),
      c_('NOME', 'texto', { req: true, larg: 240 }),
      c_('DESCRICAO', 'texto', { larg: 300 }),
      c_('SERVICO_ID', 'id', { ref: 'SERVICOS' })   // antigo: o primeiro serviço da oficina (a lista completa está em OFICINA_SERVICOS)
    ].concat(AUDITORIA)
  },

  // Serviços que cada oficina atende (uma oficina pode atender vários serviços).
  OFICINA_SERVICOS: {
    prefixo: 'OSV', grupo: 'cadastro', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('OFICINA_ID', 'id', { req: true, ref: 'OFICINAS' }),
      c_('SERVICO_ID', 'id', { req: true, ref: 'SERVICOS' })
    ].concat(AUDITORIA)
  },

  CENTROS_CUSTO: {
    prefixo: 'CCU', grupo: 'cadastro', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('CODIGO', 'texto', { req: true }),
      c_('DESCRICAO', 'texto', { req: true, larg: 300 }),
      c_('CENTRO_PAI_ID', 'id', { ref: 'CENTROS_CUSTO' })
    ].concat(AUDITORIA)
  },

  // Quem recebe os processos do Diário.
  COLABORADORES: {
    prefixo: 'COL', grupo: 'cadastro', unicos: [['NOME']],
    colunas: [
      c_('ID', 'id'),
      c_('NOME', 'texto', { req: true, larg: 240 }),
      c_('USUARIO_ID', 'id', { ref: 'USUARIOS' }),          // usuário do sistema que recebe os avisos deste colaborador (opcional)
      c_('AVISO_VISTO_SEQ', 'numero')                        // até que número de distribuição o usuário já viu os avisos
    ].concat(AUDITORIA)
  },

  // Diário: cada processo que chega, o dia, o fornecedor e o colaborador que vai lançá-lo.
  DIARIO: {
    prefixo: 'DIA', grupo: 'movimento', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('PROCESSO_SEI', 'texto', { req: true, larg: 170 }),
      c_('DATA', 'data', { req: true }),
      c_('FORNECEDOR_ID', 'id', { req: true, ref: 'FORNECEDORES' }),
      c_('COLABORADOR_ID', 'id', { req: true, ref: 'COLABORADORES' }),
      c_('SITUACAO', 'lista', { lista: CFG.SITUACOES_NF, req: true }),
      c_('ATRIBUIDO_EM', 'datahora'),                        // quando o processo foi para o colaborador atual
      c_('ATRIBUIDO_SEQ', 'numero'),                         // número da distribuição (1, 2, 3...): cresce a cada processo distribuído
      c_('ATRIBUIDO_POR', 'texto'),                          // quem fez essa distribuição (e-mail)
      c_('RATEIO_ID', 'texto'),                              // rateio (v2.3): mesmo código nas linhas do mesmo processo repartido; vazio = processo comum
      c_('RATEIO_PARTE', 'numero'),                          // número desta linha dentro do rateio (1, 2, 3...)
      c_('RATEIO_TOTAL', 'numero'),                          // quantas linhas o rateio tem
      c_('NUMERO_NF', 'texto')                               // v2.4: número da NF desta linha (obrigatório no rateio)
    ].concat(AUDITORIA)
  },

  // ---- Mapa de processos (v1.8): processos do setor com prazo, responsável e alertas ----
  // Classificação do processo no SEI (o usuário mapeia as etiquetas que usa).
  ETIQUETAS_SEI: {
    prefixo: 'ETQ', grupo: 'cadastro', unicos: [['NOME']],
    colunas: [
      c_('ID', 'id'),
      c_('NOME', 'texto', { req: true, larg: 220 }),
      c_('DESCRICAO', 'texto', { larg: 320 })
    ].concat(AUDITORIA)
  },

  // Cadastros do Mapa (v1.9): tipos de processo, unidades do SEI e fases (com grupo). Na v2.0 qualquer Operador cria itens na hora, pelo formulário.
  TIPOS_PROCESSO: {
    prefixo: 'TPP', grupo: 'cadastro', unicos: [['NOME']],
    colunas: [c_('ID', 'id'), c_('NOME', 'texto', { req: true, larg: 220 })].concat(AUDITORIA)
  },
  UNIDADES_SEI: {
    prefixo: 'UNS', grupo: 'cadastro', unicos: [['NOME']],
    colunas: [c_('ID', 'id'), c_('NOME', 'texto', { req: true, larg: 120 }), c_('DESCRICAO', 'texto', { larg: 320 })].concat(AUDITORIA)
  },
  FASES_PROCESSO: {
    prefixo: 'FAP', grupo: 'cadastro', unicos: [['NOME']],
    colunas: [
      c_('ID', 'id'),
      c_('NOME', 'texto', { req: true, larg: 260 }),
      c_('GRUPO', 'lista', { lista: CFG.GRUPOS_FASE, req: true }),
      c_('ORDEM', 'numero')
    ].concat(AUDITORIA)
  },
  MAPA_PROCESSOS: {
    prefixo: 'MPR', grupo: 'movimento', unicos: [['NUMERO_SEI']],
    colunas: [
      c_('ID', 'id'),
      c_('NUMERO_SEI', 'texto', { req: true, larg: 170 }),
      c_('ASSUNTO', 'texto', { req: true, larg: 340 }),
      c_('ETIQUETA_ID', 'id', { ref: 'ETIQUETAS_SEI' }),
      c_('TIPO_ID', 'id', { ref: 'TIPOS_PROCESSO' }),
      c_('UNIDADE_ID', 'id', { ref: 'UNIDADES_SEI' }),                       // unidade responsável no SEI
      c_('FASE_ID', 'id', { req: true, ref: 'FASES_PROCESSO' }),
      c_('PRIORIDADE', 'lista', { lista: CFG.PRIORIDADES_MAPA }),
      c_('DATA_RECEBIMENTO', 'data'),                                        // na tela: "Data de abertura"
      c_('PRAZO', 'data'),
      c_('SEM_PRAZO', 'sn'),
      c_('RESPONSAVEL_ID', 'id', { ref: 'USUARIOS' }),
      c_('PALAVRA_CHAVE', 'texto', { larg: 200 }),
      c_('DATA_CONCLUSAO', 'data'),
      c_('OBSERVACAO', 'texto', { larg: 360 })
    ].concat(AUDITORIA)
  },

  // Quem acompanha o processo além do responsável.
  MAPA_ACOMPANHANTES: {
    prefixo: 'MAC', grupo: 'movimento', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('PROCESSO_ID', 'id', { req: true, ref: 'MAPA_PROCESSOS' }),
      c_('USUARIO_ID', 'id', { req: true, ref: 'USUARIOS' })
    ].concat(AUDITORIA)
  },

  // Controle interno dos alertas: o que cada usuário já viu (popup) e já recebeu (aviso no computador). Fica fora do backup.
  MAPA_AVISOS: {
    prefixo: 'MAV', grupo: 'sistema', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('PROCESSO_ID', 'id', { req: true, ref: 'MAPA_PROCESSOS' }),
      c_('USUARIO_ID', 'id', { req: true, ref: 'USUARIOS' }),
      c_('FAIXA_VISTA', 'numero'),
      c_('PRAZO_VISTO', 'data'),
      c_('VISTO_EM', 'datahora'),
      c_('FAIXA_PUSH', 'numero'),
      c_('PRAZO_PUSH', 'data'),
      c_('PUSH_EM', 'datahora')
    ].concat(AUDITORIA)
  },

  CONTRATOS: {
    prefixo: 'CTR', grupo: 'cadastro', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('NUMERO', 'texto', { req: true }),
      c_('FORNECEDOR_ID', 'id', { req: true, ref: 'FORNECEDORES' }),
      c_('OBJETO', 'texto', { larg: 360 }),
      c_('VIGENCIA_INICIO', 'data'),
      c_('VIGENCIA_FIM', 'data'),
      c_('VALOR', 'moeda')
    ].concat(AUDITORIA)
  },

  NOTAS_FISCAIS: {
    prefixo: 'NF', grupo: 'movimento', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('PROCESSO_SEI', 'texto', { larg: 170 }),
      c_('NUMERO_NF', 'texto', { req: true }),
      c_('FORNECEDOR_ID', 'id', { req: true, ref: 'FORNECEDORES' }),
      c_('FORNECEDOR_SERVICO_ID', 'id', { ref: 'FORNECEDOR_SERVICOS' }),   // antigo: não é mais usado (o imposto vem do fornecedor)
      c_('SERVICO_ID', 'id', { ref: 'SERVICOS' }),
      c_('CONTRATO', 'texto'),
      c_('OFICINA_ID', 'id', { ref: 'OFICINAS' }),
      c_('CENTRO_CUSTO_ID', 'id', { ref: 'CENTROS_CUSTO' }),
      c_('COMPETENCIA', 'mes'),
      c_('DATA_EMISSAO', 'data'),
      c_('DATA_ATESTO', 'data'),
      c_('VENCIMENTO', 'data'),
      c_('VALOR_BRUTO', 'moeda', { req: true }),
      c_('DEDUCOES_INSS', 'moeda'),
      c_('TOTAL_RETENCOES', 'moeda'),
      c_('VALOR_LIQUIDO', 'moeda'),
      c_('SITUACAO', 'lista', { lista: CFG.SITUACOES_NF, req: true }),
      c_('HISTORICO_MV', 'texto', { larg: 380 }),
      c_('OBSERVACOES', 'texto', { larg: 300 }),
      c_('CHEGOU_EM_ATRASO', 'sn'),                                           // a nota chegou em atraso (marca feita por quem registra)
      c_('DATA_CHEGADA', 'data')                                              // dia em que a nota em atraso chegou
    ].concat(AUDITORIA)
  },

  NOTA_IMPOSTOS: {
    prefixo: 'NIM', grupo: 'movimento', unicos: [],
    colunas: [
      c_('ID', 'id'),
      c_('NOTA_ID', 'id', { req: true, ref: 'NOTAS_FISCAIS' }),
      c_('IMPOSTO_ID', 'id', { req: true, ref: 'IMPOSTOS' }),
      c_('BASE_CALCULO', 'moeda'),
      c_('ALIQUOTA', 'pct'),
      c_('VALOR_IMPOSTO', 'moeda'),
      c_('ORIGEM_BASE', 'lista', { lista: CFG.TIPOS_BASE_FORNECEDOR })
    ].concat(AUDITORIA)
  },

  HISTORICO: {
    prefixo: 'HIS', grupo: 'sistema', unicos: [], imutavel: true,
    colunas: [
      c_('ID', 'id'),
      c_('DATA_HORA', 'datahora'),
      c_('TABELA'),
      c_('REGISTRO_ID'),
      c_('ACAO'),
      c_('ANTES', 'texto', { larg: 300 }),
      c_('DEPOIS', 'texto', { larg: 300 }),
      c_('USUARIO')
    ]
  },

  LOGS: {
    prefixo: 'LOG', grupo: 'sistema', unicos: [], imutavel: true,
    colunas: [
      c_('ID', 'id'),
      c_('DATA_HORA', 'datahora'),
      c_('NIVEL'),
      c_('USUARIO'),
      c_('EVENTO'),
      c_('DETALHE', 'texto', { larg: 420 })
    ]
  }
};

// Prepara atalhos (nome da aba e mapa de colunas) para cada tabela.
Object.keys(TABELAS).forEach(function (nome) {
  const def = TABELAS[nome];
  def.nome = nome;
  def.mapa = {};
  def.colunas.forEach(function (col) { def.mapa[col.n] = col; });
});

function def_(tabela) {
  const def = TABELAS[tabela];
  if (!def) throw new Error('Aba desconhecida: ' + tabela + '.');
  return def;
}


/* ============================================================================
 * 3. UTILITÁRIOS
 * ========================================================================== */

function props_() {
  return PropertiesService.getScriptProperties();
}

// As propriedades do script são lidas uma vez só por pedido (cada leitura isolada custa uns 50 a 100 ms).
let _props = null;
function propriedade_(nome) {
  if (!_props) _props = props_().getProperties();
  return Object.prototype.hasOwnProperty.call(_props, nome) ? _props[nome] : null;
}
function gravarPropriedade_(nome, valor) {
  props_().setProperty(nome, valor);
  if (_props) _props[nome] = String(valor);
}

function agora_() {
  return Utilities.formatDate(new Date(), CFG.FUSO, 'yyyy-MM-dd HH:mm:ss');
}

// Executa uma função com a planilha "trancada", para duas pessoas não gravarem ao mesmo tempo.
// Se já estiver com a trava (uma comTrava_ dentro de outra), só continua: a trava de fora vale para tudo.
function comTrava_(funcao) {
  if (_naTrava) return funcao();
  const trava = LockService.getScriptLock();
  try {
    trava.waitLock(30000);
  } catch (e) {
    throw new Error('O sistema está ocupado. Tente novamente em alguns segundos.');
  }
  if (!_naTrava) { _memo = {}; _versoes = null; _brutos = {}; _sujas = {}; }   // com a trava na mão, nada do que foi lido antes vale
  _naTrava++;
  let deuCerto = false;
  try {
    const resultado = funcao();
    deuCerto = true;
    if (_naTrava === 1) descarregarFilas_();
    return resultado;
  } finally {
    if (!deuCerto && _naTrava === 1) { try { descarregarFilas_(); } catch (e) { Logger.log('Falha ao gravar histórico: ' + e.message); } }
    if (_naTrava === 1) { try { publicarVersoes_(); } catch (e) { Logger.log('Falha ao publicar o cache: ' + e.message); } }
    _naTrava--;
    trava.releaseLock();
  }
}

// O histórico e os logs de um pedido são juntados e gravados de uma vez só (menos idas à planilha).
// Precisa estar com a trava.
function descarregarFilas_() {
  [['HISTORICO', _filaHistorico], ['LOGS', _filaLogs]].forEach(function (par) {
    const fila = par[1];
    if (!fila.length) return;
    const regs = fila.splice(0, fila.length);
    const ids = proximosIds_(par[0], regs.length);
    regs.forEach(function (r, i) { r.ID = ids[i]; });
    anexar_(par[0], regs);
  });
}

function avisar_(mensagem) {
  Logger.log(mensagem);
  try {
    SpreadsheetApp.getUi().alert(mensagem);
  } catch (e) {
    // Sem tela aberta (ex.: rodando pelo editor). O texto já foi para o registro de execução.
  }
}

function numero_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = String(v).replace(/\s/g, '');
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  if (/^-?\d+,\d+$/.test(s)) return Number(s.replace(',', '.'));
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return null;
}

function formatarData_(v, formato) {
  return Utilities.formatDate(v, CFG.FUSO, formato);
}

function cnpjLimpo_(s) {
  return String(s).replace(/\D/g, '');
}

function cnpjValido_(s) {
  const d = cnpjLimpo_(s);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  function digito(base, pesos) {
    let soma = 0;
    for (let i = 0; i < pesos.length; i++) soma += Number(base.charAt(i)) * pesos[i];
    const resto = soma % 11;
    return resto < 2 ? '0' : String(11 - resto);
  }
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const p2 = [6].concat(p1);
  return d.charAt(12) === digito(d, p1) && d.charAt(13) === digito(d.substring(0, 13), p2);
}

function cnpjFormatado_(s) {
  const d = cnpjLimpo_(s);
  return d.substring(0, 2) + '.' + d.substring(2, 5) + '.' + d.substring(5, 8) + '/' + d.substring(8, 12) + '-' + d.substring(12);
}


/* ============================================================================
 * 4. SEGURANÇA (SENHA)
 * ----------------------------------------------------------------------------
 *  A senha NUNCA é guardada. Guardamos só o "hash" (a senha embaralhada
 *  várias vezes junto com um "sal" próprio de cada pessoa).
 * ========================================================================== */

function bytesParaHex_(bytes) {
  return bytes.map(function (b) {
    const n = b < 0 ? b + 256 : b;
    return ('0' + n.toString(16)).slice(-2);
  }).join('');
}

function novoSal_() {
  return Utilities.getUuid().replace(/-/g, '');
}

function embaralhar_(senha, sal, voltas) {
  let h = sal + ':' + senha;
  for (let i = 0; i < voltas; i++) {
    h = bytesParaHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + sal));
  }
  return h;
}

// Senhas novas levam "2$" na frente. As antigas (sem a marca) continuam valendo e são trocadas no próximo login.
function hashSenha_(senha, sal) {
  return '2$' + embaralhar_(senha, sal, CFG.HASH_VOLTAS);
}

function hashAntigo_(hashGuardado) {
  return String(hashGuardado).substring(0, 2) !== '2$';
}

function conferirSenha_(senha, sal, hashGuardado) {
  const calculado = hashAntigo_(hashGuardado) ? embaralhar_(senha, sal, CFG.HASH_VOLTAS_ANTIGO) : hashSenha_(senha, sal);
  if (calculado.length !== String(hashGuardado).length) return false;
  let diferenca = 0;
  for (let i = 0; i < calculado.length; i++) {
    diferenca |= calculado.charCodeAt(i) ^ String(hashGuardado).charCodeAt(i);
  }
  return diferenca === 0;
}

function gerarSenhaTemporaria_() {
  const alfabeto = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  let senha = '';
  for (let i = 0; i < 12; i++) {
    senha += alfabeto.charAt(parseInt(hex.substr(i * 2, 2), 16) % alfabeto.length);
  }
  return senha;
}


/* ============================================================================
 * 5. ACESSO AOS DADOS (gravar, alterar, consultar, inativar)
 * ----------------------------------------------------------------------------
 *  Todas as funções abaixo são internas (terminam com "_").
 *  Regras que valem para todas as abas:
 *   - Todo registro recebe um ID único (ex.: FOR-00001).
 *   - Nada é apagado: o registro é INATIVADO.
 *   - Toda gravação confere tipo, campos obrigatórios, repetições e vínculos.
 *   - Toda alteração é anotada na aba HISTORICO.
 * ========================================================================== */

let _planilha = null;

function planilha_() {
  if (_planilha) return _planilha;
  const id = propriedade_('PLANILHA_ID');
  if (!id) throw new Error('O sistema ainda não foi instalado. Rode a função instalar().');
  _planilha = SpreadsheetApp.openById(id);
  return _planilha;
}

let _abas = {};
function aba_(tabela) {
  if (_abas[tabela]) return _abas[tabela];
  const aba = planilha_().getSheetByName(def_(tabela).nome);
  if (!aba) throw new Error('A aba ' + tabela + ' não existe. Rode a função instalar().');
  _abas[tabela] = aba;
  return aba;
}

// ---------- leitura ----------

function lerValor_(col, v) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) {
    if (col.t === 'data') return formatarData_(v, 'yyyy-MM-dd');
    if (col.t === 'mes') return formatarData_(v, 'yyyy-MM');
    return formatarData_(v, 'yyyy-MM-dd HH:mm:ss');
  }
  if (col.t === 'numero' || col.t === 'moeda' || col.t === 'pct') {
    const n = numero_(v);
    return n === null ? v : n;
  }
  return String(v);
}

// Devolve todos os registros da aba, como lista de objetos. "_linha" é a linha na planilha.
/* ----------------------------------------------------------------------------
 *  CACHE DE LEITURA (deixa o sistema bem mais rápido)
 *  Ler uma aba da planilha leva uns 0,3 s. Ler do cache leva uns 0,03 s.
 *  Cada aba tem um "número de versão". Toda gravação troca esse número, e o cache
 *  antigo deixa de valer na hora. Dentro de uma gravação (com a planilha trancada)
 *  o sistema sempre lê a planilha de verdade.
 *  Se alguém editar a planilha À MÃO, o cache pode mostrar o dado antigo por até
 *  CACHE_SEGUNDOS. Para limpar na hora, use o menu "Sistema NF → Limpar cache".
 *  As abas HISTORICO e LOGS não usam cache.
 * -------------------------------------------------------------------------- */
const CACHE_SEGUNDOS = 600;
const CACHE_PEDACO = 45000;   // limite do Google: 100 KB por item
let _naTrava = 0;
let _memo = {};            // o que já foi lido NESTA execução (um pedido da tela). Some quando o pedido termina.
let _versoes = null;       // versões do cache de todas as abas, buscadas numa chamada só
let _brutos = {};          // texto do cache já buscado, ainda não convertido
let _sujas = {};           // abas gravadas neste pedido: a versão nova do cache só é publicada no fim
let _memoAuth = {};        // tokens já conferidos nesta execução
let _filaHistorico = [];   // linhas de histórico esperando a gravação
let _filaLogs = [];        // linhas de log esperando a gravação
let _pedidos = 0;          // maior que zero enquanto um pedido da tela está sendo atendido
let _simulando = false;    // importação por planilha: só confere (as linhas novas ficam na memória, nada vai para a planilha)
let _simTocadas = {};      // abas que receberam linhas virtuais na simulação
let _semCopia = false;     // importação: ler_ devolve a própria lista (sem copiar), para ser rápido com muitas linhas
let _importando = false;   // importação em andamento (a repetição de NF já foi conferida pela importação)

function copiaRasa_(lista) {
  return lista.map(function (r) { return Object.assign({}, r); });
}

function usaCache_(tabela) { return tabela !== 'HISTORICO' && tabela !== 'LOGS'; }

function versaoCache_(tabela) {
  if (_sujas[tabela]) return _sujas[tabela];
  if (_versoes && _versoes[tabela]) return _versoes[tabela];
  const c = CacheService.getScriptCache();
  let v = c.get('v:' + tabela);
  if (!v) { v = Utilities.getUuid().substring(0, 8); c.put('v:' + tabela, v, 21600); }
  return v;
}

function invalidarCache_(tabela, manterMemo) {
  if (!manterMemo) delete _memo[tabela];
  delete _brutos[tabela];
  if (tabela === 'USUARIOS') _memoAuth = {};
  if (!usaCache_(tabela)) return;
  const nova = Utilities.getUuid().substring(0, 8);
  if (_naTrava) { _sujas[tabela] = nova; return; }   // dentro da trava: publica todas as versões juntas no fim
  if (_versoes) delete _versoes[tabela];
  try { CacheService.getScriptCache().put('v:' + tabela, nova, 21600); } catch (e) { /* sem cache: tudo continua certo, só mais lento */ }
}

// Publica, de uma vez só, as versões novas das abas gravadas. Roda ainda com a trava.
function publicarVersoes_() {
  const nomes = Object.keys(_sujas);
  if (!nomes.length) return;
  const itens = {};
  nomes.forEach(function (n) { itens['v:' + n] = _sujas[n]; });
  _sujas = {}; _versoes = null; _brutos = {};
  try {
    CacheService.getScriptCache().putAll(itens, 21600);
  } catch (e) {
    try { CacheService.getScriptCache().removeAll(Object.keys(itens)); } catch (e2) { /* sem cache: só mais lento */ }
  }
}

// Busca no cache, em duas chamadas, as versões e o começo dos dados de todas as abas.
function precarregar_() {
  try {
    const c = CacheService.getScriptCache();
    const abas = Object.keys(TABELAS).filter(usaCache_);
    const lidas = c.getAll(abas.map(function (a) { return 'v:' + a; }));
    const novas = {};
    _versoes = {};
    abas.forEach(function (a) {
      let v = lidas['v:' + a];
      if (!v) { v = Utilities.getUuid().substring(0, 8); novas['v:' + a] = v; }
      _versoes[a] = v;
    });
    if (Object.keys(novas).length) c.putAll(novas, 21600);
    const chaves = abas.map(function (a) { return 'd:' + a + ':' + _versoes[a] + ':0'; });
    const dados = c.getAll(chaves);
    abas.forEach(function (a) {
      const x = dados['d:' + a + ':' + _versoes[a] + ':0'];
      if (x !== undefined && x !== null) _brutos[a] = x;
    });
  } catch (e) { _versoes = null; _brutos = {}; }
}

function lerDoCache_(tabela, versao) {
  const c = CacheService.getScriptCache();
  const base = 'd:' + tabela + ':' + versao + ':';
  const primeiro = _brutos[tabela] !== undefined ? _brutos[tabela] : c.get(base + '0');
  if (!primeiro) return null;
  const barra = primeiro.indexOf('|');
  const total = Number(primeiro.substring(0, barra));
  let texto = primeiro.substring(barra + 1);
  if (total > 1) {
    const chaves = [];
    for (let i = 1; i < total; i++) chaves.push(base + i);
    const outros = c.getAll(chaves);
    for (let i = 1; i < total; i++) {
      if (outros[base + i] === undefined || outros[base + i] === null) return null;
      texto += outros[base + i];
    }
  }
  return JSON.parse(texto);
}

function gravarNoCache_(tabela, versao, registros) {
  const texto = JSON.stringify(registros);
  const pedacos = [];
  for (let i = 0; i < texto.length; i += CACHE_PEDACO) pedacos.push(texto.substring(i, i + CACHE_PEDACO));
  if (!pedacos.length) pedacos.push('');
  const base = 'd:' + tabela + ':' + versao + ':';
  const itens = {};
  pedacos.forEach(function (p, i) { itens[base + i] = i === 0 ? pedacos.length + '|' + p : p; });
  CacheService.getScriptCache().putAll(itens, CACHE_SEGUNDOS);
}

function limparCache() {
  Object.keys(TABELAS).forEach(function (t) { invalidarCache_(t); });
  avisar_('Cache limpo. A próxima leitura vem direto da planilha.');
}

function saidaDeLista_(lista) { return _semCopia ? lista : copiaRasa_(lista); }

function ler_(tabela) {
  const def = def_(tabela);
  // 0) já leu esta aba neste mesmo pedido? Usa de novo, sem ir ao Google.
  if (_memo[tabela]) return saidaDeLista_(_memo[tabela]);
  // 1) tenta o cache (a versão é lida ANTES da planilha, para nunca guardar dado velho como se fosse novo)
  let versao = null;
  if (usaCache_(tabela)) {
    try {
      versao = versaoCache_(tabela);
      const guardado = lerDoCache_(tabela, versao);
      if (guardado) { _memo[tabela] = guardado; return saidaDeLista_(guardado); }
    } catch (e) { versao = null; }
  }
  // 2) lê a planilha
  const aba = aba_(tabela);
  const ultima = aba.getLastRow();
  const saida = [];
  if (ultima >= 2) {
    const largura = def.colunas.length;
    const valores = aba.getRange(2, 1, ultima - 1, largura).getValues();
    for (let i = 0; i < valores.length; i++) {
      if (String(valores[i][0]).trim() === '') continue;
      const reg = { _linha: i + 2 };
      for (let j = 0; j < largura; j++) reg[def.colunas[j].n] = lerValor_(def.colunas[j], valores[i][j]);
      saida.push(reg);
    }
  }
  if (versao) { try { gravarNoCache_(tabela, versao, saida); } catch (e) { /* cache cheio ou fora do ar: segue sem */ } }
  _memo[tabela] = saida;
  return saidaDeLista_(saida);
}

function idsDe_(tabela) {
  if (_simulando) {
    const virtual = {};
    ler_(tabela).forEach(function (r) { if (r.ID !== '') virtual[String(r.ID)] = true; });
    return virtual;
  }
  const aba = aba_(tabela);
  const ultima = aba.getLastRow();
  const mapa = {};
  if (ultima < 2) return mapa;
  aba.getRange(2, 1, ultima - 1, 1).getValues().forEach(function (l) {
    if (l[0] !== '') mapa[String(l[0])] = true;
  });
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
  const achados = ler_(tabela).filter(function (r) { return r.ID === id; });
  return achados.length ? achados[0] : null;
}

// ---------- validação ----------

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

// ---------- escrita ----------

function paraLinha_(def, reg) {
  return def.colunas.map(function (c) { return reg[c.n] === undefined || reg[c.n] === null ? '' : reg[c.n]; });
}

function proximosIds_(tabela, quantidade) {
  const def = def_(tabela);
  let maior = 0;
  if (_simulando && usaCache_(tabela)) ler_(tabela);   // na simulação, o maior número está na memória (linhas virtuais incluídas)
  if (_naTrava && _memo[tabela] && tabela !== 'HISTORICO' && tabela !== 'LOGS') {
    // A aba já foi lida com a trava: o maior número está na memória (sem ir à planilha de novo).
    const reM = new RegExp('^' + def.prefixo + '-(\\d+)$');
    _memo[tabela].forEach(function (r) { const m = reM.exec(String(r.ID)); if (m) maior = Math.max(maior, Number(m[1])); });
    const idsM = [];
    for (let i = 1; i <= quantidade; i++) idsM.push(def.prefixo + '-' + String(maior + i).padStart(5, '0'));
    return idsM;
  }
  const aba = aba_(tabela);
  const ultima = aba.getLastRow();
  if (ultima >= 2) {
    const re = new RegExp('^' + def.prefixo + '-(\\d+)$');
    // HISTORICO e LOGS só crescem: basta olhar a última linha (bem mais rápido do que ler a coluna inteira).
    const fim = (tabela === 'HISTORICO' || tabela === 'LOGS') ? re.exec(String(aba.getRange(ultima, 1, 1, 1).getValues()[0][0])) : null;
    if (fim) {
      maior = Number(fim[1]);
    } else {
      aba.getRange(2, 1, ultima - 1, 1).getValues().forEach(function (l) {
        const m = re.exec(String(l[0]));
        if (m) maior = Math.max(maior, Number(m[1]));
      });
    }
  }
  const ids = [];
  for (let i = 1; i <= quantidade; i++) ids.push(def.prefixo + '-' + String(maior + i).padStart(5, '0'));
  return ids;
}

// Garante que a aba tem linhas suficientes (uma aba nova vem com 1000 linhas).
function garantirLinhas_(aba, def, ate) {
  const max = aba.getMaxRows();
  if (max >= ate) return;
  aba.insertRowsAfter(max, ate - max + 200);
  formatarColunas_(aba, def, max + 1, aba.getMaxRows());
}

// Acrescenta linhas no fim da aba. Quem chama é responsável por já estar com a trava.
function anexar_(tabela, regs) {
  if (!regs.length) return;
  if (_simulando) {
    // Simulação (importação): as linhas ficam só na memória deste pedido. Nada vai para a planilha nem para o cache.
    if (!usaCache_(tabela)) return;
    ler_(tabela);
    const base = _memo[tabela];
    regs.forEach(function (r) { base.push(Object.assign({}, r, { _linha: 1000000 + base.length })); });
    _simTocadas[tabela] = true;
    return;
  }
  const def = def_(tabela);
  const aba = aba_(tabela);
  const primeira = Math.max(aba.getLastRow(), 1) + 1;
  garantirLinhas_(aba, def, primeira + regs.length - 1);
  aba.getRange(primeira, 1, regs.length, def.colunas.length)
    .setValues(regs.map(function (r) { return paraLinha_(def, r); }));
  // Se a aba já foi lida neste pedido (com a trava), acrescenta as linhas novas na memória em vez de ler tudo de novo.
  const lembrado = _naTrava && usaCache_(tabela) ? _memo[tabela] : null;
  if (lembrado) regs.forEach(function (r, i) { lembrado.push(Object.assign({}, r, { _linha: primeira + i })); });
  invalidarCache_(tabela, !!lembrado);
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

// Anota no HISTORICO. Chamar somente dentro de comTrava_.
function historico_(tabela, registroId, acao, antes, depois, usuario) {
  // Entra na fila. A gravação acontece de uma vez, quando a trava termina (veja comTrava_).
  _filaHistorico.push({
    ID: '', DATA_HORA: agora_(), TABELA: tabela, REGISTRO_ID: registroId, ACAO: acao,
    ANTES: textoLongo_(antes), DEPOIS: textoLongo_(depois), USUARIO: usuario || 'sistema'
  });
  if (!_naTrava) comTrava_(function () { /* só para gravar a fila */ });
}

// Anota nos LOGS. Pode ser chamado fora de comTrava_ (ela mesma pega a trava). Nunca dá erro.
function log_(nivel, evento, detalhe, usuario) {
  _filaLogs.push({
    ID: '', DATA_HORA: agora_(), NIVEL: nivel, USUARIO: usuario || 'sistema', EVENTO: evento,
    DETALHE: String(detalhe || '').substring(0, 5000)
  });
  // Durante um pedido da tela, os logs são gravados juntos no fim (veja processar_).
  if (!_pedidos && !_naTrava) descarregarLogs_();
}

function descarregarLogs_() {
  if (!_filaLogs.length) return;
  try {
    comTrava_(function () { /* só para gravar a fila */ });
  } catch (e) {
    _filaLogs.length = 0;
    Logger.log('Falha ao gravar log: ' + e.message);
  }
}

// Grava vários registros de uma vez (tudo ou nada na validação).
function inserirLote_(tabela, lista, usuario, semHistoricoPorLinha) {
  const def = def_(tabela);
  if (def.imutavel) throw new Error('A aba ' + tabela + ' não aceita gravação direta.');
  if (!lista.length) return [];
  const quem = usuario || 'sistema';
  return comTrava_(function () {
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
    if (semHistoricoPorLinha) {
      historico_(tabela, '(lote)', 'INSERIR_LOTE', null, { quantidade: regs.length, de: ids[0], ate: ids[ids.length - 1] }, quem);
    } else {
      regs.forEach(function (r) { historico_(tabela, r.ID, 'INSERIR', null, mascarar_(r), quem); });
    }
    return regs;
  });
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
  if (def.imutavel) throw new Error('A aba ' + tabela + ' não aceita alteração.');
  const quem = usuario || 'sistema';
  return comTrava_(function () {
    const atual = ler_(tabela).filter(function (r) { return r.ID === id; })[0];
    if (!atual) throw new Error('Registro não encontrado: ' + id + ' em ' + tabela + '.');
    const novo = prepararRegistro_(tabela, mudancas, atual);
    novo.ATUALIZADO_EM = agora_();
    novo.ATUALIZADO_POR = quem;
    verificarUnicos_(tabela, [novo], id);
    verificarRefs_(tabela, [novo]);
    aba_(tabela).getRange(atual._linha, 1, 1, def.colunas.length).setValues([paraLinha_(def, novo)]);
    const lembrado = _memo[tabela];
    if (lembrado) {
      for (let i = 0; i < lembrado.length; i++) {
        if (lembrado[i].ID === id) { lembrado[i] = Object.assign({}, novo, { _linha: atual._linha }); break; }
      }
    }
    invalidarCache_(tabela, !!lembrado);
    const dif = diferencas_(atual, novo);
    historico_(tabela, id, acao || 'ALTERAR', dif.antes, dif.depois, quem);
    novo._linha = atual._linha;
    return novo;
  });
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
 * 6. INSTALAÇÃO
 * ----------------------------------------------------------------------------
 *  instalar() pode ser rodada quantas vezes quiser: ela só cria o que falta.
 * ========================================================================== */

const FORMATOS = {
  id: '@', texto: '@', data: '@', mes: '@', datahora: '@', sn: '@', lista: '@',
  numero: '0', moeda: '"R$" #,##0.00', pct: '0.00%'
};

const LARGURAS = {
  id: 100, texto: 160, numero: 90, moeda: 120, pct: 90,
  data: 100, mes: 90, datahora: 150, sn: 80, lista: 110
};

const COR_ABA = { cadastro: CFG.CORES.TURQUESA, movimento: CFG.CORES.AZUL, sistema: CFG.CORES.CINZA };

function formatarColunas_(aba, def, deLinha, ateLinha) {
  const quantidade = ateLinha - deLinha + 1;
  if (quantidade < 1) return;
  // 1) Formato dos números e textos. Colunas vizinhas com o mesmo formato vão juntas (menos chamadas, mais rápido).
  const total = def.colunas.length;
  let inicio = 0;
  for (let j = 1; j <= total; j++) {
    const atual = FORMATOS[def.colunas[inicio].t] || '@';
    const proximo = j < total ? (FORMATOS[def.colunas[j].t] || '@') : null;
    if (proximo !== atual) {
      aba.getRange(deLinha, inicio + 1, quantidade, j - inicio).setNumberFormat(atual);
      inicio = j;
    }
  }
  // 2) Listas de valores permitidos (STATUS, PERFIL, SIM/NAO etc.)
  def.colunas.forEach(function (col, j) {
    if (col.t !== 'lista' && col.t !== 'sn') return;
    const permitidos = col.t === 'sn' ? ['SIM', 'NAO'] : col.lista;
    aba.getRange(deLinha, j + 1, quantidade, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(permitidos, true).setAllowInvalid(false).build()
    );
  });
}

function prepararAba_(aba, def) {
  const largura = def.colunas.length;
  if (aba.getMaxColumns() < largura) aba.insertColumnsAfter(aba.getMaxColumns(), largura - aba.getMaxColumns());
  if (aba.getMaxRows() < 2) aba.insertRowsAfter(aba.getMaxRows(), 1);

  const cabecalho = def.colunas.map(function (c) { return c.n; });
  const atual = aba.getRange(1, 1, 1, largura).getValues()[0];
  const vazia = atual.every(function (v) { return v === ''; });
  if (vazia) {
    aba.getRange(1, 1, 1, largura).setValues([cabecalho]);
  } else if (atual.join('|') !== cabecalho.join('|')) {
    throw new Error('A aba ' + def.nome + ' já existe com colunas diferentes do esperado. ' +
      'Renomeie essa aba (ex.: ' + def.nome + '_ANTIGA) e rode instalar() de novo.');
  }

  aba.getRange(1, 1, 1, largura)
    .setBackground(CFG.CORES.AZUL_ESCURO).setFontColor('#FFFFFF').setFontWeight('bold').setVerticalAlignment('middle');
  aba.setFrozenRows(1);
  aba.setTabColor(COR_ABA[def.grupo] || CFG.CORES.CINZA);
  def.colunas.forEach(function (col, j) {
    aba.setColumnWidth(j + 1, col.larg || LARGURAS[col.t] || 140);
  });
  formatarColunas_(aba, def, 2, aba.getMaxRows());
}

function obterOuCriarPlanilha_() {
  const idGuardado = propriedade_('PLANILHA_ID');
  let ss = null;
  if (idGuardado) {
    ss = SpreadsheetApp.openById(idGuardado);
  } else {
    ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) ss = SpreadsheetApp.create(CFG.NOME_SISTEMA);
    gravarPropriedade_('PLANILHA_ID', ss.getId());
  }
  _planilha = ss;
  return ss;
}

function removerAbaPadrao_(ss) {
  const nomesPadrao = ['Planilha1', 'Sheet1', 'Página1', 'Hoja 1'];
  ss.getSheets().forEach(function (aba) {
    if (nomesPadrao.indexOf(aba.getName()) >= 0 && aba.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(aba);
    }
  });
}

function semearImpostos_() {
  if (ler_('IMPOSTOS').length > 0) return 0;
  const base = { TIPO_CALCULO: 'PERCENTUAL', BASE_PADRAO: 'BRUTO', RETIDO: 'SIM' };
  const lista = [
    { NOME: 'Contribuição previdenciária (INSS)', SIGLA: 'INSS' },
    { NOME: 'Imposto sobre Serviços (ISS)', SIGLA: 'ISS' },
    { NOME: 'Imposto de Renda Retido na Fonte (IRRF)', SIGLA: 'IRRF' },
    { NOME: 'Contribuições sociais retidas (CSRF: PIS, COFINS e CSLL)', SIGLA: 'CSRF' },
    { NOME: 'Contribuição para o PIS/Pasep (PIS)', SIGLA: 'PIS' },
    { NOME: 'Contribuição para o Financiamento da Seguridade Social (COFINS)', SIGLA: 'COFINS' },
    { NOME: 'Contribuição Social sobre o Lucro Líquido (CSLL)', SIGLA: 'CSLL' }
  ].map(function (i) { return Object.assign({}, base, i); });
  inserirLote_('IMPOSTOS', lista, 'instalacao', true);
  return lista.length;
}

function semearAdmin_() {
  if (ler_('USUARIOS').length > 0) return { criado: false };
  const email = String(CFG.EMAIL_ADMIN || Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (!email) {
    throw new Error('Não descobri o seu e-mail do Google. Escreva-o em CFG.EMAIL_ADMIN, no começo do Code.gs, e rode instalar() de novo.');
  }
  const senha = gerarSenhaTemporaria_();
  const sal = novoSal_();
  inserirLote_('USUARIOS', [{
    NOME: 'Administrador', EMAIL: email, SENHA_HASH: hashSenha_(senha, sal), SAL: sal,
    PERFIL: 'ADMIN', TROCAR_SENHA: 'SIM'
  }], 'instalacao', true);
  return { criado: true, email: email, senha: senha };
}

/* ----------------------------------------------------------------------------
 *  USUÁRIO DE TESTE
 *  Rode criarUsuarioTeste() para ter um acesso de teste com todos os poderes (ADMIN).
 *  A senha é sorteada e aparece só uma vez. Rodar de novo gera outra senha.
 *  Antes de usar o sistema de verdade, rode inativarUsuarioTeste().
 * -------------------------------------------------------------------------- */
const EMAIL_TESTE = 'teste@igesdf.teste';

function criarUsuarioTeste() {
  let usuarios;
  try {
    usuarios = ler_('USUARIOS');
  } catch (e) {
    throw new Error('Rode instalar() primeiro.');
  }
  const senha = gerarSenhaTemporaria_();
  const sal = novoSal_();
  const hash = hashSenha_(senha, sal);
  const existente = usuarios.filter(function (u) { return u.EMAIL === EMAIL_TESTE; })[0];
  let situacao;
  if (existente) {
    alterar_('USUARIOS', existente.ID, {
      NOME: 'Usuário de Teste', PERFIL: 'ADMIN', SENHA_HASH: hash, SAL: sal, TROCAR_SENHA: 'SIM', STATUS: 'ATIVO'
    }, 'instalacao', 'REDEFINIR_SENHA');
    situacao = 'Usuário de teste já existia. Gerei uma senha nova e deixei o usuário ativo.';
  } else {
    inserir_('USUARIOS', {
      NOME: 'Usuário de Teste', EMAIL: EMAIL_TESTE, PERFIL: 'ADMIN',
      SENHA_HASH: hash, SAL: sal, TROCAR_SENHA: 'SIM'
    }, 'instalacao');
    situacao = 'Usuário de teste criado.';
  }
  log_('INFO', 'USUARIO_TESTE', situacao, 'instalacao');
  avisar_([
    situacao,
    '',
    'Usuário: ' + EMAIL_TESTE,
    'Senha temporária: ' + senha,
    'Perfil: ADMIN (acessa tudo).',
    '',
    'Anote agora: esta senha não aparece de novo.',
    'O sistema pede a troca da senha no primeiro acesso.',
    'Antes de usar de verdade, rode inativarUsuarioTeste().'
  ].join('\n'));
  return { email: EMAIL_TESTE, senha: senha };
}

function inativarUsuarioTeste() {
  const existente = ler_('USUARIOS').filter(function (u) { return u.EMAIL === EMAIL_TESTE; })[0];
  if (!existente) { avisar_('Não existe usuário de teste.'); return; }
  if (existente.STATUS === 'INATIVO') { avisar_('O usuário de teste já estava inativo.'); return; }
  inativar_('USUARIOS', existente.ID, 'instalacao');
  log_('INFO', 'USUARIO_TESTE', 'Usuário de teste inativado.', 'instalacao');
  avisar_('Usuário de teste inativado. Ele não entra mais no sistema.');
}

function instalar() {
  const ss = obterOuCriarPlanilha_();
  const criadas = [];
  Object.keys(TABELAS).forEach(function (nome) {
    let aba = ss.getSheetByName(nome);
    if (!aba) { aba = ss.insertSheet(nome); criadas.push(nome); }
    prepararAba_(aba, TABELAS[nome]);
  });
  removerAbaPadrao_(ss);
  segredo_(); // cria a chave que assina os logins (fica guardada fora da planilha)
  Object.keys(TABELAS).forEach(function (t) { invalidarCache_(t); });

  const impostos = semearImpostos_();
  const admin = semearAdmin_();
  log_('INFO', 'INSTALAR', 'Abas criadas: ' + (criadas.join(', ') || 'nenhuma') + '. Impostos: ' + impostos + '.', 'instalacao');

  const linhas = [];
  linhas.push('INSTALAÇÃO CONCLUÍDA (' + CFG.VERSAO + ')');
  linhas.push('Abas criadas agora: ' + criadas.length + ' de ' + Object.keys(TABELAS).length + '.');
  if (impostos) linhas.push('Impostos cadastrados: INSS, ISS, IRRF, CSRF, PIS, COFINS e CSLL (alíquotas ficam em cada fornecedor).');
  if (admin.criado) {
    linhas.push('');
    linhas.push('PRIMEIRO ACESSO (anote agora; esta senha não aparece de novo):');
    linhas.push('Usuário: ' + admin.email);
    linhas.push('Senha temporária: ' + admin.senha);
    linhas.push('O sistema vai pedir a troca da senha no primeiro acesso.');
  }
  if (!criadas.length && !impostos && !admin.criado) linhas.push('Nada a fazer: tudo já estava instalado.');
  if (ss.getUrl) linhas.push('Planilha: ' + ss.getUrl());
  const texto = linhas.join('\n');
  avisar_(texto);
  return texto;
}


/* ============================================================================
 * 8. DIAGNÓSTICO E MENU (a seção 7, importação da base antiga, saiu deste arquivo)
 * ========================================================================== */

function diagnostico() {
  planilha_();
  const linhas = ['DIAGNÓSTICO (' + CFG.VERSAO + ')', ''];
  let problemas = 0;

  Object.keys(TABELAS).forEach(function (nome) {
    const regs = ler_(nome);
    const ativos = TABELAS[nome].mapa.STATUS ? regs.filter(function (r) { return r.STATUS === 'ATIVO'; }).length : regs.length;
    linhas.push(nome + ': ' + regs.length + ' registro(s)' + (TABELAS[nome].mapa.STATUS ? ', ' + ativos + ' ativo(s)' : ''));
  });

  // Vínculos quebrados
  const idsPorTabela = {};
  Object.keys(TABELAS).forEach(function (nome) {
    TABELAS[nome].colunas.filter(function (c) { return c.ref; }).forEach(function (c) {
      if (!idsPorTabela[c.ref]) idsPorTabela[c.ref] = idsDe_(c.ref);
      const orfaos = ler_(nome).filter(function (r) { return r[c.n] && !idsPorTabela[c.ref][r[c.n]]; });
      if (orfaos.length) {
        problemas++;
        linhas.push('PROBLEMA: ' + orfaos.length + ' linha(s) de ' + nome + ' com ' + c.n + ' que não existe em ' + c.ref + '.');
      }
    });
  });

  // Repetições onde não pode repetir
  Object.keys(TABELAS).forEach(function (nome) {
    (TABELAS[nome].unicos || []).forEach(function (campos) {
      const vistos = {};
      ler_(nome).forEach(function (r) {
        const k = campos.map(function (c) { return String(r[c]).toLowerCase(); }).join('|');
        if (vistos[k]) { problemas++; linhas.push('PROBLEMA: ' + nome + ' repete ' + campos.join('+') + ': ' + r[campos[0]]); }
        vistos[k] = true;
      });
    });
  });

  // Regras ativas incompletas
  const incompletas = ler_('FORNECEDOR_SERVICOS').filter(function (r) {
    return r.STATUS === 'ATIVO' && (!r.SERVICO_ID || !r.OFICINA_ID);
  });
  if (incompletas.length) {
    problemas++;
    linhas.push('PROBLEMA: ' + incompletas.length + ' regra(s) ativa(s) sem serviço ou sem oficina.');
  }
  const pendentes = ler_('FORNECEDOR_SERVICOS').filter(function (r) { return r.PENDENCIA; }).length;
  if (pendentes) linhas.push('Atenção: ' + pendentes + ' regra(s) com pendência (coluna PENDENCIA em FORNECEDOR_SERVICOS).');

  const oficinasSemNome = ler_('OFICINAS').filter(function (r) { return r.NOME === 'A DEFINIR'; }).length;
  if (oficinasSemNome) linhas.push('Atenção: ' + oficinasSemNome + ' oficina(s) ainda com o nome "A DEFINIR".');

  const admins = ler_('USUARIOS').filter(function (u) { return u.PERFIL === 'ADMIN' && u.STATUS === 'ATIVO'; }).length;
  if (!admins) { problemas++; linhas.push('PROBLEMA: não há administrador ativo.'); }

  const t0 = new Date().getTime();
  hashSenha_('teste', 'sal');
  linhas.push('');
  linhas.push('Tempo de 1 conferência de senha: ' + (new Date().getTime() - t0) + ' ms.');
  try {
    const url = ScriptApp.getService().getUrl();
    linhas.push(url ? 'Endereço da API: ' + url : 'API ainda não publicada (Implantar > Nova implantação > Aplicativo da Web).');
  } catch (e) {
    linhas.push('API: não consegui consultar o endereço de publicação.');
  }
  linhas.push(problemas ? 'RESULTADO: ' + problemas + ' problema(s) encontrado(s).' : 'RESULTADO: nenhum problema encontrado.');

  const texto = linhas.join('\n');
  avisar_(texto);
  return texto;
}

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('Sistema NF')
      .addItem('1. Instalar ou verificar abas', 'instalar')
      .addItem('2. Diagnóstico', 'diagnostico')
      .addItem('Limpar cache (depois de editar a planilha à mão)', 'limparCache')
      .addSeparator()
      .addItem('Criar usuário de teste', 'criarUsuarioTeste')
      .addItem('Inativar usuário de teste', 'inativarUsuarioTeste')
      .addToUi();
  } catch (e) {
    // Fora de uma planilha aberta, não há menu para criar.
  }
}


/* ============================================================================
 * 9. SESSÃO E LOGIN
 * ----------------------------------------------------------------------------
 *  Como funciona o login:
 *   1. A pessoa envia e-mail e senha. Se estiverem certos, o sistema devolve um
 *      "token": um código assinado com a chave secreta do sistema.
 *   2. A tela guarda o token e o envia em todo pedido seguinte.
 *   3. O token vale CFG.SESSAO_HORAS horas e deixa de valer se a pessoa sair,
 *      trocar a senha, for inativada ou tiver a senha redefinida.
 *   4. Depois de CFG.MAX_TENTATIVAS senhas erradas, aquele e-mail fica bloqueado
 *      por CFG.BLOQUEIO_MINUTOS minutos.
 * ========================================================================== */

// Quanto maior o número, mais poder. Cada ação diz qual é o perfil mínimo.
const NIVEL_PERFIL = { CONSULTA: 1, OPERADOR: 2, GESTOR: 3, ADMIN: 4 };

// Cria um erro "de negócio": a mensagem pode ser mostrada para a pessoa.
function negocio_(mensagem, codigo) {
  const e = new Error(mensagem);
  e.codigo = codigo || 'VALIDACAO';
  return e;
}

function iguais_(a, b) {
  a = String(a);
  b = String(b);
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

// Chave secreta que assina os tokens. Fica nas propriedades do script, nunca na planilha.
function segredo_() {
  let s = propriedade_('SEGREDO_TOKEN');
  if (!s) {
    s = (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    gravarPropriedade_('SEGREDO_TOKEN', s);
  }
  return s;
}

function assinar_(corpo) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(corpo, segredo_()));
}

function agoraSegundos_() {
  return Math.floor(new Date().getTime() / 1000);
}

function criarToken_(usuario) {
  const carga = {
    u: usuario.ID,
    e: agoraSegundos_() + Math.round(CFG.SESSAO_HORAS * 3600),
    j: novoSal_().substring(0, 12),
    h: String(usuario.SENHA_HASH).substring(0, 10)   // muda quando a senha muda
  };
  const corpo = Utilities.base64EncodeWebSafe(JSON.stringify(carga));
  return { token: corpo + '.' + assinar_(corpo), expiraEm: carga.e };
}

function revogarToken_(carga) {
  const restante = Math.max(60, Math.min(21600, carga.e - agoraSegundos_()));
  CacheService.getScriptCache().put('rev:' + carga.j, '1', restante);
}

// Confere o token e devolve { usuario, carga }. Se algo estiver errado, dá erro NAO_AUTENTICADO.
function autenticar_(token) {
  const invalido = function () { return negocio_('Sessão inválida ou expirada. Entre novamente.', 'NAO_AUTENTICADO'); };
  if (typeof token !== 'string' || token.length < 20 || token.length > 1000) throw invalido();
  if (_memoAuth[token]) return _memoAuth[token];   // já conferido neste mesmo pedido (consultas em lote)
  const partes = token.split('.');
  if (partes.length !== 2) throw invalido();
  if (!iguais_(assinar_(partes[0]), partes[1])) throw invalido();
  let carga;
  try {
    carga = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(partes[0])).getDataAsString());
  } catch (e) {
    throw invalido();
  }
  if (!carga || typeof carga.e !== 'number' || carga.e < agoraSegundos_()) throw invalido();
  if (CacheService.getScriptCache().get('rev:' + carga.j)) throw invalido();
  const usuario = obter_('USUARIOS', String(carga.u));
  if (!usuario || usuario.STATUS !== 'ATIVO') throw invalido();
  if (String(usuario.SENHA_HASH).substring(0, 10) !== carga.h) throw invalido();
  _memoAuth[token] = { usuario: usuario, carga: carga };
  return _memoAuth[token];
}

// ---------- bloqueio por tentativas ----------

function chaveTentativas_(email) {
  return 'tent:' + bytesParaHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email)).substring(0, 32);
}

function tentativas_(email) {
  return Number(CacheService.getScriptCache().get(chaveTentativas_(email)) || 0);
}

function registrarFalha_(email) {
  const n = tentativas_(email) + 1;
  CacheService.getScriptCache().put(chaveTentativas_(email), String(n), CFG.BLOQUEIO_MINUTOS * 60);
  return n;
}

function limparTentativas_(email) {
  CacheService.getScriptCache().remove(chaveTentativas_(email));
}

function exigirSemBloqueio_(email) {
  if (tentativas_(email) >= CFG.MAX_TENTATIVAS) {
    throw negocio_('Muitas tentativas. Aguarde ' + CFG.BLOQUEIO_MINUTOS + ' minutos e tente de novo.', 'BLOQUEADO');
  }
}

// ---------- regras de senha e de usuário ----------

function validarNovaSenha_(nova, email, atual) {
  if (nova.length < CFG.SENHA_MINIMA) throw negocio_('A nova senha deve ter pelo menos ' + CFG.SENHA_MINIMA + ' caracteres.');
  if (nova.length > 100) throw negocio_('A nova senha deve ter no máximo 100 caracteres.');
  if (nova.toLowerCase() === String(email).toLowerCase()) throw negocio_('A nova senha não pode ser igual ao e-mail.');
  if (nova === atual) throw negocio_('A nova senha deve ser diferente da atual.');
  if (!/[A-Za-z]/.test(nova) || !/\d/.test(nova)) throw negocio_('Use letras e números na nova senha.');
}

function emailValido_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;
}

// Dados do usuário que podem ir para a tela (nunca a senha, o hash nem o sal).
function usuarioPublico_(u) {
  return {
    ID: u.ID, NOME: u.NOME, EMAIL: u.EMAIL, PERFIL: u.PERFIL, STATUS: u.STATUS,
    TROCAR_SENHA: u.TROCAR_SENHA, ULTIMO_ACESSO: u.ULTIMO_ACESSO
  };
}

function registrarAcesso_(usuario) {
  const coluna = def_('USUARIOS').colunas.map(function (c) { return c.n; }).indexOf('ULTIMO_ACESSO') + 1;
  aba_('USUARIOS').getRange(usuario._linha, coluna).setValue(agora_());
  invalidarCache_('USUARIOS');
}

// Troca a senha guardada no jeito antigo (1000 voltas) pelo jeito novo, sem a pessoa perceber.
function modernizarSenha_(usuario, senha) {
  const coluna = def_('USUARIOS').colunas.map(function (c) { return c.n; }).indexOf('SENHA_HASH') + 1;
  const novo = hashSenha_(senha, usuario.SAL);
  aba_('USUARIOS').getRange(usuario._linha, coluna).setValue(novo);
  invalidarCache_('USUARIOS');
  usuario.SENHA_HASH = novo;
}

function contarAdminsAtivos_() {
  return ler_('USUARIOS').filter(function (u) { return u.PERFIL === 'ADMIN' && u.STATUS === 'ATIVO'; }).length;
}


/* ============================================================================
 * 10. PORTA DE ENTRADA (API) PARA O HTML
 * ----------------------------------------------------------------------------
 *  O HTML (hospedado no GitHub Pages) envia um pedido assim:
 *
 *    fetch(URL_DO_APLICATIVO_DA_WEB, {
 *      method: 'POST',
 *      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // não mude: evita bloqueio do navegador
 *      body: JSON.stringify({ acao: 'entrar', dados: { email: '...', senha: '...' } })
 *    }).then(r => r.json())
 *
 *  Pedidos depois do login levam também  token: '...'.
 *  A resposta é sempre:  { ok: true, dados: ... }  ou  { ok: false, erro: 'texto', codigo: '...' }
 *  Códigos de erro: VALIDACAO, CREDENCIAIS, BLOQUEADO, NAO_AUTENTICADO, TROCAR_SENHA, SEM_PERMISSAO, INTERNO.
 *
 *  SEGURANÇA: só as ações listadas em ACOES existem para o mundo de fora.
 *  Cada ação diz se é pública, qual o perfil mínimo e se vale com senha temporária.
 * ========================================================================== */

const ACOES = {
  'ping':                     { publico: true, fn: acaoPing_ },
  'entrar':                   { login: true, publico: true, fn: acaoEntrar_ },
  'sair':                     { login: true, fn: acaoSair_, senhaPendente: true },
  'eu':                       { login: true, fn: acaoEu_, senhaPendente: true },
  'trocarSenha':              { login: true, fn: acaoTrocarSenha_, senhaPendente: true },
  'usuarios.listar':          { login: true, minimo: 'ADMIN', fn: acaoUsuariosListar_ },
  'uso.resumo':               { login: true, minimo: 'ADMIN', fn: acaoUsoResumo_ },
  'usuarios.criar':           { login: true, minimo: 'ADMIN', fn: acaoUsuariosCriar_ },
  'usuarios.atualizar':       { login: true, minimo: 'ADMIN', fn: acaoUsuariosAtualizar_ },
  'usuarios.inativar':        { login: true, minimo: 'ADMIN', fn: acaoUsuariosInativar_ },
  'usuarios.reativar':        { login: true, minimo: 'ADMIN', fn: acaoUsuariosReativar_ },
  'usuarios.redefinirSenha':  { login: true, minimo: 'ADMIN', fn: acaoUsuariosRedefinirSenha_ },
  // Cadastros da Manutenção (Etapa 4). Ler: qualquer perfil. Gravar: GESTOR ou ADMIN (vale quando o login voltar).
  'cadastros.listar':         { minimo: 'CONSULTA', fn: acaoCadastrosListar_ },
  'cadastros.criar':          { minimo: 'GESTOR', fn: acaoCadastrosCriar_ },
  'cadastros.atualizar':      { minimo: 'GESTOR', fn: acaoCadastrosAtualizar_ },
  'cadastros.inativar':       { minimo: 'GESTOR', fn: acaoCadastrosInativar_ },
  'cadastros.reativar':       { minimo: 'GESTOR', fn: acaoCadastrosReativar_ },
  // Tributação por fornecedor (Etapa 5)
  'tributacao.listar':        { minimo: 'CONSULTA', fn: acaoTributacaoListar_ },
  'tributacao.resumo':        { minimo: 'CONSULTA', fn: acaoTributacaoResumo_ },
  // Notas fiscais (Etapa 6)
  'notas.listar':             { minimo: 'CONSULTA', fn: acaoNotasListar_ },
  'notas.obter':              { minimo: 'CONSULTA', fn: acaoNotasObter_ },
  'notas.calcular':           { minimo: 'CONSULTA', fn: acaoNotasCalcular_ },
  'notas.criar':              { minimo: 'OPERADOR', fn: acaoNotasCriar_ },
  'notas.atualizar':          { minimo: 'OPERADOR', fn: acaoNotasAtualizar_ },
  'notas.situacao':           { minimo: 'OPERADOR', fn: acaoNotasSituacao_ },
  'notas.inativar':           { minimo: 'OPERADOR', fn: acaoNotasInativar_ },
  'notas.reativar':           { minimo: 'OPERADOR', fn: acaoNotasReativar_ },
  'notas.mv':                 { minimo: 'CONSULTA', fn: acaoNotasMv_ },
  // Diário: distribuição diária dos processos entre os colaboradores
  'avisos.meus':              { minimo: 'CONSULTA', fn: acaoAvisosMeus_ },
  'avisos.visto':             { minimo: 'CONSULTA', fn: acaoAvisosVisto_ },
  'diario.listar':            { minimo: 'CONSULTA', fn: acaoDiarioListar_ },
  'diario.cargas':            { minimo: 'CONSULTA', fn: acaoDiarioCargas_ },
  'diario.criar':             { minimo: 'OPERADOR', fn: acaoDiarioCriar_ },
  'diario.atualizar':         { minimo: 'OPERADOR', fn: acaoDiarioAtualizar_ },
  'diario.situacao':          { minimo: 'OPERADOR', fn: acaoDiarioSituacao_ },
  'diario.inativar':          { minimo: 'OPERADOR', fn: acaoDiarioInativar_ },
  'diario.reativar':          { minimo: 'OPERADOR', fn: acaoDiarioReativar_ },
  // Importação por planilha: só o administrador (conferir não grava nada; gravar só grava se a conferência não achou erro)
  'importacao.modelo':        { minimo: 'ADMIN', fn: acaoImportacaoModelo_ },
  'importacao.conferir':      { minimo: 'ADMIN', fn: acaoImportacaoConferir_ },
  'importacao.gravar':        { minimo: 'ADMIN', fn: acaoImportacaoGravar_ }
};

function respostaErro_(e, acao) {
  if (e && e.name === 'Error') {
    return { ok: false, erro: e.message, codigo: e.codigo || 'VALIDACAO' };
  }
  // Erro inesperado: guarda o detalhe nos LOGS e mostra uma mensagem simples para a pessoa.
  log_('ERRO', 'ERRO_INTERNO', String(acao) + ': ' + (e && e.message ? e.message : e), 'sistema');
  return { ok: false, erro: 'Erro interno. Tente de novo e, se continuar, avise o administrador.', codigo: 'INTERNO' };
}

// Consultas: não gravam nada. Só elas podem ir em lote ou "de carona" em uma gravação.
const SO_CONSULTA = /^(eu|[a-z]+\.(listar|obter|calcular|cargas|resumo|mv|modelo|meus))$/;

// Atende várias consultas de uma vez. Cada uma passa pelas mesmas conferências (login e perfil).
function consultas_(lista, token) {
  return lista.slice(0, CFG.MAX_LOTE).map(function (p) {
    const acao = String((p && p.acao) || '');
    if (!SO_CONSULTA.test(acao)) return { ok: false, erro: 'Só consultas podem ir juntas.', codigo: 'VALIDACAO' };
    return processarUm_({ acao: acao, dados: p.dados, token: token });
  });
}

/*  Recebe o pedido já em formato de objeto e devolve a resposta. (Separada de doPost para ser testável.)
 *  Para a tela fazer menos viagens ao Google (cada viagem custa mais de 1 segundo):
 *   - acao "lote": dados.pedidos é uma lista de consultas; a resposta traz uma lista, na mesma ordem.
 *   - "depois": lista de consultas que rodam logo após uma gravação que deu certo. A tela já recebe
 *     as listas atualizadas na mesma viagem.
 */
function processar_(pedido) {
  if (!_pedidos) { _memo = {}; _memoAuth = {}; _versoes = null; _brutos = {}; _props = null; _abas = {}; }   // cada pedido da tela começa do zero
  const inicio = new Date().getTime();
  _pedidos++;
  try {
    let resposta;
    if (pedido && typeof pedido === 'object' && pedido.acao === 'lote') {
      const lista = pedido.dados && Array.isArray(pedido.dados.pedidos) ? pedido.dados.pedidos : null;
      if (!lista || !lista.length) return { ok: false, erro: 'Pedido inválido.', codigo: 'VALIDACAO' };
      resposta = { ok: true, dados: consultas_(lista, pedido.token) };
    } else {
      resposta = processarUm_(pedido);
      if (resposta.ok && pedido && Array.isArray(pedido.depois) && pedido.depois.length) {
        const token = resposta.dados && resposta.dados.token ? resposta.dados.token : pedido.token;
        resposta.depois = consultas_(pedido.depois, token);
      }
    }
    resposta.ms = new Date().getTime() - inicio;   // quanto tempo o Google gastou trabalhando (a tela mostra em "Velocidade")
    registrarUso_(pedido && typeof pedido === 'object' ? pedido.acao : '?', resposta.ms, resposta.ok !== false);
    return resposta;
  } finally {
    _pedidos--;
    if (!_pedidos) descarregarLogs_();
  }
}

/* ---------- painel de uso: quanto tempo o sistema trabalha por dia ----------
 * Cada pedido soma o seu tempo num contador do dia (uma propriedade do script por dia, guardada por 31 dias).
 * É uma conta aproximada: pedidos no mesmo instante podem perder uma parcela. Serve para acompanhar a tendência.
 */
const USO_DIAS = 31;

function registrarUso_(acao, ms, ok) {
  try {
    const dia = Utilities.formatDate(new Date(), CFG.FUSO, 'yyyy-MM-dd');
    const chave = 'USO:' + dia;
    let u = {};
    const bruto = propriedade_(chave);
    if (bruto) { try { u = JSON.parse(bruto); } catch (e) { u = {}; } }
    u.p = (u.p || 0) + 1;
    u.ms = (u.ms || 0) + ms;
    u.max = Math.max(u.max || 0, ms);
    if (!ok) u.e = (u.e || 0) + 1;
    u.a = u.a || {};
    const nome = String(acao || '?').substring(0, 40);
    const par = u.a[nome] || [0, 0];
    par[0] += 1; par[1] += ms;
    u.a[nome] = par;
    gravarPropriedade_(chave, JSON.stringify(u));
    if (u.p === 1) {   // primeiro pedido do dia: apaga os dias antigos
      const antigos = Object.keys(_props).filter(function (k) { return k.indexOf('USO:') === 0; }).sort().reverse().slice(USO_DIAS);
      antigos.forEach(function (k) { props_().deleteProperty(k); delete _props[k]; });
    }
  } catch (e) { /* o painel de uso nunca pode atrapalhar o sistema */ }
}

function acaoUsoResumo_() {
  propriedade_('USO:');   // garante que as propriedades foram lidas
  const dias = Object.keys(_props).filter(function (k) { return k.indexOf('USO:') === 0; }).sort().reverse().slice(0, USO_DIAS).map(function (k) {
    let u = {};
    try { u = JSON.parse(_props[k]); } catch (e) { u = {}; }
    const acoes = Object.keys(u.a || {}).map(function (n) { return { acao: n, pedidos: u.a[n][0], segundos: Math.round(u.a[n][1]) / 1000 }; })
      .sort(function (a, b) { return b.segundos - a.segundos; }).slice(0, 6);
    return { data: k.substring(4), pedidos: u.p || 0, segundos: Math.round(u.ms || 0) / 1000, maiorSegundos: Math.round(u.max || 0) / 1000, erros: u.e || 0, acoes: acoes };
  });
  return { dias: dias, referenciaMin: 90 };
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
    if (!CFG.EXIGIR_LOGIN) {
      // Login desligado: as ações do login (entrar, trocar senha, usuários) ficam bloqueadas
      // e as demais rodam como "sem-login". Nenhum token é lido.
      if (def.login) throw negocio_('O login está desligado por enquanto.');
      ctx = { usuario: { ID: '', EMAIL: 'sem-login', NOME: 'Sem login', PERFIL: 'ADMIN', TROCAR_SENHA: 'NAO', STATUS: 'ATIVO' } };
    } else if (!def.publico) {
      if (!_versoes) precarregar_();   // todas as abas do cache em 2 chamadas (em vez de 2 por aba)
      ctx = autenticar_(pedido.token);
      if (ctx.usuario.TROCAR_SENHA === 'SIM' && !def.senhaPendente) {
        throw negocio_('Troque a senha temporária antes de continuar.', 'TROCAR_SENHA');
      }
      if (def.minimo && NIVEL_PERFIL[ctx.usuario.PERFIL] < NIVEL_PERFIL[def.minimo]) {
        log_('AVISO', 'SEM_PERMISSAO', acao, ctx.usuario.EMAIL);
        throw negocio_('Você não tem permissão para esta ação.', 'SEM_PERMISSAO');
      }
    }
    // Consultas e o login não trancam a planilha. Toda gravação roda inteira com UMA trava só:
    // assim duas pessoas nunca gravam "uma por cima da outra" e a planilha é lida uma vez só.
    if (SO_CONSULTA.test(acao) || def.publico) { return { ok: true, dados: def.fn(ctx, dados) }; }
    return { ok: true, dados: comTrava_(function () { precarregar_(); return def.fn(ctx, dados); }) };
  } catch (e) {
    return respostaErro_(e, acao);
  }
}

function saidaJson_(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

// Endereço aberto no navegador: só mostra que o sistema está no ar. Não entrega dados.
function doGet(e) {
  return saidaJson_({ ok: true, dados: { sistema: CFG.NOME_SISTEMA, versao: CFG.VERSAO } });
}

function doPost(e) {
  let pedido;
  try {
    const bruto = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
    if (bruto.length > IMP.MAX_PEDIDO) return saidaJson_({ ok: false, erro: 'Pedido grande demais.', codigo: 'VALIDACAO' });
    pedido = JSON.parse(bruto);
    // Só a importação por planilha pode mandar pedidos grandes.
    if (bruto.length > CFG.MAX_PEDIDO && !(pedido && typeof pedido === 'object' && /^importacao\.(conferir|gravar)$/.test(String(pedido.acao)))) {
      return saidaJson_({ ok: false, erro: 'Pedido grande demais.', codigo: 'VALIDACAO' });
    }
  } catch (err) {
    return saidaJson_({ ok: false, erro: 'Pedido inválido.', codigo: 'VALIDACAO' });
  }
  return saidaJson_(processar_(pedido));
}


/* ============================================================================
 * 11. AÇÕES: LOGIN, SENHA E USUÁRIOS
 *  Cada ação recebe (ctx, dados). ctx.usuario é quem está logado.
 * ========================================================================== */

function acaoPing_() {
  return { sistema: CFG.NOME_SISTEMA, versao: CFG.VERSAO };
}

function acaoEntrar_(ctx, dados) {
  const email = String(dados.email || '').trim().toLowerCase();
  const senha = String(dados.senha || '');
  if (!email || !senha || email.length > 200 || senha.length > 200) throw negocio_('Informe o e-mail e a senha.');
  exigirSemBloqueio_(email);

  const usuario = ler_('USUARIOS').filter(function (u) { return String(u.EMAIL).toLowerCase() === email; })[0];
  let correta = false;
  if (usuario && usuario.STATUS === 'ATIVO') {
    correta = conferirSenha_(senha, usuario.SAL, usuario.SENHA_HASH);
  } else {
    hashSenha_(senha, 'sal-ficticio'); // gasta o mesmo tempo, para não revelar se o e-mail existe
  }
  if (!correta) {
    registrarFalha_(email);
    if (usuario) log_('AVISO', 'LOGIN_FALHA', 'Senha incorreta ou usuário inativo', usuario.EMAIL);
    throw negocio_('E-mail ou senha incorretos.', 'CREDENCIAIS');
  }

  limparTentativas_(email);
  if (hashAntigo_(usuario.SENHA_HASH)) modernizarSenha_(usuario, senha);
  registrarAcesso_(usuario);
  log_('INFO', 'LOGIN', 'Login realizado', usuario.EMAIL);
  const sessao = criarToken_(usuario);
  return {
    token: sessao.token, expiraEm: sessao.expiraEm,
    trocarSenha: usuario.TROCAR_SENHA === 'SIM',
    usuario: usuarioPublico_(usuario),
    versao: CFG.VERSAO
  };
}

function acaoSair_(ctx) {
  revogarToken_(ctx.carga);
  log_('INFO', 'LOGOUT', 'Saída realizada', ctx.usuario.EMAIL);
  return { saiu: true };
}

function acaoEu_(ctx) {
  return { usuario: usuarioPublico_(ctx.usuario), trocarSenha: ctx.usuario.TROCAR_SENHA === 'SIM', versao: CFG.VERSAO };
}

function acaoTrocarSenha_(ctx, dados) {
  const u = ctx.usuario;
  const atual = String(dados.senhaAtual || '');
  const nova = String(dados.novaSenha || '');
  exigirSemBloqueio_(String(u.EMAIL).toLowerCase());
  if (!conferirSenha_(atual, u.SAL, u.SENHA_HASH)) {
    registrarFalha_(String(u.EMAIL).toLowerCase());
    throw negocio_('A senha atual está incorreta.', 'CREDENCIAIS');
  }
  validarNovaSenha_(nova, u.EMAIL, atual);

  const sal = novoSal_();
  const atualizado = alterar_('USUARIOS', u.ID, {
    SENHA_HASH: hashSenha_(nova, sal), SAL: sal, TROCAR_SENHA: 'NAO'
  }, u.EMAIL, 'TROCAR_SENHA');
  limparTentativas_(String(u.EMAIL).toLowerCase());
  revogarToken_(ctx.carga);
  log_('INFO', 'TROCAR_SENHA', 'Senha alterada', u.EMAIL);
  const sessao = criarToken_(atualizado);
  return { token: sessao.token, expiraEm: sessao.expiraEm, trocarSenha: false, usuario: usuarioPublico_(atualizado), versao: CFG.VERSAO };
}

function acaoUsuariosListar_() {
  return { usuarios: ler_('USUARIOS').map(usuarioPublico_) };
}

function acaoUsuariosCriar_(ctx, d) {
  const email = String(d.EMAIL || '').trim().toLowerCase();
  if (!emailValido_(email)) throw negocio_('E-mail inválido.');
  const senha = gerarSenhaTemporaria_();
  const sal = novoSal_();
  const novo = inserir_('USUARIOS', {
    NOME: d.NOME, EMAIL: email, PERFIL: d.PERFIL,
    SENHA_HASH: hashSenha_(senha, sal), SAL: sal, TROCAR_SENHA: 'SIM'
  }, ctx.usuario.EMAIL);
  log_('INFO', 'USUARIO_CRIADO', novo.EMAIL + ' (' + novo.PERFIL + ')', ctx.usuario.EMAIL);
  return { usuario: usuarioPublico_(novo), senhaTemporaria: senha };
}

function acaoUsuariosAtualizar_(ctx, d) {
  const alvo = obter_('USUARIOS', String(d.ID || ''));
  if (!alvo) throw negocio_('Usuário não encontrado.');
  const mudancas = {};
  ['NOME', 'EMAIL', 'PERFIL'].forEach(function (k) {
    if (d[k] !== undefined) mudancas[k] = k === 'EMAIL' ? String(d[k]).trim().toLowerCase() : d[k];
  });
  if (mudancas.EMAIL !== undefined && !emailValido_(mudancas.EMAIL)) throw negocio_('E-mail inválido.');
  if (mudancas.PERFIL !== undefined) {
    const novoPerfil = normalizar_(def_('USUARIOS').mapa.PERFIL, mudancas.PERFIL);
    if (novoPerfil && novoPerfil !== alvo.PERFIL) {
      if (alvo.ID === ctx.usuario.ID) throw negocio_('Você não pode alterar o seu próprio perfil.');
      if (alvo.PERFIL === 'ADMIN' && alvo.STATUS === 'ATIVO' && contarAdminsAtivos_() <= 1) {
        throw negocio_('Precisa existir pelo menos um administrador ativo.');
      }
    }
  }
  const novo = atualizar_('USUARIOS', alvo.ID, mudancas, ctx.usuario.EMAIL);
  log_('INFO', 'USUARIO_ALTERADO', novo.EMAIL, ctx.usuario.EMAIL);
  return { usuario: usuarioPublico_(novo) };
}

function acaoUsuariosInativar_(ctx, d) {
  const alvo = obter_('USUARIOS', String(d.ID || ''));
  if (!alvo) throw negocio_('Usuário não encontrado.');
  if (alvo.ID === ctx.usuario.ID) throw negocio_('Você não pode inativar a sua própria conta.');
  if (alvo.PERFIL === 'ADMIN' && alvo.STATUS === 'ATIVO' && contarAdminsAtivos_() <= 1) {
    throw negocio_('Precisa existir pelo menos um administrador ativo.');
  }
  const novo = inativar_('USUARIOS', alvo.ID, ctx.usuario.EMAIL);
  log_('INFO', 'USUARIO_INATIVADO', novo.EMAIL, ctx.usuario.EMAIL);
  return { usuario: usuarioPublico_(novo) };
}

function acaoUsuariosReativar_(ctx, d) {
  const alvo = obter_('USUARIOS', String(d.ID || ''));
  if (!alvo) throw negocio_('Usuário não encontrado.');
  const novo = reativar_('USUARIOS', alvo.ID, ctx.usuario.EMAIL);
  log_('INFO', 'USUARIO_REATIVADO', novo.EMAIL, ctx.usuario.EMAIL);
  return { usuario: usuarioPublico_(novo) };
}

function acaoUsuariosRedefinirSenha_(ctx, d) {
  const alvo = obter_('USUARIOS', String(d.ID || ''));
  if (!alvo) throw negocio_('Usuário não encontrado.');
  if (alvo.ID === ctx.usuario.ID) throw negocio_('Para trocar a sua própria senha, use a opção "Trocar senha".');
  const senha = gerarSenhaTemporaria_();
  const sal = novoSal_();
  const novo = alterar_('USUARIOS', alvo.ID, {
    SENHA_HASH: hashSenha_(senha, sal), SAL: sal, TROCAR_SENHA: 'SIM'
  }, ctx.usuario.EMAIL, 'REDEFINIR_SENHA');
  limparTentativas_(String(novo.EMAIL).toLowerCase());
  log_('INFO', 'SENHA_REDEFINIDA', novo.EMAIL, ctx.usuario.EMAIL);
  return { usuario: usuarioPublico_(novo), senhaTemporaria: senha };
}


/* ============================================================================
 * 12. CADASTROS DA MANUTENÇÃO (Etapa 4)
 * ----------------------------------------------------------------------------
 *  Um único conjunto de ações serve os 6 cadastros: fornecedores, impostos,
 *  serviços, oficinas, centros de custo e contratos.
 *  Para criar um cadastro novo, basta acrescentar uma entrada em CADASTROS.
 *  A tela do HTML se monta sozinha a partir da "definição" que esta seção envia.
 *
 *  Regras:
 *   - Nada é apagado. "Inativar" só tira o registro das listas de escolha.
 *   - Só os campos listados em "campos" podem ser gravados.
 *   - Valores guardados como no resto do sistema: alíquota em fração (0,0465 = 4,65%),
 *     data aaaa-mm-dd, SIM/NAO.
 * ========================================================================== */

const CADASTROS = {
  fornecedores: {
    tabela: 'FORNECEDORES', titulo: 'Fornecedores', singular: 'fornecedor',
    ordem: 'RAZAO_SOCIAL',
    lista: ['CNPJ', 'RAZAO_SOCIAL', 'COD_MV', 'CPRB', 'SIMPLES'],
    busca: ['CNPJ', 'RAZAO_SOCIAL', 'NOME_FANTASIA', 'COD_MV'],
    rotuloRef: function (r) { return r.CNPJ + ' — ' + r.RAZAO_SOCIAL; },
    campos: [
      { n: 'CNPJ', rotulo: 'CNPJ', ajuda: 'Pode digitar com ou sem pontos e barra. Se o CNPJ já estiver em outro cadastro, o sistema salva e mostra um alerta.' },
      { n: 'RAZAO_SOCIAL', rotulo: 'Razão social' },
      { n: 'NOME_FANTASIA', rotulo: 'Nome fantasia' },
      { n: 'COD_MV', rotulo: 'Código no MV', ajuda: 'Código do fornecedor no sistema MV.' },
      { n: 'ENDERECO', rotulo: 'Endereço' },
      { n: 'CONTATOS', rotulo: 'Contatos', ajuda: 'Telefone, e-mail e nome da pessoa de contato.' },
      { n: 'BANCO', rotulo: 'Banco' },
      { n: 'AGENCIA', rotulo: 'Agência' },
      { n: 'CONTA', rotulo: 'Conta' },
      { n: 'CPRB', rotulo: 'Contribuinte da CPRB?', padrao: 'NAO', ajuda: 'Contribuição previdenciária sobre a receita bruta. Se for Sim, a alíquota do INSS deste fornecedor é diferente: confira a tributação dele.' },
      { n: 'SIMPLES', rotulo: 'Optante pelo Simples Nacional?', padrao: 'NAO', ajuda: 'Se for Sim, ao registrar a nota o analista informa a alíquota do ISS e a base do ISS fica bloqueada (é o valor bruto).' }
    ]
  },
  colaboradores: {
    tabela: 'COLABORADORES', titulo: 'Colaboradores', singular: 'colaborador',
    ordem: 'NOME',
    lista: ['NOME', 'USUARIO_ID'],
    busca: ['NOME'],
    rotuloRef: function (r) { return r.NOME; },
    campos: [
      { n: 'NOME', rotulo: 'Nome', ajuda: 'Quem recebe os processos do Diário.' },
      { n: 'USUARIO_ID', rotulo: 'Usuário do sistema', ajuda: 'Opcional. O usuário escolhido recebe um aviso na tela quando um processo for para este colaborador. Cada usuário só pode ficar em um colaborador.' }
    ]
  },
  impostos: {
    tabela: 'IMPOSTOS', titulo: 'Impostos', singular: 'imposto',
    ordem: 'SIGLA',
    lista: ['SIGLA', 'NOME', 'ALIQUOTA_PADRAO', 'RETIDO'],
    busca: ['SIGLA', 'NOME'],
    rotuloRef: function (r) { return r.SIGLA + ' — ' + r.NOME; },
    campos: [
      { n: 'NOME', rotulo: 'Nome' },
      { n: 'SIGLA', rotulo: 'Sigla', ajuda: 'Exemplo: INSS, ISS, IRRF, CSRF.' },
      { n: 'ALIQUOTA_PADRAO', rotulo: 'Alíquota padrão (%)', ajuda: 'Opcional. A alíquota de cada fornecedor fica na tributação do fornecedor.' },
      { n: 'TIPO_CALCULO', rotulo: 'Tipo de cálculo', rotulos: { PERCENTUAL: 'Percentual sobre a base' } },
      { n: 'BASE_PADRAO', rotulo: 'Base de cálculo padrão', rotulos: { BRUTO: 'Valor bruto da nota', MANUAL: 'Valor informado à mão', CALCULADA: 'Valor calculado' } },
      { n: 'RETIDO', rotulo: 'O imposto é retido na nota?' }
    ]
  },
  servicos: {
    tabela: 'SERVICOS', titulo: 'Serviços', singular: 'serviço',
    ordem: 'DESCRICAO',
    lista: ['CODIGO', 'DESCRICAO', 'ALIQUOTA_IRRF', 'ALIQUOTA_INSS', 'ALIQUOTA_ISS', 'ALIQUOTA_CSRF'],
    busca: ['CODIGO', 'DESCRICAO', 'TIPO'],
    rotuloRef: function (r) { return r.CODIGO + ' — ' + r.DESCRICAO; },
    avisos: [{ campo: 'PENDENCIA', naoVazio: true, texto: 'Com pendência' }],
    campos: [
      { n: 'CODIGO', rotulo: 'Código' },
      { n: 'DESCRICAO', rotulo: 'Descrição' },
      { n: 'TIPO', rotulo: 'Tipo' },
      { n: 'ALIQUOTA_IRRF', rotulo: 'Alíquota do IRRF (%)', ajuda: 'Só para consulta. O cálculo da nota usa a tributação do fornecedor.' },
      { n: 'ALIQUOTA_INSS', rotulo: 'Alíquota do INSS (%)', ajuda: 'Só para consulta.' },
      { n: 'ALIQUOTA_ISS', rotulo: 'Alíquota do ISS (%)', ajuda: 'Só para consulta.' },
      { n: 'ALIQUOTA_CSRF', rotulo: 'Alíquota do CSRF (%)', ajuda: 'Só para consulta.' },
      { n: 'PENDENCIA', rotulo: 'Pendência', ajuda: 'Anotação sobre algo a revisar. Apague o texto quando resolver.' }
    ]
  },
  oficinas: {
    tabela: 'OFICINAS', titulo: 'Oficinas', singular: 'oficina',
    ordem: 'CODIGO',
    lista: ['CODIGO', 'NOME', 'DESCRICAO'],
    busca: ['CODIGO', 'NOME', 'DESCRICAO'],
    rotuloRef: function (r) { return r.CODIGO + ' — ' + r.NOME; },
    // "servicos" = todos os serviços da oficina; "servico" = o primeiro (só para a tela antiga, enquanto ela ainda estiver aberta)
    extraRef: function (r, aux) {
      aux.oficinas = aux.oficinas || mapaServicosDasOficinas_();
      const l = aux.oficinas[r.ID] || [];
      return { servicos: l, servico: l[0] || '' };
    },
    avisos: [{ campo: 'NOME', igual: 'A DEFINIR', texto: 'Falta o nome' }],
    campos: [
      { n: 'CODIGO', rotulo: 'Código' },
      { n: 'NOME', rotulo: 'Nome' },
      { n: 'DESCRICAO', rotulo: 'Descrição' }
    ]
  },
  centros: {
    tabela: 'CENTROS_CUSTO', titulo: 'Centros de custo', singular: 'centro de custo',
    ordem: 'CODIGO',
    lista: ['CODIGO', 'DESCRICAO', 'CENTRO_PAI_ID'],
    busca: ['CODIGO', 'DESCRICAO'],
    rotuloRef: function (r) { return r.CODIGO + ' — ' + r.DESCRICAO; },
    campos: [
      { n: 'CODIGO', rotulo: 'Código' },
      { n: 'DESCRICAO', rotulo: 'Descrição' },
      { n: 'CENTRO_PAI_ID', rotulo: 'Fica dentro de', ajuda: 'Deixe em branco se for um centro de custo principal.' }
    ]
  },
  contratos: {
    tabela: 'CONTRATOS', titulo: 'Contratos', singular: 'contrato',
    ordem: 'NUMERO',
    lista: ['NUMERO', 'FORNECEDOR_ID', 'VIGENCIA_FIM', 'VALOR'],
    busca: ['NUMERO', 'OBJETO'],
    rotuloRef: function (r) { return r.NUMERO; },
    campos: [
      { n: 'NUMERO', rotulo: 'Número do contrato' },
      { n: 'FORNECEDOR_ID', rotulo: 'Fornecedor' },
      { n: 'OBJETO', rotulo: 'Objeto' },
      { n: 'VIGENCIA_INICIO', rotulo: 'Início da vigência' },
      { n: 'VIGENCIA_FIM', rotulo: 'Fim da vigência' },
      { n: 'VALOR', rotulo: 'Valor do contrato' }
    ]
  },

  etiquetas: {
    tabela: 'ETIQUETAS_SEI', titulo: 'Etiquetas do SEI', singular: 'etiqueta',
    ordem: 'NOME',
    lista: ['NOME', 'DESCRICAO'],
    busca: ['NOME', 'DESCRICAO'],
    rotuloRef: function (r) { return r.NOME; },
    campos: [
      { n: 'NOME', rotulo: 'Nome da etiqueta', ajuda: 'Escreva como aparece no SEI.' },
      { n: 'DESCRICAO', rotulo: 'O que significa', ajuda: 'Opcional. Explique em poucas palavras quando usar esta etiqueta.' }
    ]
  },

  tipos_processo: {
    tabela: 'TIPOS_PROCESSO', titulo: 'Tipos de processo', singular: 'tipo de processo',
    ordem: 'NOME', lista: ['NOME'], busca: ['NOME'],
    rotuloRef: function (r) { return r.NOME; },
    campos: [{ n: 'NOME', rotulo: 'Tipo de processo', ajuda: 'Exemplo: Gerencial, Comunicação.' }]
  },
  unidades_sei: {
    tabela: 'UNIDADES_SEI', titulo: 'Unidades do SEI', singular: 'unidade',
    ordem: 'NOME', lista: ['NOME', 'DESCRICAO'], busca: ['NOME', 'DESCRICAO'],
    rotuloRef: function (r) { return r.NOME; },
    campos: [
      { n: 'NOME', rotulo: 'Sigla da unidade', ajuda: 'Como aparece no SEI. Exemplo: NUCON.' },
      { n: 'DESCRICAO', rotulo: 'Nome por extenso', ajuda: 'Opcional.' }
    ]
  },
  fases_processo: {
    tabela: 'FASES_PROCESSO', titulo: 'Fases do Mapa', singular: 'fase',
    ordem: 'ORDEM', lista: ['NOME', 'GRUPO', 'ORDEM'], busca: ['NOME'],
    rotuloRef: function (r) { return r.NOME; },
    campos: [
      { n: 'NOME', rotulo: 'Nome da fase', ajuda: 'Exemplo: Em análise, Aguardando assinatura.' },
      { n: 'GRUPO', rotulo: 'Grupo da fase', ajuda: 'Em curso: o prazo gera alerta. Suspenso: não gera alerta. Encerrado: o processo terminou (concluído ou arquivado).',
        rotulos: { EM_CURSO: 'Em curso', SUSPENSO: 'Suspenso', ENCERRADO: 'Encerrado' } },
      { n: 'ORDEM', rotulo: 'Posição na lista', ajuda: 'Número para organizar a lista de fases (1, 2, 3…).' }
    ]
  },
  // ---- Tributação do fornecedor: os impostos (alíquota, base, mínimo) ficam no próprio fornecedor ----
  fornecedor_impostos: {
    tabela: 'FORNECEDOR_IMPOSTOS', titulo: 'Impostos do fornecedor', singular: 'imposto do fornecedor',
    paiCampo: 'FORNECEDOR_ID',
    ordem: 'ID',
    lista: ['IMPOSTO_ID', 'ALIQUOTA', 'TIPO_BASE'],
    busca: ['REGRA_CALCULO'],
    rotuloRef: function (r) { return r.ID; },
    campos: [
      { n: 'IMPOSTO_ID', rotulo: 'Imposto' },
      { n: 'ALIQUOTA', rotulo: 'Alíquota (%)', ajuda: 'Exemplo: 4,65' },
      { n: 'TIPO_BASE', rotulo: 'Base de cálculo', padrao: 'BRUTO',
        rotulos: { BRUTO: 'Valor bruto da nota', MANUAL: 'Valor informado à mão', CALCULADA: 'Percentual do valor bruto', DEDUZIDA: 'Valor bruto menos outro imposto' } },
      { n: 'IMPOSTO_DEDUZIDO_ID', rotulo: 'Imposto que sai da base', ajuda: 'O valor deste imposto, calculado na mesma nota, é descontado do valor bruto. Exemplo: base do PIS = valor bruto menos o ISS. O imposto escolhido precisa estar na tributação deste fornecedor.', mostrarSe: { campo: 'TIPO_BASE', valores: ['DEDUZIDA'] } },
      { n: 'PERCENTUAL_BASE', rotulo: 'Percentual do valor bruto que forma a base (%)', ajuda: 'Exemplo: se a base é metade do valor bruto, informe 50.', mostrarSe: { campo: 'TIPO_BASE', valores: ['CALCULADA'] } },
      { n: 'VALOR_BASE_FIXA', rotulo: 'Valor fixo da base (R$)', ajuda: 'Opcional. Deixe em branco para informar a base em cada nota.', mostrarSe: { campo: 'TIPO_BASE', valores: ['MANUAL'] } },
      { n: 'VALOR_MINIMO_RETENCAO', rotulo: 'Valor mínimo para reter (R$)', ajuda: 'Opcional. Abaixo deste valor o imposto não é retido.' },
      { n: 'REGRA_CALCULO', rotulo: 'Regra de cálculo', ajuda: 'Opcional. Explique em palavras como o cálculo é feito.' },
      { n: 'VIGENCIA_INICIO', rotulo: 'Vale a partir de' },
      { n: 'VIGENCIA_FIM', rotulo: 'Vale até' }
    ]
  }
};

function cadastro_(d) {
  const chave = String((d && d.cadastro) || '');
  if (!Object.prototype.hasOwnProperty.call(CADASTROS, chave)) throw negocio_('Cadastro desconhecido.');
  return Object.assign({ chave: chave }, CADASTROS[chave]);
}

function chaveDaTabela_(tabela) {
  return Object.keys(CADASTROS).filter(function (k) { return CADASTROS[k].tabela === tabela; })[0] || '';
}

// Tela se monta a partir daqui: campos, tipos, listas de escolha e avisos.
function definicaoCadastro_(cad) {
  const def = def_(cad.tabela);
  return {
    chave: cad.chave, titulo: cad.titulo, singular: cad.singular,
    lista: cad.lista, busca: cad.busca, avisos: cad.avisos || [],
    campos: cad.campos.map(function (c) {
      const col = def.mapa[c.n];
      if (!col) throw new Error('Campo ' + c.n + ' não existe em ' + cad.tabela + '.');
      return {
        n: c.n, rotulo: c.rotulo, tipo: col.t, obrigatorio: !!col.req || !!c.obrig, ajuda: c.ajuda || '',
        opcoes: col.lista ? col.lista.map(function (v) { return { valor: v, rotulo: (c.rotulos && c.rotulos[v]) || v }; }) : null,
        ref: col.ref ? (chaveDaTabela_(col.ref) || col.ref.toLowerCase()) : '',
        padrao: c.padrao || '', mostrarSe: c.mostrarSe || null
      };
    })
  };
}

function registroPublico_(cad, r) {
  const saida = { ID: r.ID, STATUS: r.STATUS, ATUALIZADO_EM: r.ATUALIZADO_EM };
  if (cad.paiCampo) saida[cad.paiCampo] = r[cad.paiCampo];
  cad.campos.forEach(function (c) { saida[c.n] = r[c.n]; });
  return saida;
}

// Usuários do sistema para ligar a um colaborador (só nome e e-mail; nada de senha).
function opcoesDeUsuarios_() {
  return ler_('USUARIOS').map(function (u) { return { id: u.ID, rotulo: u.NOME + ' (' + u.EMAIL + ')', ativo: u.STATUS === 'ATIVO' }; })
    .sort(function (a, b) { return a.rotulo.localeCompare(b.rotulo, 'pt-BR'); });
}

// Para cada campo que aponta para outro cadastro: lista de {id, rotulo, ativo}.
function opcoesDeReferencia_(cad) {
  const def = def_(cad.tabela);
  const saida = {};
  const aux = {};   // guarda contas feitas uma vez só durante este pedido
  cad.campos.forEach(function (c) {
    const col = def.mapa[c.n];
    if (!col || !col.ref) return;
    if (col.ref === 'USUARIOS') { saida[c.n] = opcoesDeUsuarios_(); return; }
    const alvo = CADASTROS[chaveDaTabela_(col.ref)];
    if (!alvo) return;
    saida[c.n] = ler_(col.ref).map(function (r) {
      const o = { id: r.ID, rotulo: alvo.rotuloRef(r), ativo: r.STATUS === 'ATIVO' };
      if (alvo.extraRef) Object.assign(o, alvo.extraRef(r, aux));
      return o;
    }).sort(function (a, b) { return a.rotulo.localeCompare(b.rotulo, 'pt-BR'); });
  });
  return saida;
}

function dadosPermitidos_(cad, dados) {
  const saida = {};
  cad.campos.forEach(function (c) {
    if (dados && Object.prototype.hasOwnProperty.call(dados, c.n)) saida[c.n] = dados[c.n];
  });
  return saida;
}

// Troca nomes de coluna por rótulos e deixa os avisos de repetição em português simples.
function mensagemAmigavel_(cad, texto) {
  let t = String(texto);
  const rep = /^Já existe um registro com o mesmo (.+) em \w+ \((.*)\)\.$/.exec(t);
  const rotulo = function (nome) {
    const c = cad.campos.filter(function (x) { return x.n === nome; })[0];
    return c ? c.rotulo : nome;
  };
  if (rep) {
    return 'Já existe outro cadastro com este valor de ' + rep[1].split(' + ').map(rotulo).join(' + ') + ': ' + rep[2] + '.';
  }
  const pre = /^Preencha o campo (\w+) \(\w+\)\.$/.exec(t);
  if (pre) return 'Preencha o campo "' + rotulo(pre[1]) + '".';
  cad.campos.forEach(function (c) { t = t.replace(new RegExp('\\b' + c.n + '\\b', 'g'), c.rotulo); });
  return t;
}

function executarCadastro_(cad, trabalho) {
  try {
    return trabalho();
  } catch (e) {
    if (e && e.name === 'Error' && !e.codigo) throw negocio_(mensagemAmigavel_(cad, e.message));
    throw e;
  }
}

// Regras que dependem do significado de cada cadastro.
function regrasDoCadastro_(cad, dados, atual) {
  const v = function (n) { return dados[n] !== undefined ? dados[n] : (atual ? atual[n] : ''); };
  if (cad.chave === 'contratos') {
    const ini = String(v('VIGENCIA_INICIO') || ''), fim = String(v('VIGENCIA_FIM') || '');
    if (ini && fim && fim < ini) throw negocio_('O fim da vigência não pode ser antes do início.');
    const valor = v('VALOR');
    if (valor !== '' && numero_(valor) !== null && numero_(valor) < 0) throw negocio_('O valor do contrato não pode ser negativo.');
  }
  if (cad.chave === 'centros' && atual && v('CENTRO_PAI_ID')) {
    // impede que o centro fique dentro dele mesmo ou de um centro que está dentro dele
    const todos = {};
    ler_('CENTROS_CUSTO').forEach(function (r) { todos[r.ID] = r; });
    let corrente = String(v('CENTRO_PAI_ID'));
    let voltas = 0;
    while (corrente && voltas++ < 100) {
      if (corrente === atual.ID) throw negocio_('Um centro de custo não pode ficar dentro dele mesmo nem de um centro que está dentro dele.');
      corrente = todos[corrente] ? todos[corrente].CENTRO_PAI_ID : '';
    }
  }
  if (cad.chave === 'colaboradores' && dados.USUARIO_ID !== undefined) {
    const uid = String(dados.USUARIO_ID || '');
    if (uid) {
      const usuario = obter_('USUARIOS', uid);
      if (!usuario) throw negocio_('Usuário não encontrado.');
      if (usuario.STATUS !== 'ATIVO' && (!atual || atual.USUARIO_ID !== uid)) throw negocio_('Este usuário está inativo.');
      const outro = ler_('COLABORADORES').filter(function (c) { return c.USUARIO_ID === uid && c.STATUS === 'ATIVO' && (!atual || c.ID !== atual.ID); })[0];
      if (outro) throw negocio_('Este usuário já está ligado ao colaborador ' + outro.NOME + '. Cada usuário só pode ficar em um colaborador.');
      if (!atual || atual.USUARIO_ID !== uid) dados.AVISO_VISTO_SEQ = ultimaDistribuicao_();   // só avisa de processos que chegarem daqui para frente
    } else {
      dados.AVISO_VISTO_SEQ = '';
    }
  }
  if (cad.chave === 'impostos' && dados.SIGLA !== undefined) dados.SIGLA = String(dados.SIGLA).trim().toUpperCase();
  if (cad.chave === 'fornecedores' && vazio_(v('CPRB'))) dados.CPRB = 'NAO';
  if (cad.chave === 'fornecedores' && vazio_(v('SIMPLES'))) dados.SIMPLES = 'NAO';
  regrasDeTributacao_(cad, dados, atual);
}

function vazio_(x) { return x === '' || x === null || x === undefined; }

// ---- Serviços do fornecedor: pelo menos um é obrigatório. Ficam em FORNECEDOR_SERVICOS (um vínculo por serviço). ----
function servicosAtivosDoFornecedor_(fornecedorId) {
  const vistos = {}, lista = [];
  ler_('FORNECEDOR_SERVICOS').forEach(function (r) {
    if (r.FORNECEDOR_ID === fornecedorId && r.STATUS === 'ATIVO' && r.SERVICO_ID && !vistos[r.SERVICO_ID]) { vistos[r.SERVICO_ID] = true; lista.push(r.SERVICO_ID); }
  });
  return lista;
}

function mapaServicosDosFornecedores_() {
  const mapa = {}, vistos = {};
  ler_('FORNECEDOR_SERVICOS').forEach(function (r) {
    if (r.STATUS !== 'ATIVO' || !r.SERVICO_ID) return;
    const k = r.FORNECEDOR_ID + '|' + r.SERVICO_ID;
    if (vistos[k]) return;
    vistos[k] = true;
    (mapa[r.FORNECEDOR_ID] = mapa[r.FORNECEDOR_ID] || []).push(r.SERVICO_ID);
  });
  return mapa;
}

// Confere a lista recebida da tela e devolve os IDs sem repetição.
function conferirServicosDoFornecedor_(lista, fornecedorId) {
  const ids = [];
  (Array.isArray(lista) ? lista : []).forEach(function (x) { x = String(x || ''); if (x && ids.indexOf(x) < 0) ids.push(x); });
  if (!ids.length) throw negocio_('Escolha ao menos um serviço do fornecedor.');
  const jaTem = fornecedorId ? servicosAtivosDoFornecedor_(fornecedorId) : [];
  ids.forEach(function (id) {
    const srv = obter_('SERVICOS', id);
    if (!srv) throw negocio_('Serviço não encontrado.');
    if (srv.STATUS !== 'ATIVO' && jaTem.indexOf(id) < 0) throw negocio_('O serviço ' + srv.CODIGO + ' está inativo.');
  });
  return ids;
}

function gravarServicosDoFornecedor_(fornecedorId, ids, usuario) {
  const existentes = ler_('FORNECEDOR_SERVICOS').filter(function (r) { return r.FORNECEDOR_ID === fornecedorId && r.SERVICO_ID; });
  ids.forEach(function (sid) {
    const deste = existentes.filter(function (r) { return r.SERVICO_ID === sid; });
    if (deste.some(function (r) { return r.STATUS === 'ATIVO'; })) return;
    if (deste.length) reativar_('FORNECEDOR_SERVICOS', deste[0].ID, usuario);
    else inserir_('FORNECEDOR_SERVICOS', { FORNECEDOR_ID: fornecedorId, SERVICO_ID: sid }, usuario);
  });
  existentes.forEach(function (r) {
    if (r.STATUS === 'ATIVO' && ids.indexOf(r.SERVICO_ID) < 0) inativar_('FORNECEDOR_SERVICOS', r.ID, usuario);
  });
}

// ---- Serviços da oficina: uma oficina pode atender vários serviços. Ficam em OFICINA_SERVICOS (um vínculo por serviço).
//      Se a oficina ainda não tem vínculo (dado antigo), vale o serviço que ela guarda na própria linha (SERVICO_ID). ----
function mapaServicosDasOficinas_() {
  const mapa = {}, vistos = {};
  ler_('OFICINA_SERVICOS').forEach(function (r) {
    if (r.STATUS !== 'ATIVO' || !r.SERVICO_ID || !r.OFICINA_ID) return;
    const k = r.OFICINA_ID + '|' + r.SERVICO_ID;
    if (vistos[k]) return;
    vistos[k] = true;
    (mapa[r.OFICINA_ID] = mapa[r.OFICINA_ID] || []).push(r.SERVICO_ID);
  });
  ler_('OFICINAS').forEach(function (o) { if (!mapa[o.ID] && o.SERVICO_ID) mapa[o.ID] = [o.SERVICO_ID]; });
  return mapa;
}

function servicosAtivosDaOficina_(oficinaId) {
  const lista = [];
  ler_('OFICINA_SERVICOS').forEach(function (r) {
    if (r.OFICINA_ID === oficinaId && r.STATUS === 'ATIVO' && r.SERVICO_ID && lista.indexOf(r.SERVICO_ID) < 0) lista.push(r.SERVICO_ID);
  });
  if (!lista.length) {
    const o = obter_('OFICINAS', oficinaId);
    if (o && o.SERVICO_ID) lista.push(o.SERVICO_ID);
  }
  return lista;
}

// Confere a lista recebida da tela e devolve os IDs sem repetição (pelo menos um serviço é obrigatório).
function conferirServicosDaOficina_(lista, oficinaId) {
  const ids = [];
  (Array.isArray(lista) ? lista : []).forEach(function (x) { x = String(x || ''); if (x && ids.indexOf(x) < 0) ids.push(x); });
  if (!ids.length) throw negocio_('Escolha ao menos um serviço da oficina.');
  const jaTem = oficinaId ? servicosAtivosDaOficina_(oficinaId) : [];
  ids.forEach(function (id) {
    const srv = obter_('SERVICOS', id);
    if (!srv) throw negocio_('Serviço não encontrado.');
    if (srv.STATUS !== 'ATIVO' && jaTem.indexOf(id) < 0) throw negocio_('O serviço ' + srv.CODIGO + ' está inativo.');
  });
  return ids;
}

function gravarServicosDaOficina_(oficinaId, ids, usuario) {
  const existentes = ler_('OFICINA_SERVICOS').filter(function (r) { return r.OFICINA_ID === oficinaId && r.SERVICO_ID; });
  ids.forEach(function (sid) {
    const deste = existentes.filter(function (r) { return r.SERVICO_ID === sid; });
    if (deste.some(function (r) { return r.STATUS === 'ATIVO'; })) return;
    if (deste.length) reativar_('OFICINA_SERVICOS', deste[0].ID, usuario);
    else inserir_('OFICINA_SERVICOS', { OFICINA_ID: oficinaId, SERVICO_ID: sid }, usuario);
  });
  existentes.forEach(function (r) {
    if (r.STATUS === 'ATIVO' && ids.indexOf(r.SERVICO_ID) < 0) inativar_('OFICINA_SERVICOS', r.ID, usuario);
  });
}

function registroComExtras_(cad, r) {
  const x = registroPublico_(cad, r);
  if (cad.chave === 'fornecedores') x.SERVICOS = servicosAtivosDoFornecedor_(r.ID);
  if (cad.chave === 'oficinas') x.SERVICOS = servicosAtivosDaOficina_(r.ID);
  return x;
}

function opcoesDeServicos_() {
  return ler_('SERVICOS').map(function (r) { return { id: r.ID, rotulo: CADASTROS.servicos.rotuloRef(r), ativo: r.STATUS === 'ATIVO' }; })
    .sort(function (a, b) { return a.rotulo.localeCompare(b.rotulo, 'pt-BR', { numeric: true }); });
}

function regrasDeTributacao_(cad, dados, atual) {
  const v = function (n) { return dados[n] !== undefined ? dados[n] : (atual ? atual[n] : ''); };
  if (cad.chave !== 'fornecedor_impostos') return;

  // A base depende do tipo escolhido; o que não vale para o tipo é apagado.
  const tipo = String(v('TIPO_BASE'));
  if (tipo === 'CALCULADA') {
    const p = vazio_(v('PERCENTUAL_BASE')) ? null : numero_(v('PERCENTUAL_BASE'));
    if (p === null || p <= 0) throw negocio_('Informe o percentual do valor bruto que forma a base.');
    dados.VALOR_BASE_FIXA = '';
  } else if (tipo === 'MANUAL') {
    dados.PERCENTUAL_BASE = '';
  } else if (tipo === 'BRUTO' || tipo === 'DEDUZIDA') {
    dados.PERCENTUAL_BASE = '';
    dados.VALOR_BASE_FIXA = '';
  }
  if (tipo === 'DEDUZIDA') conferirBaseDeduzida_(v, atual);
  else dados.IMPOSTO_DEDUZIDO_ID = '';
  ['VALOR_BASE_FIXA', 'VALOR_MINIMO_RETENCAO'].forEach(function (n) {
    const x = vazio_(v(n)) ? null : numero_(v(n));
    if (x !== null && x < 0) throw negocio_('O valor não pode ser negativo.');
  });
  const ini = String(v('VIGENCIA_INICIO') || ''), fim = String(v('VIGENCIA_FIM') || '');
  if (ini && fim && fim < ini) throw negocio_('O fim da vigência não pode ser antes do início.');

  // O mesmo imposto não pode ficar ativo duas vezes na mesma regra no mesmo período.
  const situacao = vazio_(v('STATUS')) ? 'ATIVO' : v('STATUS');
  if (situacao === 'ATIVO') {
    const pai = atual ? atual.FORNECEDOR_ID : dados.FORNECEDOR_ID;
    const meuId = atual ? atual.ID : '';
    const de = ini || '0000-00-00', ate = fim || '9999-99-99';
    const repetido = ler_('FORNECEDOR_IMPOSTOS').some(function (o) {
      return o.ID !== meuId && o.STATUS === 'ATIVO' && o.FORNECEDOR_ID === pai && o.IMPOSTO_ID === v('IMPOSTO_ID') &&
        (o.VIGENCIA_INICIO || '0000-00-00') <= ate && (o.VIGENCIA_FIM || '9999-99-99') >= de;
    });
    if (repetido) throw negocio_('Este fornecedor já tem este imposto ativo no mesmo período. Edite o que existe ou inative-o antes.');
  }
}

// Base "valor bruto menos outro imposto": o outro imposto tem de existir, ser outro, estar ativo no
// mesmo fornecedor e não pode depender deste (sem "círculo": PIS tira ISS e ISS tira PIS).
function conferirBaseDeduzida_(v, atual) {
  const meuImposto = String(v('IMPOSTO_ID') || '');
  const deduzido = String(v('IMPOSTO_DEDUZIDO_ID') || '');
  if (!deduzido) throw negocio_('Escolha o imposto que sai da base.');
  const imposto = obter_('IMPOSTOS', deduzido);
  if (!imposto) throw negocio_('Imposto que sai da base: imposto não encontrado.');
  if (deduzido === meuImposto) throw negocio_('O imposto que sai da base precisa ser outro imposto.');
  const meu = obter_('IMPOSTOS', meuImposto);
  if (meu && meu.SIGLA === NOTAS.IMPOSTO_SOBRE_BRUTO) throw negocio_('A base do ' + NOTAS.IMPOSTO_SOBRE_BRUTO + ' é sempre o valor bruto da nota. Para descontar outro imposto, use PIS, COFINS ou CSLL separados.');
  const pai = atual ? atual.FORNECEDOR_ID : v('FORNECEDOR_ID');
  const ativos = ler_('FORNECEDOR_IMPOSTOS').filter(function (o) { return o.FORNECEDOR_ID === pai && o.STATUS === 'ATIVO' && (!atual || o.ID !== atual.ID); });
  if (!ativos.some(function (o) { return o.IMPOSTO_ID === deduzido; })) {
    throw negocio_('O ' + imposto.SIGLA + ' não está ativo na tributação deste fornecedor. Cadastre o ' + imposto.SIGLA + ' no fornecedor antes.');
  }
  // Segue a corrente de dependências: se chegar de volta a este imposto, é círculo.
  const visto = {};
  let atualId = deduzido;
  while (atualId && !visto[atualId]) {
    if (atualId === meuImposto) throw negocio_('Não pode: o ' + imposto.SIGLA + ' já depende deste imposto. Um imposto não pode tirar o outro da base ao mesmo tempo.');
    visto[atualId] = true;
    const linha = ativos.filter(function (o) { return o.IMPOSTO_ID === atualId && o.TIPO_BASE === 'DEDUZIDA'; })[0];
    atualId = linha ? linha.IMPOSTO_DEDUZIDO_ID : '';
  }
}

function ordenar_(cad, lista) {
  const campo = cad.ordem;
  return lista.sort(function (a, b) {
    return String(a[campo]).localeCompare(String(b[campo]), 'pt-BR', { numeric: true, sensitivity: 'base' });
  });
}

function acaoCadastrosListar_(ctx, d) {
  const cad = cadastro_(d);
  const mapa = cad.chave === 'fornecedores' ? mapaServicosDosFornecedores_() : (cad.chave === 'oficinas' ? mapaServicosDasOficinas_() : null);
  const registros = ordenar_(cad, ler_(cad.tabela)).map(function (r) {
    const x = registroPublico_(cad, r);
    if (mapa) x.SERVICOS = mapa[r.ID] || [];
    return x;
  });
  const referencias = opcoesDeReferencia_(cad);
  if (mapa) referencias.SERVICOS = opcoesDeServicos_();
  if (cad.chave === 'colaboradores' && NIVEL_PERFIL[ctx.usuario.PERFIL] < NIVEL_PERFIL.GESTOR) {   // a ligação com usuários é assunto de gestor
    registros.forEach(function (r) { r.USUARIO_ID = ''; });
    referencias.USUARIO_ID = [];
  }
  return { definicao: definicaoCadastro_(cad), registros: registros, referencias: referencias };
}

// Alertas que não impedem de salvar. Hoje: fornecedor com o mesmo CNPJ de outro cadastro (v2.4).
function avisosDoCadastro_(cad, reg, conferirCnpj) {
  const avisos = [];
  if (cad.chave !== 'fornecedores' || !conferirCnpj) return avisos;
  const cnpj = cnpjLimpo_(reg.CNPJ);
  if (!cnpj) return avisos;
  const outros = ler_('FORNECEDORES').filter(function (r) { return r.ID !== reg.ID && cnpjLimpo_(r.CNPJ) === cnpj; });
  if (outros.length) {
    const nomes = outros.map(function (r) { return r.RAZAO_SOCIAL + (r.STATUS === 'ATIVO' ? '' : ' (inativo)'); }).join('; ');
    avisos.push('Atenção: o CNPJ ' + cnpjFormatado_(reg.CNPJ) + ' também está em outro cadastro: ' + nomes + '. Foi salvo mesmo assim. Confira se não é um cadastro repetido.');
  }
  return avisos;
}

function acaoCadastrosCriar_(ctx, d) {
  const cad = cadastro_(d);
  const dados = dadosPermitidos_(cad, d.dados);
  if (cad.paiCampo) {
    if (vazio_(d.pai)) throw negocio_('Informe a que cadastro isto pertence.');
    dados[cad.paiCampo] = String(d.pai);
  }
  return executarCadastro_(cad, function () {
    regrasDoCadastro_(cad, dados, null);
    let servicos = cad.chave === 'fornecedores' ? conferirServicosDoFornecedor_(d.servicos, '') : null;
    if (cad.chave === 'oficinas') {
      // A tela antiga mandava um serviço só, em dados.SERVICO_ID: ainda é aceito.
      servicos = conferirServicosDaOficina_(d.servicos !== undefined ? d.servicos : (d.dados && d.dados.SERVICO_ID ? [d.dados.SERVICO_ID] : []), '');
      dados.SERVICO_ID = servicos[0];
    }
    const novo = inserir_(cad.tabela, dados, ctx.usuario.EMAIL);
    if (servicos && cad.chave === 'oficinas') gravarServicosDaOficina_(novo.ID, servicos, ctx.usuario.EMAIL);
    else if (servicos) gravarServicosDoFornecedor_(novo.ID, servicos, ctx.usuario.EMAIL);
    log_('INFO', 'CADASTRO_CRIADO', cad.tabela + ' ' + novo.ID, ctx.usuario.EMAIL);
    return { registro: registroComExtras_(cad, novo), avisos: avisosDoCadastro_(cad, novo, true) };
  });
}

function acaoCadastrosAtualizar_(ctx, d) {
  const cad = cadastro_(d);
  const atual = obter_(cad.tabela, String(d.ID || ''));
  if (!atual) throw negocio_('Registro não encontrado.');
  const dados = dadosPermitidos_(cad, d.dados);
  return executarCadastro_(cad, function () {
    regrasDoCadastro_(cad, dados, atual);
    // Sem a lista de serviços no pedido (por exemplo, a tela de tributação só muda a marca CPRB), os serviços ficam como estão.
    let servicos = cad.chave === 'fornecedores' && d.servicos !== undefined ? conferirServicosDoFornecedor_(d.servicos, atual.ID) : null;
    if (cad.chave === 'oficinas') {
      const pedido = d.servicos !== undefined ? d.servicos : (d.dados && d.dados.SERVICO_ID ? [d.dados.SERVICO_ID] : undefined);
      if (pedido !== undefined) { servicos = conferirServicosDaOficina_(pedido, atual.ID); dados.SERVICO_ID = servicos[0]; }
    }
    const novo = atualizar_(cad.tabela, atual.ID, dados, ctx.usuario.EMAIL);
    if (servicos && cad.chave === 'oficinas') gravarServicosDaOficina_(novo.ID, servicos, ctx.usuario.EMAIL);
    else if (servicos) gravarServicosDoFornecedor_(novo.ID, servicos, ctx.usuario.EMAIL);
    log_('INFO', 'CADASTRO_ALTERADO', cad.tabela + ' ' + novo.ID, ctx.usuario.EMAIL);
    return { registro: registroComExtras_(cad, novo), avisos: avisosDoCadastro_(cad, novo, dados.CNPJ !== undefined) };
  });
}

function acaoCadastrosInativar_(ctx, d) {
  const cad = cadastro_(d);
  const atual = obter_(cad.tabela, String(d.ID || ''));
  if (!atual) throw negocio_('Registro não encontrado.');
  if (atual.STATUS === 'INATIVO') return { registro: registroPublico_(cad, atual) };
  const novo = inativar_(cad.tabela, atual.ID, ctx.usuario.EMAIL);
  log_('INFO', 'CADASTRO_INATIVADO', cad.tabela + ' ' + novo.ID, ctx.usuario.EMAIL);
  return { registro: registroPublico_(cad, novo) };
}

function acaoCadastrosReativar_(ctx, d) {
  const cad = cadastro_(d);
  const atual = obter_(cad.tabela, String(d.ID || ''));
  if (!atual) throw negocio_('Registro não encontrado.');
  if (atual.STATUS === 'ATIVO') return { registro: registroPublico_(cad, atual) };
  return executarCadastro_(cad, function () {
    regrasDoCadastro_(cad, { STATUS: 'ATIVO' }, atual);
    const novo = reativar_(cad.tabela, atual.ID, ctx.usuario.EMAIL);
    log_('INFO', 'CADASTRO_REATIVADO', cad.tabela + ' ' + novo.ID, ctx.usuario.EMAIL);
    return { registro: registroPublico_(cad, novo) };
  });
}


/* ============================================================================
 * 13. TRIBUTAÇÃO POR FORNECEDOR
 * ----------------------------------------------------------------------------
 *  Cada fornecedor tem a sua parametrização: a marca "Contribuinte da CPRB" e os
 *  impostos dele (IRRF, INSS, ISS, CSRF...), cada um com alíquota, base e mínimo.
 *  O serviço NÃO define imposto: ele serve só para o lançamento no MV.
 *  Os vínculos fornecedor + serviço + oficina (FORNECEDOR_SERVICOS) só sugerem
 *  o serviço e a oficina ao registrar a nota.
 * ========================================================================== */

function textoAliquota_(f) {
  return String(Number((Number(f) * 100).toFixed(4))).replace('.', ',') + '%';
}

// Migração de dados antigos: antes os impostos ficavam em cada regra (fornecedor + serviço).
// Agora ficam no fornecedor. Recebe as tabelas "cruas" (listas de objetos) e converte no próprio
// objeto. Cada fornecedor fica com os impostos de UMA regra antiga: a ativa que tem mais impostos
// ativos (empate: a de menor número). Os impostos ativos das outras regras do mesmo fornecedor
// passam para "inativo" (nada é apagado). O CPRB vem da regra escolhida.
// Devolve true se mudou alguma coisa. Se os dados já estão no formato novo, não faz nada.
function migrarTributacaoPorFornecedor_(tabelas) {
  const impostos = tabelas.FORNECEDOR_IMPOSTOS || [];
  const fornecedores = tabelas.FORNECEDORES || [];
  const antigo = impostos.some(function (i) { return i.FORNECEDOR_ID === undefined && i.FORNECEDOR_SERVICO_ID !== undefined; });
  const semCprb = fornecedores.some(function (f) { return f.CPRB === undefined; });
  if (!antigo && !semCprb) return false;

  const regras = (tabelas.FORNECEDOR_SERVICOS || []).slice().sort(function (a, b) { return String(a.ID).localeCompare(String(b.ID)); });
  const regraPorId = {}, ativos = {}, escolhida = {};
  regras.forEach(function (r) { regraPorId[r.ID] = r; });
  impostos.forEach(function (i) { if (i.STATUS === 'ATIVO') ativos[i.FORNECEDOR_SERVICO_ID] = (ativos[i.FORNECEDOR_SERVICO_ID] || 0) + 1; });
  const placar = function (r) { return (r.STATUS === 'ATIVO' ? 1000 : 0) + (ativos[r.ID] || 0); };
  regras.forEach(function (r) {
    const atual = escolhida[r.FORNECEDOR_ID];
    if (!atual || placar(r) > placar(atual)) escolhida[r.FORNECEDOR_ID] = r;
  });
  fornecedores.forEach(function (f) {
    if (f.CPRB === undefined || f.CPRB === '' || f.CPRB === null) f.CPRB = escolhida[f.ID] && escolhida[f.ID].CPRB === 'SIM' ? 'SIM' : 'NAO';
  });
  if (antigo) {
    tabelas.FORNECEDOR_IMPOSTOS = impostos.filter(function (i) {
      if (i.FORNECEDOR_ID !== undefined || i.FORNECEDOR_SERVICO_ID === undefined) return true;
      const r = regraPorId[i.FORNECEDOR_SERVICO_ID];
      if (!r) return false;
      i.FORNECEDOR_ID = r.FORNECEDOR_ID;
      if (escolhida[r.FORNECEDOR_ID].ID !== r.ID && i.STATUS === 'ATIVO') {
        i.STATUS = 'INATIVO';
        i.REGRA_CALCULO = ((i.REGRA_CALCULO ? i.REGRA_CALCULO + ' ' : '') + 'Veio da regra ' + r.ID + ' (o fornecedor tinha mais de uma). Ficou inativo na mudança para tributação por fornecedor.').trim();
      }
      delete i.FORNECEDOR_SERVICO_ID;
      return true;
    });
  }
  return true;
}

// Tela de tributação de um fornecedor: a marca CPRB, os impostos dele e os serviços que ele costuma prestar.
function acaoTributacaoListar_(ctx, d) {
  const fornecedor = obter_('FORNECEDORES', String(d.fornecedorId || ''));
  if (!fornecedor) throw negocio_('Fornecedor não encontrado.');
  const cadF = cadastro_({ cadastro: 'fornecedores' });
  const cadI = cadastro_({ cadastro: 'fornecedor_impostos' });
  const siglas = {};
  ler_('IMPOSTOS').forEach(function (i) { siglas[i.ID] = i.SIGLA; });
  const impostos = ler_('FORNECEDOR_IMPOSTOS').filter(function (i) { return i.FORNECEDOR_ID === fornecedor.ID; })
    .sort(function (a, b) {
      return String(siglas[a.IMPOSTO_ID]).localeCompare(String(siglas[b.IMPOSTO_ID])) || a.ID.localeCompare(b.ID);
    }).map(function (i) { return Object.assign(registroPublico_(cadI, i), { DEDUZIDO_SIGLA: siglas[i.IMPOSTO_DEDUZIDO_ID] || '' }); });
  const servicos = servicosAtivosDoFornecedor_(fornecedor.ID);
  return {
    fornecedor: registroPublico_(cadF, fornecedor),
    impostos: impostos,
    servicos: servicos,
    vinculos: servicos.map(function (id) { return { SERVICO_ID: id, OFICINA_ID: '' }; }),
    definicoes: { fornecedores: definicaoCadastro_(cadF), fornecedor_impostos: definicaoCadastro_(cadI) },
    referencias: { fornecedor_impostos: opcoesDeReferencia_(cadI) }
  };
}

// Lista geral: um fornecedor por linha, com a marca CPRB e um resumo dos impostos.
function acaoTributacaoResumo_(ctx, d) {
  const sig = {};
  ler_('IMPOSTOS').forEach(function (r) { sig[r.ID] = r.SIGLA; });
  const porFornecedor = {};
  ler_('FORNECEDOR_IMPOSTOS').forEach(function (i) {
    (porFornecedor[i.FORNECEDOR_ID] = porFornecedor[i.FORNECEDOR_ID] || []).push({ sigla: sig[i.IMPOSTO_ID] || '?', aliquota: i.ALIQUOTA, status: i.STATUS });
  });
  const fornecedores = ler_('FORNECEDORES').map(function (f) {
    return {
      FORNECEDOR_ID: f.ID, FORNECEDOR: f.RAZAO_SOCIAL, CNPJ: f.CNPJ, COD_MV: f.COD_MV, CPRB: f.CPRB === 'SIM' ? 'SIM' : 'NAO', SIMPLES: f.SIMPLES === 'SIM' ? 'SIM' : 'NAO', STATUS: f.STATUS,
      impostos: (porFornecedor[f.ID] || []).sort(function (a, b) { return a.sigla.localeCompare(b.sigla); })
    };
  });
  fornecedores.sort(function (a, b) { return a.FORNECEDOR.localeCompare(b.FORNECEDOR, 'pt-BR', { numeric: true, sensitivity: 'base' }) || a.FORNECEDOR_ID.localeCompare(b.FORNECEDOR_ID); });
  return { fornecedores: fornecedores };
}


/* ============================================================================
 * 14. NOTAS FISCAIS (Etapa 6)
 * ----------------------------------------------------------------------------
 *  A nota guarda o fornecedor, o serviço e os valores.
 *  Os impostos são calculados AQUI, pela tributação do fornecedor. A tela só mostra.
 *  Cada base pode ser alterada na nota (fica marcada como "informada").
 *  Cada imposto calculado fica gravado em NOTA_IMPOSTOS ("foto" do cálculo):
 *  mudar a regra depois não altera as notas já registradas.
 *
 *  Fórmula (cada imposto):  base → × alíquota → imposto (arredondado ao centavo)
 *    valor líquido = valor bruto − soma dos impostos retidos
 *  Base do INSS: valor bruto − deduções do INSS (sem dedução, é o valor bruto).
 *
 *  Situação da nota: PENDENTE (ainda não lançada) ou LANCADA (já lançada no MV).
 *  O texto "Histórico para o MV" é gerado pelo sistema a partir dos campos da nota.
 * ========================================================================== */

const NOTAS = {
  DIAS_VENCIMENTO: 30,            // vencimento sugerido = data do atesto + 30 dias
  IMPOSTO_COM_DEDUCOES: 'INSS',   // só a base deste imposto desconta as "Deduções do INSS"
  IMPOSTO_SIMPLES: 'ISS',         // fornecedor do Simples Nacional: a alíquota deste imposto é informada na nota e a base é o valor bruto
  IMPOSTO_SOBRE_BRUTO: 'CSRF',    // a base deste imposto é sempre o valor bruto da nota (não pode ser alterada)
  SITUACOES: ['PENDENTE', 'LANCADA'],
  CAMPOS: [
    { n: 'PROCESSO_SEI', rotulo: 'Processo SEI' }, { n: 'NUMERO_NF', rotulo: 'Número da NF' },
    { n: 'FORNECEDOR_ID', rotulo: 'Fornecedor' },
    { n: 'SERVICO_ID', rotulo: 'Serviço' }, { n: 'CONTRATO', rotulo: 'Contrato' },
    { n: 'OFICINA_ID', rotulo: 'Oficina' }, { n: 'CENTRO_CUSTO_ID', rotulo: 'Centro de custo' },
    { n: 'COMPETENCIA', rotulo: 'Competência' }, { n: 'DATA_EMISSAO', rotulo: 'Data de emissão' },
    { n: 'DATA_ATESTO', rotulo: 'Data do atesto' }, { n: 'VENCIMENTO', rotulo: 'Vencimento' },
    { n: 'VALOR_BRUTO', rotulo: 'Valor bruto' }, { n: 'DEDUCOES_INSS', rotulo: 'Deduções do INSS' },
    { n: 'SITUACAO', rotulo: 'Situação' }, { n: 'HISTORICO_MV', rotulo: 'Histórico para o MV' },
    { n: 'OBSERVACOES', rotulo: 'Observações' },
    { n: 'CHEGOU_EM_ATRASO', rotulo: 'Nota chegou em atraso' }, { n: 'DATA_CHEGADA', rotulo: 'Data em que chegou' }
  ],
  // O que a tela pode enviar. O resto (totais, histórico para o MV, auditoria) o sistema calcula.
  ENTRADA: ['PROCESSO_SEI', 'NUMERO_NF', 'FORNECEDOR_ID', 'SERVICO_ID', 'CONTRATO', 'OFICINA_ID', 'CENTRO_CUSTO_ID',
    'COMPETENCIA', 'DATA_EMISSAO', 'DATA_ATESTO', 'VENCIMENTO', 'VALOR_BRUTO', 'DEDUCOES_INSS', 'SITUACAO', 'OBSERVACOES',
    'CHEGOU_EM_ATRASO', 'DATA_CHEGADA']
};
const FORMATO_SEI = /^\d{5}-\d{8}\/\d{4}-\d{2}$/;   // ex.: 04016-00130700/2026-57

function dinheiro_(x) { return Math.round(Number((Number(x) * 100).toFixed(6))) / 100; }

function numeroBr_(n) {
  const partes = Number(n).toFixed(2).split('.');
  return partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + partes[1];
}
function reais_(n) { return 'R$ ' + numeroBr_(n); }
function dataBr_(iso) { return iso ? String(iso).split('-').reverse().join('/') : ''; }

// Valor opcional em reais: vazio vale zero; texto como "1.234,56" é aceito.
function dinheiroOpcional_(v, rotulo) {
  if (vazio_(v)) return 0;
  const n = numero_(v);
  if (n === null) throw negocio_(rotulo + ': informe um valor em reais. Exemplo: 1234,56.');
  if (n < 0) throw negocio_(rotulo + ': o valor não pode ser negativo.');
  return dinheiro_(n);
}

function somarDias_(iso, dias) {
  const p = String(iso).split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + dias));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

// Texto que vai no campo de observação do MV. Exemplo:
// PROCESSO: 04016-00144870/2026-19 - CONTRATO 161/2021 - COMP. SERVIÇO 10/2026 - ATESTO 03/11/2026
function historicoMv_(processo, contrato, competencia, atesto) {
  let t = 'PROCESSO: ' + processo;
  if (contrato) t += ' - CONTRATO ' + contrato;
  if (competencia) t += ' - COMP. SERVIÇO ' + dataBr_(competencia);
  if (atesto) t += ' - ATESTO ' + dataBr_(atesto);
  return t;
}

// Impostos ativos do fornecedor que valem na data de referência, com a sigla de cada um.
function linhasDoFornecedor_(fornecedorId, dataRef) {
  const ref = dataRef || String(agora_()).slice(0, 10);
  const sigla = {};
  ler_('IMPOSTOS').forEach(function (i) { sigla[i.ID] = i.SIGLA; });
  return ler_('FORNECEDOR_IMPOSTOS').filter(function (o) {
    return o.FORNECEDOR_ID === fornecedorId && o.STATUS === 'ATIVO' &&
      (!o.VIGENCIA_INICIO || o.VIGENCIA_INICIO <= ref) && (!o.VIGENCIA_FIM || o.VIGENCIA_FIM >= ref);
  }).map(function (o) {
    return Object.assign({ SIGLA: sigla[o.IMPOSTO_ID] || '' }, o);
  }).sort(function (a, b) { return a.SIGLA.localeCompare(b.SIGLA) || a.ID.localeCompare(b.ID); });
}

// Cálculo puro: não lê nem grava nada. Recebe os valores e os impostos do fornecedor.
// Base informada na tela para um imposto: vale pelo ID do imposto ou pela sigla (INSS, IRRF, ISS).
function baseInformada_(bases, imposto) {
  if (!bases) return '';
  const porId = bases[imposto.IMPOSTO_ID];
  return !vazio_(porId) ? porId : (bases[imposto.SIGLA] === undefined ? '' : bases[imposto.SIGLA]);
}

// Se a tela informou a base de um imposto (e.bases), ela vale no lugar da base automática.
// Alíquota do ISS digitada na nota (em %, ex.: 2,5). Devolve fração (0,025) ou null se estiver vazia e a conta for só uma prévia.
function aliquotaIssInformada_(valor, estrito) {
  if (vazio_(valor) || String(valor).trim() === '') {
    if (estrito) throw negocio_('Informe a alíquota do ISS. O fornecedor é optante pelo Simples Nacional.');
    return null;
  }
  const n = numero_(valor);
  if (n === null || n < 0 || n > 100) throw negocio_('Alíquota do ISS: informe uma porcentagem de 0 a 100. Exemplo: 2,5.');
  return Number((n / 100).toFixed(6));
}

// Calcula um imposto da nota. "calculado" guarda o valor dos impostos já calculados (para a base DEDUZIDA).
function calcularUmImposto_(e, l, estrito, calculado, presentes, emCirculo) {
    const doSimples = !!e.simples && l.SIGLA === NOTAS.IMPOSTO_SIMPLES;
    const aliquota = doSimples ? aliquotaIssInformada_(e.aliquotaIss, estrito) : Number(l.ALIQUOTA);
    const item = { IMPOSTO_ID: l.IMPOSTO_ID, SIGLA: l.SIGLA, ALIQUOTA: aliquota === null ? 0 : aliquota, ORIGEM_BASE: l.TIPO_BASE, BASE_CALCULO: null,
      VALOR_IMPOSTO: 0, RETIDO: true, AVISO: '', MANUAL: l.TIPO_BASE === 'MANUAL', INFORMADA: false, BASE_FIXA: vazio_(l.VALOR_BASE_FIXA) ? '' : Number(l.VALOR_BASE_FIXA) };
    const doBruto = l.SIGLA === NOTAS.IMPOSTO_COM_DEDUCOES ? dinheiro_(e.valorBruto - e.deducoes) : e.valorBruto;
    let base = null;
    const sobreBruto = l.SIGLA === NOTAS.IMPOSTO_SOBRE_BRUTO || doSimples;
    const informada = sobreBruto ? '' : baseInformada_(e.bases, l);
    if (doSimples && aliquota === null) item.AVISO = 'Informe a alíquota do ISS.';
    if (doSimples) item.SIMPLES = true;
    if (sobreBruto) {
      base = e.valorBruto;
      item.ORIGEM_BASE = 'BRUTO';
    } else if (!vazio_(informada)) {
      const n = numero_(informada);
      if (n === null || n < 0) throw negocio_('Base do ' + l.SIGLA + ': informe um valor em reais. Exemplo: 1234,56.');
      base = dinheiro_(n);
      item.ORIGEM_BASE = 'MANUAL';
      item.INFORMADA = true;
    } else if (l.TIPO_BASE === 'BRUTO') base = doBruto;
    else if (l.TIPO_BASE === 'CALCULADA') base = dinheiro_(doBruto * Number(l.PERCENTUAL_BASE));
    else if (l.TIPO_BASE === 'DEDUZIDA') {
      const siglaDeduzida = siglaDoImposto_(l.IMPOSTO_DEDUZIDO_ID);
      item.DEDUZIDO_SIGLA = siglaDeduzida;
      if (!presentes[l.IMPOSTO_DEDUZIDO_ID] || emCirculo || calculado[l.IMPOSTO_DEDUZIDO_ID] === undefined) {
        base = doBruto;
        item.ORIGEM_BASE = 'BRUTO';
        item.AVISO = 'O ' + (siglaDeduzida || 'imposto') + ' não entrou nesta nota. A base usada foi o valor bruto. Confira a tributação do fornecedor.';
      } else {
        base = dinheiro_(Math.max(0, doBruto - calculado[l.IMPOSTO_DEDUZIDO_ID]));
        item.EXPLICACAO = 'Valor bruto menos o ' + siglaDeduzida;
      }
    }
    else if (!vazio_(l.VALOR_BASE_FIXA)) base = dinheiro_(l.VALOR_BASE_FIXA);
    if (base === null) {
      if (estrito) throw negocio_('Informe a base de cálculo do ' + l.SIGLA + '.');
      item.AVISO = 'Informe a base de cálculo.';
    } else {
      item.BASE_CALCULO = base;
      let imposto = dinheiro_(base * (aliquota === null ? 0 : aliquota));
      calculado[l.IMPOSTO_ID] = imposto;
      const minimo = vazio_(l.VALOR_MINIMO_RETENCAO) ? 0 : Number(l.VALOR_MINIMO_RETENCAO);
      if (minimo > 0 && imposto < minimo) {
        item.AVISO = 'Abaixo do mínimo de ' + reais_(minimo) + ': não retido.';
        item.RETIDO = false;
        imposto = 0;
      }
      item.VALOR_IMPOSTO = imposto;
    }
    if (calculado[l.IMPOSTO_ID] === undefined) calculado[l.IMPOSTO_ID] = 0;
    return item;
}

function siglaDoImposto_(id) {
  const i = id ? obter_('IMPOSTOS', id) : null;
  return i ? i.SIGLA : '';
}

function calcularImpostos_(e, linhas, estrito) {
  const itens = [];
  let total = 0;
  if (e.simples && !linhas.some(function (l) { return l.SIGLA === NOTAS.IMPOSTO_SIMPLES; })) {
    // Fornecedor do Simples sem ISS cadastrado: o ISS entra na conta com a alíquota informada na nota.
    const iss = ler_('IMPOSTOS').filter(function (i) { return i.SIGLA === NOTAS.IMPOSTO_SIMPLES; })[0];
    if (iss) linhas = linhas.concat([{ IMPOSTO_ID: iss.ID, SIGLA: iss.SIGLA, ALIQUOTA: 0, TIPO_BASE: 'BRUTO', PERCENTUAL_BASE: '', VALOR_BASE_FIXA: '', VALOR_MINIMO_RETENCAO: '' }]);
  }
  // Ordem do cálculo: primeiro os impostos que não dependem de outro; depois os de base "DEDUZIDA",
  // cada um só depois do imposto que sai da sua base. Valor do imposto descontado = o calculado na nota
  // (antes do mínimo de retenção). A lista final volta à ordem original.
  const calculado = {};   // IMPOSTO_ID -> valor calculado (antes do mínimo)
  const presentes = {};
  linhas.forEach(function (l) { presentes[l.IMPOSTO_ID] = true; });
  const resultado = new Array(linhas.length);
  let pendentes = linhas.map(function (l, k) { return k; });
  while (pendentes.length) {
    const prontos = pendentes.filter(function (k) {
      const l = linhas[k];
      return l.TIPO_BASE !== 'DEDUZIDA' || !presentes[l.IMPOSTO_DEDUZIDO_ID] || calculado[l.IMPOSTO_DEDUZIDO_ID] !== undefined;
    });
    const rodada = prontos.length ? prontos : pendentes;   // círculo (não deveria acontecer): calcula assim mesmo, com aviso
    rodada.forEach(function (k) { resultado[k] = calcularUmImposto_(e, linhas[k], estrito, calculado, presentes, !prontos.length); });
    pendentes = pendentes.filter(function (k) { return rodada.indexOf(k) < 0; });
  }
  resultado.forEach(function (item) {
    total += item.VALOR_IMPOSTO;
    itens.push(item);
  });
  if (e.simples) itens.sort(function (a, b) { return a.SIGLA.localeCompare(b.SIGLA); });
  const retencoes = dinheiro_(total);
  const avisos = [];
  if (e.deducoes > 0 && !linhas.some(function (l) { return l.SIGLA === NOTAS.IMPOSTO_COM_DEDUCOES; })) {
    avisos.push('Há dedução do ' + NOTAS.IMPOSTO_COM_DEDUCOES + ', mas este fornecedor não tem ' + NOTAS.IMPOSTO_COM_DEDUCOES + ' ativo. A dedução não afeta nenhum imposto.');
  }
  return { itens: itens, valorBruto: e.valorBruto, deducoes: e.deducoes, totalRetencoes: retencoes, valorLiquido: dinheiro_(e.valorBruto - retencoes), avisos: avisos, congelado: false };
}

// Lê e confere os valores que entram no cálculo (da tela ou da nota já gravada).
function entradaDoCalculo_(d, atual) {
  const v = function (n) { return d[n] !== undefined ? d[n] : (atual ? atual[n] : ''); };
  if (vazio_(v('VALOR_BRUTO'))) throw negocio_('Informe o valor bruto da nota.');
  const bruto = numero_(v('VALOR_BRUTO'));
  if (bruto === null) throw negocio_('Valor bruto: informe um valor em reais. Exemplo: 1234,56.');
  if (bruto <= 0) throw negocio_('O valor bruto precisa ser maior que zero.');
  const valorBruto = dinheiro_(bruto);
  const deducoes = dinheiroOpcional_(v('DEDUCOES_INSS'), 'Deduções do INSS');
  if (deducoes > valorBruto) throw negocio_('As deduções do INSS não podem ser maiores que o valor bruto.');
  return { valorBruto: valorBruto, deducoes: deducoes, bases: d.bases || {}, aliquotaIss: d.aliquotaIss,
    fornecedorId: String(v('FORNECEDOR_ID') || ''), dataEmissao: String(v('DATA_EMISSAO') || '') };
}

function linhasGravadasDaNota_(notaId) {
  const sigla = {};
  ler_('IMPOSTOS').forEach(function (i) { sigla[i.ID] = i.SIGLA; });
  return ler_('NOTA_IMPOSTOS').filter(function (o) { return o.NOTA_ID === notaId && o.STATUS === 'ATIVO'; }).map(function (o) {
    return Object.assign({ SIGLA: sigla[o.IMPOSTO_ID] || '' }, o);
  }).sort(function (a, b) { return a.SIGLA.localeCompare(b.SIGLA) || a.ID.localeCompare(b.ID); });
}

// Decide entre calcular de novo (pela regra de hoje) ou manter a "foto" gravada da nota.
function resolverCalculo_(d, atual, estrito) {
  const e = entradaDoCalculo_(d, atual);
  if (!e.fornecedorId) throw negocio_('Escolha o fornecedor para calcular os impostos.');
  const fornecedorDaNota = obter_('FORNECEDORES', e.fornecedorId);
  if (!fornecedorDaNota) throw negocio_('Fornecedor não encontrado.');
  e.simples = fornecedorDaNota.SIMPLES === 'SIM';
  if (e.simples && estrito) aliquotaIssInformada_(e.aliquotaIss, true);   // optante pelo Simples: a alíquota do ISS é obrigatória
  const gravadas = atual ? linhasGravadasDaNota_(atual.ID) : [];
  let mudou = !atual || dinheiro_(atual.VALOR_BRUTO) !== e.valorBruto || dinheiro_(atual.DEDUCOES_INSS || 0) !== e.deducoes ||
    String(atual.DATA_EMISSAO || '') !== e.dataEmissao;
  if (!mudou) {
    // Base alterada à mão, ou base informada que a pessoa apagou (volta ao automático): calcula de novo.
    if (e.simples && !gravadas.some(function (g) { return g.SIGLA === NOTAS.IMPOSTO_SIMPLES; })) mudou = true;
    gravadas.forEach(function (g) {
      if (g.SIGLA === NOTAS.IMPOSTO_SOBRE_BRUTO) return;
      if (e.simples && g.SIGLA === NOTAS.IMPOSTO_SIMPLES) {
        const informadaIss = aliquotaIssInformada_(e.aliquotaIss, false);
        if (informadaIss === null || informadaIss !== Number(Number(g.ALIQUOTA).toFixed(6))) mudou = true;
        return;
      }
      const informada = baseInformada_(e.bases, g);
      if (!vazio_(informada)) {
        const n = numero_(informada);
        if (n === null || dinheiro_(n) !== dinheiro_(g.BASE_CALCULO)) mudou = true;
      } else if (g.ORIGEM_BASE === 'MANUAL') mudou = true;
    });
  }
  if (!mudou) {
    const itens = gravadas.map(function (g) {
      return { IMPOSTO_ID: g.IMPOSTO_ID, SIGLA: g.SIGLA, ALIQUOTA: Number(g.ALIQUOTA), ORIGEM_BASE: g.ORIGEM_BASE, BASE_CALCULO: g.BASE_CALCULO === '' ? null : Number(g.BASE_CALCULO),
        VALOR_IMPOSTO: Number(g.VALOR_IMPOSTO), RETIDO: Number(g.VALOR_IMPOSTO) > 0, AVISO: '', MANUAL: g.ORIGEM_BASE === 'MANUAL', INFORMADA: g.ORIGEM_BASE === 'MANUAL', BASE_FIXA: '' };
    });
    const retencoes = dinheiro_(itens.reduce(function (s, i) { return s + i.VALOR_IMPOSTO; }, 0));
    return { itens: itens, valorBruto: e.valorBruto, deducoes: e.deducoes, totalRetencoes: retencoes, valorLiquido: dinheiro_(e.valorBruto - retencoes), avisos: [], congelado: true };
  }
  const calculo = calcularImpostos_(e, linhasDoFornecedor_(e.fornecedorId, e.dataEmissao), estrito);
  if (calculo.itens.length === 0) calculo.avisos.push('Este fornecedor não tem imposto ativo cadastrado. A nota ficará sem retenção. Confira a tributação do fornecedor.');
  return calculo;
}

function dadosDaNota_(dados) {
  const saida = {};
  NOTAS.ENTRADA.forEach(function (n) {
    if (dados && Object.prototype.hasOwnProperty.call(dados, n)) saida[n] = dados[n];
  });
  return saida;
}

// Confere a nota inteira. Completa em "dados" o que o sistema decide (serviço, vencimento, histórico).
function conferirNota_(dados, atual) {
  const v = function (n) { return dados[n] !== undefined ? dados[n] : (atual ? atual[n] : ''); };
  const nova = !atual;
  const num = String(v('NUMERO_NF') || '').trim();
  if (!num) throw negocio_('Preencha o campo "Número da NF".');
  dados.NUMERO_NF = num;
  const sei = String(v('PROCESSO_SEI') || '').trim();
  if (!sei) throw negocio_('Preencha o campo "Processo SEI".');
  if (!FORMATO_SEI.test(sei)) throw negocio_('Processo SEI: use o formato 00000-00000000/0000-00. Exemplo: 04016-00130700/2026-57.');
  dados.PROCESSO_SEI = sei;
  const fornecedorId = String(v('FORNECEDOR_ID') || '');
  if (!fornecedorId) throw negocio_('Escolha o fornecedor.');
  if (atual && dados.FORNECEDOR_ID !== undefined && dados.FORNECEDOR_ID !== atual.FORNECEDOR_ID) {
    throw negocio_('Não é possível trocar o fornecedor de uma nota. Inative esta nota e registre outra.');
  }
  const fornecedor = obter_('FORNECEDORES', fornecedorId);
  if (!fornecedor) throw negocio_('Fornecedor não encontrado.');
  if (nova && fornecedor.STATUS !== 'ATIVO') throw negocio_('Este fornecedor está inativo.');

  const servicoId = String(v('SERVICO_ID') || '');
  if (!servicoId) throw negocio_('Escolha o serviço.');
  const servico = obter_('SERVICOS', servicoId);
  if (!servico) throw negocio_('Serviço não encontrado.');
  if (servico.STATUS !== 'ATIVO' && (nova || servicoId !== atual.SERVICO_ID)) throw negocio_('O serviço escolhido está inativo.');
  dados.SERVICO_ID = servicoId;
  // O serviço tem de ser um dos cadastrados no fornecedor, e a oficina tem de ser do serviço.
  // Nota antiga que não mexe no serviço nem na oficina continua podendo ser editada.
  const oficinaId = String(v('OFICINA_ID') || '');
  const mudouServico = nova || servicoId !== atual.SERVICO_ID;
  const mudouOficina = nova || oficinaId !== String(atual.OFICINA_ID || '');
  if (mudouServico && servicosAtivosDoFornecedor_(fornecedorId).indexOf(servicoId) < 0) {
    throw negocio_('Este serviço não está cadastrado para o fornecedor. Cadastre o serviço no fornecedor (Manutenção > Fornecedores) e tente de novo.');
  }
  if (mudouServico || mudouOficina) {
    if (!oficinaId) throw negocio_('Escolha a oficina.');
    const oficina = obter_('OFICINAS', oficinaId);
    if (!oficina) throw negocio_('Oficina não encontrada.');
    if (oficina.STATUS !== 'ATIVO' && (nova || oficinaId !== String(atual.OFICINA_ID || ''))) throw negocio_('A oficina escolhida está inativa.');
    if (servicosAtivosDaOficina_(oficinaId).indexOf(servicoId) < 0) throw negocio_('Esta oficina não atende o serviço escolhido. Escolha uma oficina do serviço ' + servico.CODIGO + ', ou inclua este serviço na oficina (Manutenção > Oficinas).');
  }
  dados.OFICINA_ID = oficinaId;
  const contrato = String(v('CONTRATO') || '').trim();
  dados.CONTRATO = contrato;
  if (vazio_(v('CENTRO_CUSTO_ID'))) throw negocio_('Escolha o centro de custo.');
  const competencia = String(v('COMPETENCIA') || '');
  if (!competencia) throw negocio_('Informe a competência do serviço.');
  const emissao = String(v('DATA_EMISSAO') || '');
  if (!emissao) throw negocio_('Informe a data de emissão.');
  const atesto = String(v('DATA_ATESTO') || '');
  if (atesto && atesto < emissao) throw negocio_('A data do atesto não pode ser antes da data de emissão.');
  const situacao = String(v('SITUACAO') || 'PENDENTE').toUpperCase().replace('Ç', 'C').replace('Ã', 'A');
  if (NOTAS.SITUACOES.indexOf(situacao) < 0) throw negocio_('Situação inválida. Use "Pendente" ou "Lançada".');
  dados.SITUACAO = situacao;
  let vencimento = String(v('VENCIMENTO') || '');
  if (!vencimento && atesto) vencimento = somarDias_(atesto, NOTAS.DIAS_VENCIMENTO);
  dados.VENCIMENTO = vencimento;
  if (vencimento && vencimento < emissao) throw negocio_('O vencimento não pode ser antes da data de emissão.');
  dados.HISTORICO_MV = historicoMv_(sei, contrato, competencia, atesto);

  // Nota em atraso: com a marca, a data em que chegou é obrigatória (não pode ser depois de hoje nem antes da emissão).
  const marca = String(v('CHEGOU_EM_ATRASO') || '').toUpperCase();
  const atrasada = marca === 'SIM' || marca === 'TRUE' || marca === 'S';
  dados.CHEGOU_EM_ATRASO = atrasada ? 'SIM' : 'NAO';
  if (atrasada) {
    const chegada = String(v('DATA_CHEGADA') || '').trim();
    if (!chegada) throw negocio_('Nota em atraso: informe a data em que a nota chegou.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(chegada)) throw negocio_('Data em que chegou: informe uma data válida.');
    if (chegada > String(agora_()).slice(0, 10)) throw negocio_('A data em que a nota chegou não pode ser depois de hoje.');
    if (chegada < emissao) throw negocio_('A data em que a nota chegou não pode ser antes da data de emissão.');
    dados.DATA_CHEGADA = chegada;
  } else {
    dados.DATA_CHEGADA = '';
  }

  // Mesma NF do mesmo fornecedor não entra duas vezes (nota inativa não conta).
  const chave = num.toLowerCase();
  // (A importação por planilha já conferiu isto com um índice; repetir aqui, linha a linha, seria lento.)
  const repetida = !_importando && ler_('NOTAS_FISCAIS').some(function (n) {
    return (!atual || n.ID !== atual.ID) && n.FORNECEDOR_ID === fornecedorId && String(n.NUMERO_NF).trim().toLowerCase() === chave && n.STATUS === 'ATIVO';
  });
  if (repetida) throw negocio_('Já existe uma nota com o número ' + num + ' para este fornecedor.');
}

function executarNota_(trabalho) {
  const cad = { campos: NOTAS.CAMPOS };
  try {
    return trabalho();
  } catch (e) {
    if (e && e.name === 'Error' && !e.codigo) throw negocio_(mensagemAmigavel_(cad, e.message));
    throw e;
  }
}

function notaPublica_(r) {
  const saida = { ID: r.ID, STATUS: r.STATUS, ATUALIZADO_EM: r.ATUALIZADO_EM, ATUALIZADO_POR: r.ATUALIZADO_POR, CRIADO_EM: r.CRIADO_EM, CRIADO_POR: r.CRIADO_POR };
  ['TOTAL_RETENCOES', 'VALOR_LIQUIDO', 'HISTORICO_MV'].concat(NOTAS.ENTRADA).forEach(function (n) { saida[n] = r[n]; });
  return saida;
}

function referenciasDaNota_() {
  return opcoesDeReferencia_({ tabela: 'NOTAS_FISCAIS', campos: NOTAS.CAMPOS });
}

function gravarImpostosDaNota_(notaId, calculo, usuario) {
  linhasGravadasDaNota_(notaId).forEach(function (g) { inativar_('NOTA_IMPOSTOS', g.ID, usuario); });
  // Todos os impostos da nota são gravados juntos, em uma ida só à planilha.
  inserirLote_('NOTA_IMPOSTOS', calculo.itens.map(function (i) {
    return { NOTA_ID: notaId, IMPOSTO_ID: i.IMPOSTO_ID, BASE_CALCULO: i.BASE_CALCULO === null ? '' : i.BASE_CALCULO,
      ALIQUOTA: i.ALIQUOTA, VALOR_IMPOSTO: i.VALOR_IMPOSTO, ORIGEM_BASE: i.ORIGEM_BASE };
  }), usuario, false);
}

function totaisDaNota_(calculo) {
  return { TOTAL_RETENCOES: calculo.totalRetencoes, VALOR_LIQUIDO: calculo.valorLiquido, VALOR_BRUTO: calculo.valorBruto, DEDUCOES_INSS: calculo.deducoes };
}

// A lista traz, em cada nota, o valor de cada imposto retido (para mostrar todas as retenções).
function acaoNotasListar_(ctx, d) {
  const porNota = {};
  const sigla = {};
  ler_('IMPOSTOS').forEach(function (i) { sigla[i.ID] = i.SIGLA; });
  ler_('NOTA_IMPOSTOS').forEach(function (o) {
    if (o.STATUS !== 'ATIVO') return;
    (porNota[o.NOTA_ID] = porNota[o.NOTA_ID] || []).push({ SIGLA: sigla[o.IMPOSTO_ID] || '?', VALOR_IMPOSTO: o.VALOR_IMPOSTO, BASE_CALCULO: o.BASE_CALCULO, ALIQUOTA: o.ALIQUOTA });
  });
  const registros = ler_('NOTAS_FISCAIS').map(function (r) {
    const n = notaPublica_(r);
    n.impostos = (porNota[r.ID] || []).sort(function (a, b) { return a.SIGLA.localeCompare(b.SIGLA); });
    return n;
  }).sort(function (a, b) {
    return String(b.COMPETENCIA).localeCompare(String(a.COMPETENCIA)) || String(b.DATA_EMISSAO).localeCompare(String(a.DATA_EMISSAO)) || b.ID.localeCompare(a.ID);
  });
  return { registros: registros, referencias: referenciasDaNota_() };
}

// Sem ID: só as listas de escolha (para a tela de nova nota). Com ID: a nota, seus impostos e o histórico.
function acaoNotasObter_(ctx, d) {
  const saida = { referencias: referenciasDaNota_() };
  if (vazio_(d.ID)) return saida;
  const nota = obter_('NOTAS_FISCAIS', String(d.ID));
  if (!nota) throw negocio_('Nota não encontrada.');
  saida.nota = notaPublica_(nota);
  saida.impostos = linhasGravadasDaNota_(nota.ID).map(function (g) {
    return { ID: g.ID, IMPOSTO_ID: g.IMPOSTO_ID, SIGLA: g.SIGLA, BASE_CALCULO: g.BASE_CALCULO, ALIQUOTA: g.ALIQUOTA, VALOR_IMPOSTO: g.VALOR_IMPOSTO, ORIGEM_BASE: g.ORIGEM_BASE };
  });
  saida.historico = historicoDoRegistro_('NOTAS_FISCAIS', nota.ID);
  return saida;
}

// Histórico de um registro. A aba HISTORICO só cresce e guarda textos longos (ANTES e DEPOIS);
// por isso lê só as colunas curtas, e não a aba inteira. (Antes isto levava quase 3 segundos.)
function historicoDoRegistro_(tabela, registroId) {
  const aba = aba_('HISTORICO');
  const ultima = aba.getLastRow();
  if (ultima < 2) return [];
  const def = def_('HISTORICO');
  const n = ultima - 1;
  const meio = aba.getRange(2, 2, n, 4).getValues();   // DATA_HORA, TABELA, REGISTRO_ID, ACAO
  const achados = [];
  for (let i = 0; i < meio.length; i++) {
    if (String(meio[i][1]) === tabela && String(meio[i][2]) === registroId) achados.push(i);
  }
  if (!achados.length) return [];
  const quem = aba.getRange(2, 8, n, 1).getValues();   // USUARIO
  return achados.map(function (i) {
    return { DATA_HORA: lerValor_(def.colunas[1], meio[i][0]), ACAO: String(meio[i][3]), USUARIO: String(quem[i][0]) };
  }).sort(function (a, b) { return String(b.DATA_HORA).localeCompare(String(a.DATA_HORA)); });
}

// Mostra o cálculo sem gravar. Erros de preenchimento voltam como "problema" (a tela mostra no lugar).
function acaoNotasCalcular_(ctx, d) {
  const atual = vazio_(d.ID) ? null : obter_('NOTAS_FISCAIS', String(d.ID));
  const dados = dadosDaNota_(d.dados);
  dados.bases = d.bases;
  dados.aliquotaIss = d.aliquotaIss;
  try {
    return resolverCalculo_(dados, atual, false);
  } catch (e) {
    if (e && e.name === 'Error') return { problema: e.codigo ? e.message : mensagemAmigavel_({ campos: NOTAS.CAMPOS }, e.message) };
    throw e;
  }
}

function acaoNotasCriar_(ctx, d) {
  const dados = dadosDaNota_(d.dados);
  return executarNota_(function () {
    conferirNota_(dados, null);
    dados.bases = d.bases;
    dados.aliquotaIss = d.aliquotaIss;
    const calculo = resolverCalculo_(dados, null, true);
    delete dados.bases;
    delete dados.aliquotaIss;
    Object.assign(dados, totaisDaNota_(calculo));
    const nova = inserir_('NOTAS_FISCAIS', dados, ctx.usuario.EMAIL);
    gravarImpostosDaNota_(nova.ID, calculo, ctx.usuario.EMAIL);
    sincronizarDiarioComNotas_(nova.PROCESSO_SEI, ctx.usuario.EMAIL);
    log_('INFO', 'NOTA_CRIADA', nova.ID, ctx.usuario.EMAIL);
    return { registro: notaPublica_(nova) };
  });
}

function acaoNotasAtualizar_(ctx, d) {
  const atual = obter_('NOTAS_FISCAIS', String(d.ID || ''));
  if (!atual) throw negocio_('Nota não encontrada.');
  if (atual.STATUS !== 'ATIVO') throw negocio_('Esta nota está inativa. Reative antes de alterar.');
  const dados = dadosDaNota_(d.dados);
  return executarNota_(function () {
    conferirNota_(dados, atual);
    dados.bases = d.bases;
    dados.aliquotaIss = d.aliquotaIss;
    const calculo = resolverCalculo_(dados, atual, true);
    delete dados.bases;
    delete dados.aliquotaIss;
    Object.assign(dados, totaisDaNota_(calculo));
    const nova = atualizar_('NOTAS_FISCAIS', atual.ID, dados, ctx.usuario.EMAIL);
    if (!calculo.congelado) gravarImpostosDaNota_(atual.ID, calculo, ctx.usuario.EMAIL);
    sincronizarDiarioComNotas_(atual.PROCESSO_SEI, ctx.usuario.EMAIL);
    sincronizarDiarioComNotas_(nova.PROCESSO_SEI, ctx.usuario.EMAIL);
    log_('INFO', 'NOTA_ALTERADA', nova.ID, ctx.usuario.EMAIL);
    return { registro: notaPublica_(nova) };
  });
}

// Troca só a situação: PENDENTE ou LANCADA (lançada no MV).
function acaoNotasSituacao_(ctx, d) {
  const atual = obter_('NOTAS_FISCAIS', String(d.ID || ''));
  if (!atual) throw negocio_('Nota não encontrada.');
  if (atual.STATUS !== 'ATIVO') throw negocio_('Esta nota está inativa. Reative antes de alterar.');
  const situacao = String(d.situacao || '').toUpperCase().replace('Ç', 'C').replace('Ã', 'A');
  if (NOTAS.SITUACOES.indexOf(situacao) < 0) throw negocio_('Situação inválida.');
  if (situacao === atual.SITUACAO) return { registro: notaPublica_(atual) };
  const nova = atualizar_('NOTAS_FISCAIS', atual.ID, { SITUACAO: situacao }, ctx.usuario.EMAIL);
  sincronizarDiarioComNotas_(nova.PROCESSO_SEI, ctx.usuario.EMAIL);
  log_('INFO', 'NOTA_SITUACAO', nova.ID + ' ' + situacao, ctx.usuario.EMAIL);
  return { registro: notaPublica_(nova) };
}

function acaoNotasInativar_(ctx, d) {
  const atual = obter_('NOTAS_FISCAIS', String(d.ID || ''));
  if (!atual) throw negocio_('Nota não encontrada.');
  if (atual.STATUS === 'INATIVO') return { registro: notaPublica_(atual) };
  const nova = inativar_('NOTAS_FISCAIS', atual.ID, ctx.usuario.EMAIL);
  sincronizarDiarioComNotas_(nova.PROCESSO_SEI, ctx.usuario.EMAIL);
  log_('INFO', 'NOTA_INATIVADA', nova.ID, ctx.usuario.EMAIL);
  return { registro: notaPublica_(nova) };
}

function acaoNotasReativar_(ctx, d) {
  const atual = obter_('NOTAS_FISCAIS', String(d.ID || ''));
  if (!atual) throw negocio_('Nota não encontrada.');
  if (atual.STATUS === 'ATIVO') return { registro: notaPublica_(atual) };
  return executarNota_(function () {
    const repetida = ler_('NOTAS_FISCAIS').some(function (n) {
      return n.ID !== atual.ID && n.FORNECEDOR_ID === atual.FORNECEDOR_ID && String(n.NUMERO_NF).trim().toLowerCase() === String(atual.NUMERO_NF).trim().toLowerCase() && n.STATUS === 'ATIVO';
    });
    if (repetida) throw negocio_('Já existe uma nota com o número ' + atual.NUMERO_NF + ' para este fornecedor.');
    const nova = reativar_('NOTAS_FISCAIS', atual.ID, ctx.usuario.EMAIL);
    sincronizarDiarioComNotas_(nova.PROCESSO_SEI, ctx.usuario.EMAIL);
    log_('INFO', 'NOTA_REATIVADA', nova.ID, ctx.usuario.EMAIL);
    return { registro: notaPublica_(nova) };
  });
}

// Dados da nota na ordem da tela de lançamento do MV (sistema de controle auxiliar do SoulMV).
function acaoNotasMv_(ctx, d) {
  const nota = obter_('NOTAS_FISCAIS', String(d.ID || ''));
  if (!nota) throw negocio_('Nota não encontrada.');
  // Base de cálculo de cada imposto da nota (só os que estão ativos). Sem o imposto na nota: 0,00.
  const siglaPorId = {};
  ler_('IMPOSTOS').forEach(function (i) { siglaPorId[i.ID] = String(i.SIGLA).toUpperCase(); });
  const base = { INSS: 0, IRRF: 0, ISS: 0 };
  // PIS, COFINS e CSLL: a base só aparece (e entra no "Copiar tudo") quando a nota tem o imposto.
  const EXTRAS_MV = ['PIS', 'COFINS', 'CSLL'];
  const extra = {};
  ler_('NOTA_IMPOSTOS').forEach(function (o) {
    if (o.NOTA_ID !== nota.ID || o.STATUS !== 'ATIVO') return;
    const sg = siglaPorId[o.IMPOSTO_ID];
    if (Object.prototype.hasOwnProperty.call(base, sg) && !vazio_(o.BASE_CALCULO)) base[sg] += Number(o.BASE_CALCULO) || 0;
    if (EXTRAS_MV.indexOf(sg) >= 0) extra[sg] = (extra[sg] || 0) + (vazio_(o.BASE_CALCULO) ? 0 : Number(o.BASE_CALCULO) || 0);
  });
  const basesExtras = EXTRAS_MV.filter(function (sg) { return extra[sg] !== undefined; }).map(function (sg) {
    return { rotulo: (sg === 'PIS' ? 'Base do ' : 'Base da ') + sg + ' (R$)', valor: numeroBr_(dinheiro_(extra[sg])) };
  });
  const forn = obter_('FORNECEDORES', nota.FORNECEDOR_ID) || {};
  const serv = obter_('SERVICOS', nota.SERVICO_ID) || null;
  const ofi = nota.OFICINA_ID ? obter_('OFICINAS', nota.OFICINA_ID) : null;
  const cc = nota.CENTRO_CUSTO_ID ? obter_('CENTROS_CUSTO', nota.CENTRO_CUSTO_ID) : null;
  const avisos = [];
  if (vazio_(forn.COD_MV)) avisos.push('O fornecedor não tem código do MV cadastrado.');
  if (!nota.VENCIMENTO) avisos.push('A nota não tem data de vencimento.');
  if (!ofi) avisos.push('A nota não tem oficina.');
  if (nota.STATUS !== 'ATIVO') avisos.push('Esta nota está inativa.');
  // "valor" é o que se copia (só o número); "descricao" aparece ao lado, só para conferir.
  const par = function (codigo, descricao) { return { valor: codigo === '' || codigo === undefined ? '' : String(codigo), descricao: codigo === '' || codigo === undefined ? '' : (descricao || '') }; };
  const campo = function (rotulo, v, d) { return { rotulo: rotulo, valor: v, descricao: d || '' }; };
  const pf = par(forn.COD_MV, forn.RAZAO_SOCIAL), ps = serv ? par(serv.CODIGO, serv.DESCRICAO) : par('', ''), pc = cc ? par(cc.CODIGO, cc.DESCRICAO) : par('', '');
  return {
    nota: { ID: nota.ID, NUMERO_NF: nota.NUMERO_NF, SITUACAO: nota.SITUACAO },
    campos: [
      { rotulo: 'Nº da Oficina', valor: ofi ? String(ofi.CODIGO) : '' },
      { rotulo: 'Nº de Processo SEI', valor: nota.PROCESSO_SEI },
      { rotulo: 'Nrº de Doc', valor: nota.NUMERO_NF },
      campo('Nrº Fornecedor', pf.valor, pf.descricao),
      { rotulo: 'Dt de Emissão', valor: dataBr_(nota.DATA_EMISSAO) },
      { rotulo: 'Vlr total da NF', valor: numeroBr_(nota.VALOR_BRUTO) },
      { rotulo: 'Vlr líquido da NF', valor: numeroBr_(nota.VALOR_LIQUIDO) },
      { rotulo: 'Base do INSS (R$)', valor: numeroBr_(dinheiro_(base.INSS)) },
      { rotulo: 'Base do IRRF (R$)', valor: numeroBr_(dinheiro_(base.IRRF)) },
      { rotulo: 'Base do ISS (R$)', valor: numeroBr_(dinheiro_(base.ISS)) }
    ].concat(basesExtras, [
      { rotulo: 'Fornecedor é contribuinte da CPRB?', valor: forn.CPRB === 'SIM' ? 'Sim' : 'Não', soInformacao: true },
      { rotulo: 'Observações', valor: nota.CONTRATO },
      campo('Código de Serviço', ps.valor, ps.descricao),
      campo('Código do CC', pc.valor, pc.descricao),
      { rotulo: 'Data de Vencimento', valor: dataBr_(nota.VENCIMENTO) },
      { rotulo: 'Observação', valor: nota.HISTORICO_MV }
    ]),
    avisos: avisos
  };
}


/* ============================================================================
 * 15. DIÁRIO
 *  Todo dia chegam processos que precisam ser lançados. O Diário registra cada um
 *  (Nº do SEI, data, fornecedor) e distribui entre os colaboradores.
 *
 *  Regra de distribuição (revezamento, desde a versão 2.6): vai para quem está HÁ MAIS TEMPO
 *  sem receber, entre os marcados em "quem recebe hoje". Quem nunca recebeu vem primeiro.
 *  Quem fica fora (férias, folga, recesso) não acumula processos para receber na volta:
 *  só entra de novo na roda. Uma troca manual de colaborador conta como a vez de quem recebeu.
 *  A contagem do mês (CARGA) continua só para informação.
 *
 *  Ligação com as notas: o Diário e as notas são independentes, mas a situação
 *  (Pendente / Lançada) é a mesma nos dois, ligada pelo Nº do SEI:
 *   - mudou a situação da nota  -> o Diário do mesmo SEI segue (Lançada só quando TODAS as notas ativas do SEI estão lançadas);
 *   - mudou a situação no Diário -> as notas ativas do mesmo SEI seguem.
 * ========================================================================== */

function digitosSei_(s) { return String(s === null || s === undefined ? '' : s).replace(/\D/g, ''); }

function nfChave_(x) { return String(x === undefined || x === null ? '' : x).trim().toLowerCase(); }

// Notas que pertencem a esta linha do Diário. Linha de rateio: só a nota de mesmo número. Linha comum: todas as do SEI.
function notasDaLinha_(linha, notas) {
  if (!linha.RATEIO_ID || vazio_(linha.NUMERO_NF)) return notas;
  const chave = nfChave_(linha.NUMERO_NF);
  return notas.filter(function (n) { return nfChave_(n.NUMERO_NF) === chave; });
}
// Situação que a linha deve ter pelas notas lançadas (null = sem nota: fica como está).
function situacaoDaLinhaDiario_(linha) {
  if (linha.RATEIO_ID && !vazio_(linha.NUMERO_NF)) {
    const notas = notasDaLinha_(linha, notasAtivasDoSei_(linha.PROCESSO_SEI));
    if (!notas.length) return null;
    return notas.every(function (n) { return n.SITUACAO === 'LANCADA'; }) ? 'LANCADA' : 'PENDENTE';
  }
  return situacaoPelasNotas_(linha.PROCESSO_SEI);
}

function notasAtivasDoSei_(sei) {
  const d = digitosSei_(sei);
  if (!d) return [];
  return ler_('NOTAS_FISCAIS').filter(function (n) { return n.STATUS === 'ATIVO' && digitosSei_(n.PROCESSO_SEI) === d; });
}

// Situação que as notas ativas do SEI indicam (null se não há nota).
function situacaoPelasNotas_(sei) {
  const notas = notasAtivasDoSei_(sei);
  if (!notas.length) return null;
  return notas.every(function (n) { return n.SITUACAO === 'LANCADA'; }) ? 'LANCADA' : 'PENDENTE';
}

function diarioAtivoDoSei_(sei, exceto) {
  const d = digitosSei_(sei);
  if (!d) return [];
  return ler_('DIARIO').filter(function (r) { return r.STATUS === 'ATIVO' && digitosSei_(r.PROCESSO_SEI) === d && (!exceto || r.ID !== exceto); });
}

// Outro registro do mesmo SEI que impede a gravação. As outras linhas do MESMO rateio não contam (o processo é repartido de propósito).
function diarioConflitoDoSei_(sei, atual) {
  return diarioAtivoDoSei_(sei, atual ? atual.ID : '').filter(function (r) {
    return !(atual && atual.RATEIO_ID && r.RATEIO_ID === atual.RATEIO_ID);
  })[0];
}

// Notas -> Diário
function sincronizarDiarioComNotas_(sei, usuario) {
  diarioAtivoDoSei_(sei).forEach(function (r) {
    const situacao = situacaoDaLinhaDiario_(r);
    if (situacao && r.SITUACAO !== situacao) atualizar_('DIARIO', r.ID, { SITUACAO: situacao }, usuario);
  });
}

function nomeDoColaborador_(id) {
  const c = obter_('COLABORADORES', id);
  return c ? c.NOME : id;
}

// Quem recebe o próximo processo: menor carga no mês; empate: quem recebeu há mais tempo; depois pela ordem do cadastro.
function rankingDeColaboradores_(dataIso, presentes) {
  const mes = String(dataIso).slice(0, 7);
  const cargas = {}, ultimo = {};
  // "ultimo": a vez mais recente de cada pessoa = maior número de distribuição (ATRIBUIDO_SEQ);
  // linhas antigas sem esse número valem 0 e desempatam pelo ID (ordem em que foram criadas).
  const depois = function (r, u) { const s = Number(r.ATRIBUIDO_SEQ) || 0; return !u || s > u.SEQ || (s === u.SEQ && String(r.ID) > u.ID); };
  ler_('DIARIO').filter(function (r) { return r.STATUS === 'ATIVO'; }).forEach(function (r) {
    if (String(r.DATA).slice(0, 7) === mes) cargas[r.COLABORADOR_ID] = (cargas[r.COLABORADOR_ID] || 0) + 1;
    if (depois(r, ultimo[r.COLABORADOR_ID])) ultimo[r.COLABORADOR_ID] = { SEQ: Number(r.ATRIBUIDO_SEQ) || 0, ID: String(r.ID) };
  });
  const lista = ler_('COLABORADORES').filter(function (c) { return c.STATUS === 'ATIVO'; }).map(function (c) {
    return { ID: c.ID, NOME: c.NOME, CARGA: cargas[c.ID] || 0, ULTIMO: ultimo[c.ID] || null, RECEBE: !presentes || presentes.indexOf(c.ID) >= 0 };
  });
  // revezamento: quem nunca recebeu primeiro; depois quem está há mais tempo sem receber
  const fila = lista.filter(function (c) { return c.RECEBE; }).sort(function (a, b) {
    if (!a.ULTIMO || !b.ULTIMO) return (a.ULTIMO ? 1 : 0) - (b.ULTIMO ? 1 : 0) || a.ID.localeCompare(b.ID);
    return a.ULTIMO.SEQ - b.ULTIMO.SEQ || a.ULTIMO.ID.localeCompare(b.ULTIMO.ID) || a.ID.localeCompare(b.ID);
  });
  return { lista: lista, fila: fila };
}

function escolherColaborador_(dataIso, presentes) {
  const r = rankingDeColaboradores_(dataIso, presentes);
  if (!r.lista.length) throw negocio_('Cadastre os colaboradores em Manutenção antes de distribuir os processos.');
  if (!r.fila.length) throw negocio_('Marque pelo menos um colaborador em "Quem recebe hoje".');
  return r.fila[0];
}

function dadosDoDiario_(dados) {
  const saida = {};
  ['PROCESSO_SEI', 'DATA', 'FORNECEDOR_ID', 'COLABORADOR_ID', 'NUMERO_NF'].forEach(function (n) {
    if (dados && Object.prototype.hasOwnProperty.call(dados, n)) saida[n] = dados[n];
  });
  return saida;
}

function conferirDiario_(dados, atual) {
  const v = function (n) { return dados[n] !== undefined ? dados[n] : (atual ? atual[n] : ''); };
  const sei = String(v('PROCESSO_SEI') || '').trim();
  if (!sei) throw negocio_('Preencha o Nº do SEI.');
  if (!FORMATO_SEI.test(sei)) throw negocio_('Nº do SEI: use o formato 00000-00000000/0000-00. Exemplo: 04016-00130700/2026-57.');
  dados.PROCESSO_SEI = sei;
  const data = String(v('DATA') || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw negocio_('Informe a data do processo.');
  dados.DATA = data;
  const fornecedorId = String(v('FORNECEDOR_ID') || '');
  if (!fornecedorId) throw negocio_('Escolha o fornecedor.');
  const fornecedor = obter_('FORNECEDORES', fornecedorId);
  if (!fornecedor) throw negocio_('Fornecedor não encontrado.');
  if ((!atual || fornecedorId !== atual.FORNECEDOR_ID) && fornecedor.STATUS !== 'ATIVO') throw negocio_('Este fornecedor está inativo.');
  dados.FORNECEDOR_ID = fornecedorId;
  const outro = diarioConflitoDoSei_(sei, atual);
  if (outro) throw negocio_('O processo ' + sei + ' já está no Diário (dia ' + dataBr_(outro.DATA) + ', ' + nomeDoColaborador_(outro.COLABORADOR_ID) + ').');
}

function nomesPorEmail_() {
  const nomes = {};
  ler_('USUARIOS').forEach(function (u) { nomes[String(u.EMAIL).toLowerCase()] = u.NOME; });
  return nomes;
}

// "Registrado por": quem cadastrou a(s) nota(s) do processo. Vários nomes se mais de uma pessoa cadastrou notas do mesmo SEI.
function registradoPor_(notas, nomes) {
  const lista = [];
  notas.forEach(function (n) {
    const email = String(n.CRIADO_POR || '').toLowerCase();
    if (!email) return;
    const nome = nomes[email] || n.CRIADO_POR;
    if (lista.indexOf(nome) < 0) lista.push(nome);
  });
  return lista.join(', ');
}

function diarioPublico_(r, notasPorSei, nomes) {
  const k = digitosSei_(r.PROCESSO_SEI);
  const notas = notasDaLinha_(r, notasPorSei ? (notasPorSei[k] || []) : notasAtivasDoSei_(r.PROCESSO_SEI).map(function (n) { return { ID: n.ID, NUMERO_NF: n.NUMERO_NF, SITUACAO: n.SITUACAO, CRIADO_POR: n.CRIADO_POR }; }));
  return { ID: r.ID, STATUS: r.STATUS, PROCESSO_SEI: r.PROCESSO_SEI, DATA: r.DATA, FORNECEDOR_ID: r.FORNECEDOR_ID, COLABORADOR_ID: r.COLABORADOR_ID,
    SITUACAO: r.SITUACAO, ATUALIZADO_EM: r.ATUALIZADO_EM, RATEIO_ID: r.RATEIO_ID || '', RATEIO_PARTE: Number(r.RATEIO_PARTE) || 0, RATEIO_TOTAL: Number(r.RATEIO_TOTAL) || 0, NUMERO_NF: r.NUMERO_NF || '', NOTAS: notas.map(function (n) { return { ID: n.ID, NUMERO_NF: n.NUMERO_NF, SITUACAO: n.SITUACAO }; }),
    REGISTRADO_POR: registradoPor_(notas, nomes || nomesPorEmail_()) };
}

function acaoDiarioListar_(ctx, d) {
  const porSei = {};
  const nomes = nomesPorEmail_();
  ler_('NOTAS_FISCAIS').filter(function (n) { return n.STATUS === 'ATIVO'; }).forEach(function (n) {
    const k = digitosSei_(n.PROCESSO_SEI);
    if (k) (porSei[k] = porSei[k] || []).push({ ID: n.ID, NUMERO_NF: n.NUMERO_NF, SITUACAO: n.SITUACAO, CRIADO_POR: n.CRIADO_POR });
  });
  const registros = ler_('DIARIO').map(function (r) { return diarioPublico_(r, porSei, nomes); }).sort(function (a, b) {
    return String(b.DATA).localeCompare(String(a.DATA)) || b.ID.localeCompare(a.ID);
  });
  return { registros: registros, referencias: opcoesDeReferencia_({ tabela: 'DIARIO', campos: [{ n: 'FORNECEDOR_ID' }, { n: 'COLABORADOR_ID' }] }) };
}

// Carga de cada colaborador no mês da data e quem seria o próximo. "presentes" = quem recebe hoje (lista de IDs).
function acaoDiarioCargas_(ctx, d) {
  const data = /^\d{4}-\d{2}-\d{2}$/.test(String(d.data || '')) ? String(d.data) : String(agora_()).slice(0, 10);
  const presentes = Array.isArray(d.presentes) ? d.presentes.map(String) : null;
  const r = rankingDeColaboradores_(data, presentes);
  const proximo = r.fila.length ? r.fila[0].ID : '';
  return { mes: data.slice(0, 7), proximo: proximo,
    colaboradores: r.lista.map(function (c) { return { ID: c.ID, NOME: c.NOME, CARGA: c.CARGA, RECEBE: c.RECEBE, PROXIMO: c.ID === proximo }; }) };
}

function executarDiario_(trabalho) {
  const cad = { campos: [{ n: 'PROCESSO_SEI', rotulo: 'Nº do SEI' }, { n: 'DATA', rotulo: 'Data' }, { n: 'FORNECEDOR_ID', rotulo: 'Fornecedor' }, { n: 'COLABORADOR_ID', rotulo: 'Colaborador' }] };
  try {
    return trabalho();
  } catch (e) {
    if (e && e.name === 'Error' && !e.codigo) throw negocio_(mensagemAmigavel_(cad, e.message));
    throw e;
  }
}

// Número da última distribuição feita no Diário (0 se nunca houve). Cada distribuição nova usa o próximo número.
function ultimaDistribuicao_() {
  let maior = 0;
  ler_('DIARIO').forEach(function (r) { const x = Number(r.ATRIBUIDO_SEQ); if (x > maior) maior = x; });
  return maior;
}

/* ---- Avisos do Diário: o usuário ligado a um colaborador fica sabendo dos processos novos ---- */
const MAX_AVISOS = 30;

function colaboradorDoUsuario_(usuario) {
  if (!usuario || !usuario.ID) return null;
  return ler_('COLABORADORES').filter(function (c) { return c.STATUS === 'ATIVO' && c.USUARIO_ID === usuario.ID; })[0] || null;
}

// Consulta leve (o navegador chama de tempos em tempos). Só mostra processos distribuídos por OUTRA pessoa, depois do último aviso visto.
function acaoAvisosMeus_(ctx, d) {
  const col = colaboradorDoUsuario_(ctx.usuario);
  if (!col) return { vinculado: false, novos: [], total: 0 };
  const visto = Number(col.AVISO_VISTO_SEQ) || 0;
  const eu = String(ctx.usuario.EMAIL).toLowerCase();
  const forn = {};
  ler_('FORNECEDORES').forEach(function (f) { forn[f.ID] = f.RAZAO_SOCIAL; });
  const todos = ler_('DIARIO').filter(function (r) {
    return r.STATUS === 'ATIVO' && r.COLABORADOR_ID === col.ID && Number(r.ATRIBUIDO_SEQ) > visto &&
      String(r.ATRIBUIDO_POR || '').toLowerCase() !== eu;
  }).sort(function (a, b) { return Number(a.ATRIBUIDO_SEQ) - Number(b.ATRIBUIDO_SEQ); });
  // "ate": até onde o usuário viu. Se ele mesmo distribuiu processos depois, o número sobe junto.
  const ate = ultimaDistribuicao_();
  return { vinculado: true, colaborador: col.NOME, total: todos.length, ate: ate,
    novos: todos.slice(-MAX_AVISOS).map(function (r) { return { ID: r.ID, PROCESSO_SEI: r.PROCESSO_SEI, DATA: r.DATA, FORNECEDOR: forn[r.FORNECEDOR_ID] || '', ATRIBUIDO_EM: r.ATRIBUIDO_EM, SEQ: Number(r.ATRIBUIDO_SEQ) }; }) };
}

// O usuário viu os avisos: marca até onde. Não deixa registro no histórico (seria só ruído).
function acaoAvisosVisto_(ctx, d) {
  const col = colaboradorDoUsuario_(ctx.usuario);
  if (!col) return { vinculado: false };
  const ultima = ultimaDistribuicao_();
  const pedido = Number(d.ate);
  const novo = isFinite(pedido) && pedido >= 0 ? Math.min(Math.floor(pedido), ultima) : ultima;   // nunca passa do que já existe
  if (novo > (Number(col.AVISO_VISTO_SEQ) || 0)) alterar_('COLABORADORES', col.ID, { AVISO_VISTO_SEQ: novo }, ctx.usuario.EMAIL, 'SEM_HISTORICO');
  return { vinculado: true };
}

const RATEIO_MAXIMO = 50;

function acaoDiarioCriar_(ctx, d) {
  const dados = dadosDoDiario_(d.dados);
  return executarDiario_(function () {
    conferirDiario_(dados, null);
    const presentes = Array.isArray(d.presentes) ? d.presentes.map(String) : null;
    const rateio = d.rateio === true || d.rateio === 'true';
    const automatico = vazio_(dados.COLABORADOR_ID);
    let vezes = 1;
    let numerosNf = [];
    if (rateio) {
      vezes = Number(d.repeticoes);
      if (!isFinite(vezes) || Math.floor(vezes) !== vezes || vezes < 2) throw negocio_('Rateio: informe o número de repetições (no mínimo 2).');
      if (vezes > RATEIO_MAXIMO) throw negocio_('Rateio: o máximo é ' + RATEIO_MAXIMO + ' repetições.');
      if (!automatico) throw negocio_('No rateio, deixe o colaborador em "Automático". O sistema divide as repetições entre quem recebe hoje.');
      const lista = Array.isArray(d.numerosNf) ? d.numerosNf.map(function (x) { return String(x === undefined || x === null ? '' : x).trim(); }) : [];
      if (lista.length !== vezes) throw negocio_('Rateio: informe o número da NF de cada uma das ' + vezes + ' repetições.');
      const faltando = lista.map(function (x, i) { return x ? 0 : i + 1; }).filter(Boolean);
      if (faltando.length) throw negocio_('Rateio: falta o número da NF na repetição ' + faltando.join(', ') + '.');
      const vistosNf = {};
      lista.forEach(function (x, i) {
        if (x.length > 40) throw negocio_('Rateio: o número da NF da repetição ' + (i + 1) + ' é grande demais.');
        const k = nfChave_(x);
        if (vistosNf[k]) throw negocio_('Rateio: o número da NF ' + x + ' aparece nas repetições ' + vistosNf[k] + ' e ' + (i + 1) + '. Cada linha precisa de uma NF diferente.');
        vistosNf[k] = i + 1;
      });
      numerosNf = lista;
    }
    if (!automatico) {
      const c = obter_('COLABORADORES', String(dados.COLABORADOR_ID));
      if (!c) throw negocio_('Colaborador não encontrado.');
      if (c.STATUS !== 'ATIVO') throw negocio_('Este colaborador está inativo.');
    }
    const sequenciaInicial = ultimaDistribuicao_() + 1;
    const rateioId = rateio ? 'RAT-' + sequenciaInicial : '';
    const registros = [];
    const porPessoa = {};                       // quantas linhas cada pessoa recebeu (na ordem em que aparecem)
    for (let i = 0; i < vezes; i++) {
      const linha = Object.assign({}, dados);
      // cada linha segue o revezamento; a linha recém-gravada já conta como a vez da pessoa
      if (automatico) linha.COLABORADOR_ID = escolherColaborador_(linha.DATA, presentes).ID;
      if (rateio) { linha.RATEIO_ID = rateioId; linha.NUMERO_NF = numerosNf[i]; }
      linha.SITUACAO = situacaoDaLinhaDiario_(linha) || 'PENDENTE';
      linha.ATRIBUIDO_EM = agora_();
      linha.ATRIBUIDO_SEQ = ultimaDistribuicao_() + 1;
      linha.ATRIBUIDO_POR = ctx.usuario.EMAIL;
      if (rateio) { linha.RATEIO_PARTE = i + 1; linha.RATEIO_TOTAL = vezes; }
      const novo = inserir_('DIARIO', linha, ctx.usuario.EMAIL);
      registros.push(novo);
      porPessoa[novo.COLABORADOR_ID] = (porPessoa[novo.COLABORADOR_ID] || 0) + 1;
      avisarPush_(novo.COLABORADOR_ID, ctx);
    }
    const primeiro = registros[0];
    log_('INFO', rateio ? 'DIARIO_RATEIO_CRIADO' : 'DIARIO_CRIADO', primeiro.ID, ctx.usuario.EMAIL);
    // Alerta (não barra): NF com o mesmo número e o mesmo fornecedor já registrada.
    const avisos = [];
    numerosNf.forEach(function (num) {
      const ja = ler_('NOTAS_FISCAIS').filter(function (n) { return n.STATUS === 'ATIVO' && n.FORNECEDOR_ID === dados.FORNECEDOR_ID && nfChave_(n.NUMERO_NF) === nfChave_(num); })[0];
      if (ja) avisos.push('A NF ' + num + ' deste fornecedor já está registrada em Notas fiscais' + (ja.PROCESSO_SEI && digitosSei_(ja.PROCESSO_SEI) !== digitosSei_(dados.PROCESSO_SEI) ? ' (processo ' + ja.PROCESSO_SEI + ')' : '') + '. Confira se não é repetida.');
    });
    const divisao = Object.keys(porPessoa).map(function (id) { return { colaborador: nomeDoColaborador_(id), quantidade: porPessoa[id] }; });
    return { registro: diarioPublico_(primeiro), registros: registros.map(function (r) { return diarioPublico_(r); }), automatico: automatico,
      colaborador: nomeDoColaborador_(primeiro.COLABORADOR_ID), rateio: rateio, repeticoes: vezes, divisao: divisao, avisos: avisos };
  });
}

function acaoDiarioAtualizar_(ctx, d) {
  const atual = obter_('DIARIO', String(d.ID || ''));
  if (!atual) throw negocio_('Registro do Diário não encontrado.');
  if (atual.STATUS !== 'ATIVO') throw negocio_('Este registro foi excluído. Restaure antes de alterar.');
  const dados = dadosDoDiario_(d.dados);
  return executarDiario_(function () {
    conferirDiario_(dados, atual);
    if (dados.COLABORADOR_ID !== undefined) {
      const c = obter_('COLABORADORES', String(dados.COLABORADOR_ID));
      if (!c) throw negocio_('Colaborador não encontrado.');
      if (c.STATUS !== 'ATIVO' && dados.COLABORADOR_ID !== atual.COLABORADOR_ID) throw negocio_('Este colaborador está inativo.');
    }
    if (atual.RATEIO_ID && dados.NUMERO_NF !== undefined) {
      dados.NUMERO_NF = String(dados.NUMERO_NF).trim();
      if (!dados.NUMERO_NF) throw negocio_('No rateio, o número da NF é obrigatório.');
      const irma = ler_('DIARIO').filter(function (r) { return r.STATUS === 'ATIVO' && r.RATEIO_ID === atual.RATEIO_ID && r.ID !== atual.ID && nfChave_(r.NUMERO_NF) === nfChave_(dados.NUMERO_NF); })[0];
      if (irma) throw negocio_('O número de NF ' + dados.NUMERO_NF + ' já está em outra linha deste rateio.');
    } else if (!atual.RATEIO_ID) {
      delete dados.NUMERO_NF;                   // fora do rateio a linha não tem número de NF
    }
    const pelasNotas = situacaoDaLinhaDiario_(Object.assign({}, atual, dados));
    if (pelasNotas) dados.SITUACAO = pelasNotas;
    const mudouColaborador = dados.COLABORADOR_ID !== undefined && String(dados.COLABORADOR_ID) !== String(atual.COLABORADOR_ID);
    if (mudouColaborador) {
      dados.ATRIBUIDO_EM = agora_();          // mudou de colaborador: conta como processo novo para quem recebeu
      dados.ATRIBUIDO_SEQ = ultimaDistribuicao_() + 1;
      dados.ATRIBUIDO_POR = ctx.usuario.EMAIL;
    }
    const novo = atualizar_('DIARIO', atual.ID, dados, ctx.usuario.EMAIL);
    if (mudouColaborador) avisarPush_(novo.COLABORADOR_ID, ctx);
    return { registro: diarioPublico_(novo) };
  });
}

// Diário -> notas: a situação escolhida vale também para as notas ativas do mesmo SEI.
function acaoDiarioSituacao_(ctx, d) {
  const atual = obter_('DIARIO', String(d.ID || ''));
  if (!atual) throw negocio_('Registro do Diário não encontrado.');
  if (atual.STATUS !== 'ATIVO') throw negocio_('Este registro foi excluído. Restaure antes de alterar.');
  const situacao = String(d.situacao || '').toUpperCase().replace('Ç', 'C').replace('Ã', 'A');
  if (NOTAS.SITUACOES.indexOf(situacao) < 0) throw negocio_('Situação inválida.');
  const novo = situacao === atual.SITUACAO ? atual : atualizar_('DIARIO', atual.ID, { SITUACAO: situacao }, ctx.usuario.EMAIL);
  let notas = 0;
  notasDaLinha_(atual, notasAtivasDoSei_(atual.PROCESSO_SEI)).forEach(function (n) {
    if (n.SITUACAO !== situacao) { atualizar_('NOTAS_FISCAIS', n.ID, { SITUACAO: situacao }, ctx.usuario.EMAIL); notas++; }
  });
  if (atual.RATEIO_ID) sincronizarDiarioComNotas_(atual.PROCESSO_SEI, ctx.usuario.EMAIL);
  return { registro: diarioPublico_(obter_('DIARIO', atual.ID)), notasAtualizadas: notas };
}

function acaoDiarioInativar_(ctx, d) {
  const atual = obter_('DIARIO', String(d.ID || ''));
  if (!atual) throw negocio_('Registro do Diário não encontrado.');
  if (atual.STATUS === 'INATIVO') return { registro: diarioPublico_(atual) };
  return { registro: diarioPublico_(inativar_('DIARIO', atual.ID, ctx.usuario.EMAIL)) };
}

function acaoDiarioReativar_(ctx, d) {
  const atual = obter_('DIARIO', String(d.ID || ''));
  if (!atual) throw negocio_('Registro do Diário não encontrado.');
  if (atual.STATUS === 'ATIVO') return { registro: diarioPublico_(atual) };
  const outro = diarioConflitoDoSei_(atual.PROCESSO_SEI, atual);
  if (outro) throw negocio_('O processo ' + atual.PROCESSO_SEI + ' já está no Diário (dia ' + dataBr_(outro.DATA) + ', ' + nomeDoColaborador_(outro.COLABORADOR_ID) + ').');
  const novo = reativar_('DIARIO', atual.ID, ctx.usuario.EMAIL);
  sincronizarDiarioComNotas_(novo.PROCESSO_SEI, ctx.usuario.EMAIL);
  return { registro: diarioPublico_(obter_('DIARIO', novo.ID)) };
}


/* ============================================================================
 * 16. IMPORTAÇÃO POR PLANILHA (só o administrador)
 * ----------------------------------------------------------------------------
 *  O administrador baixa o modelo (um arquivo .xlsx com uma aba para cada assunto),
 *  preenche e envia. O sistema primeiro CONFERE tudo, sem gravar nada, e mostra os
 *  erros por aba e por linha. Só grava se não houver nenhum erro.
 *
 *  Abas (nesta ordem): Impostos, Fornecedores, Serviços, Oficinas, Centros de custo,
 *  Colaboradores, Contratos, Tributação, Notas fiscais. O Diário não entra.
 *
 *  Regras:
 *   - O que já existe no sistema é PULADO, com aviso (nada é alterado).
 *     Chave de cada aba: Impostos = sigla; Fornecedores = CNPJ; Serviços, Oficinas e
 *     Centros = código; Colaboradores = nome; Contratos = número + fornecedor;
 *     Tributação = fornecedor + imposto + vigência; Notas = fornecedor + número da NF (nota ativa).
 *   - Linha repetida DENTRO do arquivo é erro.
 *   - Uma aba aponta para outra pela chave de negócio (CNPJ, sigla, código), nunca pelo ID.
 *   - Os percentuais são digitados em % (4,65) e o sistema guarda como fração (0,0465).
 *   - As notas passam pelas MESMAS conferências e pelo MESMO cálculo da tela de nova nota.
 *
 *  Como não grava nada na conferência: a conferência roda de verdade (mesmas funções da gravação),
 *  mas em "modo simulação" (_simulando): as linhas novas ficam só na memória do pedido.
 *  A gravação roda a simulação primeiro e, se deu zero erro, roda de novo valendo.
 *  Se algo parar no meio da gravação, basta enviar a mesma planilha de novo: o que já entrou é pulado.
 * ========================================================================== */

const IMP = {
  MAX_LINHAS: 5000,          // linhas de dados por aba
  MAX_ERROS: 300,            // erros devolvidos de uma vez (o resto só é contado)
  MAX_PEDIDO: 4000000,       // tamanho máximo do pedido de importação (em caracteres)
  MAX_SEGUNDOS_SIMULACAO: 150 // se a simulação passar disso, a gravação não começa (o limite do Google é de 6 minutos)
};

function ic_(k, rotulo, tipo, opcoes) {
  return Object.assign({ k: k, rotulo: rotulo, tipo: tipo }, opcoes || {});
}

const SIN_BASE = { 'VALOR BRUTO': 'BRUTO', 'VALOR BRUTO DA NOTA': 'BRUTO', 'INFORMADA NA NOTA': 'MANUAL', 'VALOR INFORMADO NA NOTA': 'MANUAL',
  'VALOR INFORMADO A MAO': 'MANUAL', 'INFORMADO A MAO': 'MANUAL', 'PERCENTUAL DO VALOR BRUTO': 'CALCULADA' };

// Layout do modelo. A tela monta o arquivo .xlsx a partir daqui (ação "importacao.modelo").
const IMPORTACAO = [
  { chave: 'impostos', aba: 'Impostos', titulo: 'Impostos', tabela: 'IMPOSTOS', cadastro: 'impostos',
    texto: 'Os impostos que o sistema calcula. A sigla não pode repetir.',
    colunas: [
      ic_('SIGLA', 'Sigla', 'texto', { req: true, ex: 'PIS', ajuda: 'Exemplo: INSS, ISS, IRRF, CSRF.' }),
      ic_('NOME', 'Nome', 'texto', { req: true, ex: 'Programa de Integração Social' }),
      ic_('ALIQUOTA_PADRAO', 'Alíquota padrão (%)', 'pct', { ex: '0,65', ajuda: 'Opcional. Digite sem o sinal de %. A alíquota de cada fornecedor fica na aba Tributação.' }),
      ic_('TIPO_CALCULO', 'Tipo de cálculo', 'lista', { lista: CFG.TIPOS_CALCULO, padrao: 'PERCENTUAL', ex: 'Percentual', ajuda: 'Se deixar em branco, vale Percentual (é o único tipo).' }),
      ic_('BASE_PADRAO', 'Base padrão', 'lista', { req: true, lista: CFG.TIPOS_BASE, sin: SIN_BASE, ex: 'Bruto', ajuda: 'Bruto = valor bruto da nota. Manual = informada em cada nota. Calculada = percentual do valor bruto.' }),
      ic_('RETIDO', 'Retido na nota?', 'sn', { req: true, ex: 'Sim', ajuda: 'Sim ou Não.' })
    ] },
  { chave: 'servicos', aba: 'Serviços', titulo: 'Serviços', tabela: 'SERVICOS', cadastro: 'servicos',
    texto: 'Os códigos de serviço do MV. O código não pode repetir.',
    colunas: [
      ic_('CODIGO', 'Código', 'texto', { req: true, ex: '101' }),
      ic_('DESCRICAO', 'Descrição', 'texto', { req: true, ex: 'Manutenção de equipamentos' }),
      ic_('TIPO', 'Tipo', 'texto', { ex: 'Serviço' }),
      ic_('ALIQUOTA_IRRF', 'Alíquota do IRRF (%)', 'pct', { ex: '1,5', ajuda: 'Opcional, só para consulta.' }),
      ic_('ALIQUOTA_INSS', 'Alíquota do INSS (%)', 'pct', { ex: '11', ajuda: 'Opcional, só para consulta.' }),
      ic_('ALIQUOTA_ISS', 'Alíquota do ISS (%)', 'pct', { ex: '5', ajuda: 'Opcional, só para consulta.' }),
      ic_('ALIQUOTA_CSRF', 'Alíquota do CSRF (%)', 'pct', { ex: '4,65', ajuda: 'Opcional, só para consulta.' })
    ] },
  { chave: 'oficinas', aba: 'Oficinas', titulo: 'Oficinas', tabela: 'OFICINAS', cadastro: 'oficinas',
    texto: 'Os códigos de oficina. O código não pode repetir. Cada oficina pode atender vários serviços.',
    colunas: [
      ic_('CODIGO', 'Código', 'texto', { req: true, ex: '10' }),
      ic_('NOME', 'Nome', 'texto', { req: true, ex: 'Oficina Central' }),
      ic_('SERVICO', 'Códigos dos serviços', 'texto', { req: true, ex: '101; 102', alt: ['Código do serviço'], ajuda: 'Um ou mais códigos da aba Serviços (ou já cadastrados), separados por ponto e vírgula. Na nota, a oficina só aparece para estes serviços.' }),
      ic_('DESCRICAO', 'Descrição', 'texto', { ex: 'Manutenção predial' })
    ] },
  { chave: 'fornecedores', aba: 'Fornecedores', titulo: 'Fornecedores', tabela: 'FORNECEDORES', cadastro: 'fornecedores',
    texto: 'O mesmo CNPJ pode ter mais de um cadastro, desde que a razão social seja diferente (a importação avisa). As outras abas apontam para o fornecedor pelo CNPJ: se o CNPJ tiver dois cadastros ativos, lance esse vínculo direto no sistema.',
    colunas: [
      ic_('CNPJ', 'CNPJ', 'cnpj', { req: true, ex: '11.222.333/0001-81', ajuda: 'Com ou sem pontos. Formate a coluna como Texto para não perder zeros à esquerda.' }),
      ic_('RAZAO_SOCIAL', 'Razão social', 'texto', { req: true, ex: 'Empresa Exemplo Ltda' }),
      ic_('NOME_FANTASIA', 'Nome fantasia', 'texto', { ex: 'Exemplo' }),
      ic_('COD_MV', 'Código no MV', 'numero', { ex: '1234' }),
      ic_('ENDERECO', 'Endereço', 'texto', { ex: 'SIA Trecho 3, Brasília-DF' }),
      ic_('CONTATOS', 'Contatos', 'texto', { ex: 'contato@exemplo.com.br, (61) 3333-4444' }),
      ic_('BANCO', 'Banco', 'texto', { ex: '001' }),
      ic_('AGENCIA', 'Agência', 'texto', { ex: '1234-5' }),
      ic_('CONTA', 'Conta', 'texto', { ex: '12345-6' }),
      ic_('CPRB', 'Contribuinte da CPRB?', 'sn', { padrao: 'NAO', ex: 'Não', ajuda: 'Sim ou Não. Em branco = Não.' }),
      ic_('SIMPLES', 'Optante pelo Simples Nacional?', 'sn', { padrao: 'NAO', ex: 'Não', ajuda: 'Sim ou Não. Em branco = Não. Se for Sim, cada nota deste fornecedor precisa da alíquota do ISS.' }),
      ic_('SERVICOS', 'Códigos dos serviços', 'texto', { req: true, ex: '101; 102', ajuda: 'Um ou mais códigos da aba Serviços (ou já cadastrados), separados por ponto e vírgula. Na nota, só dá para escolher estes serviços.' })
    ] },
  { chave: 'centros', aba: 'Centros de custo', titulo: 'Centros de custo', tabela: 'CENTROS_CUSTO', cadastro: 'centros',
    texto: 'Os centros de custo. O código não pode repetir. Um centro pode ficar dentro de outro.',
    colunas: [
      ic_('CODIGO', 'Código', 'texto', { req: true, ex: '2010' }),
      ic_('DESCRICAO', 'Descrição', 'texto', { req: true, ex: 'Hospital Regional' }),
      ic_('PAI', 'Fica dentro do centro (código)', 'texto', { ex: '2000', ajuda: 'Opcional. Código de outro centro de custo (desta aba ou já cadastrado). Em branco = centro principal.' })
    ] },
  { chave: 'colaboradores', aba: 'Colaboradores', titulo: 'Colaboradores', tabela: 'COLABORADORES', cadastro: 'colaboradores',
    texto: 'Quem recebe os processos do Diário. O nome não pode repetir.',
    colunas: [
      ic_('NOME', 'Nome', 'texto', { req: true, ex: 'Maria da Silva' })
    ] },
  { chave: 'contratos', aba: 'Contratos', titulo: 'Contratos', tabela: 'CONTRATOS', cadastro: 'contratos',
    texto: 'Cada contrato aponta para o fornecedor pelo CNPJ. O mesmo número para o mesmo fornecedor não repete.',
    colunas: [
      ic_('NUMERO', 'Número do contrato', 'texto', { req: true, ex: '161/2021' }),
      ic_('FORNECEDOR', 'CNPJ do fornecedor', 'cnpj', { req: true, ex: '11.222.333/0001-81', ajuda: 'O fornecedor precisa estar na aba Fornecedores ou já cadastrado.' }),
      ic_('OBJETO', 'Objeto', 'texto', { ex: 'Manutenção de equipamentos' }),
      ic_('VIGENCIA_INICIO', 'Início da vigência', 'data', { ex: '01/01/2026', ajuda: 'Data no formato dd/mm/aaaa.' }),
      ic_('VIGENCIA_FIM', 'Fim da vigência', 'data', { ex: '31/12/2026' }),
      ic_('VALOR', 'Valor do contrato (R$)', 'moeda', { ex: '120000,00' })
    ] },
  { chave: 'tributacao', aba: 'Tributação', titulo: 'Tributação por fornecedor', tabela: 'FORNECEDOR_IMPOSTOS', cadastro: 'fornecedor_impostos',
    texto: 'Os impostos de cada fornecedor: alíquota, base e valor mínimo. Uma linha para cada imposto do fornecedor.',
    colunas: [
      ic_('FORNECEDOR', 'CNPJ do fornecedor', 'cnpj', { req: true, ex: '11.222.333/0001-81' }),
      ic_('IMPOSTO', 'Sigla do imposto', 'texto', { req: true, ex: 'IRRF', ajuda: 'O imposto precisa estar na aba Impostos ou já cadastrado.' }),
      ic_('ALIQUOTA', 'Alíquota (%)', 'pct', { req: true, ex: '1,5', ajuda: 'Digite sem o sinal de %. Exemplo: 4,65.' }),
      ic_('TIPO_BASE', 'Base de cálculo', 'lista', { lista: CFG.TIPOS_BASE, sin: SIN_BASE, padrao: 'BRUTO', ex: 'Bruto', ajuda: 'Bruto = valor bruto da nota. Manual = informada em cada nota. Calculada = percentual do valor bruto. Em branco = Bruto.' }),
      ic_('PERCENTUAL_BASE', 'Percentual do valor bruto que forma a base (%)', 'pct', { ex: '50', ajuda: 'Só para base Calculada.' }),
      ic_('VALOR_BASE_FIXA', 'Valor fixo da base (R$)', 'moeda', { ex: '3000,00', ajuda: 'Só para base Manual. Opcional.' }),
      ic_('VALOR_MINIMO_RETENCAO', 'Valor mínimo para reter (R$)', 'moeda', { ex: '10,00', ajuda: 'Opcional. Abaixo deste valor o imposto não é retido.' }),
      ic_('REGRA_CALCULO', 'Regra de cálculo', 'texto', { ex: 'Conforme contrato', ajuda: 'Opcional. Explique em palavras.' }),
      ic_('VIGENCIA_INICIO', 'Vale a partir de', 'data', { ex: '01/01/2026', ajuda: 'Opcional. Data no formato dd/mm/aaaa.' }),
      ic_('VIGENCIA_FIM', 'Vale até', 'data', { ex: '31/12/2026', ajuda: 'Opcional.' })
    ] },
  { chave: 'notas', aba: 'Notas fiscais', titulo: 'Notas fiscais', tabela: 'NOTAS_FISCAIS', cadastro: '',
    texto: 'Cada linha é uma nota. O sistema calcula os impostos pela tributação do fornecedor (como na tela de nova nota). A mesma NF do mesmo fornecedor não repete.',
    colunas: [
      ic_('PROCESSO_SEI', 'Processo SEI', 'texto', { req: true, ex: '04016-00130700/2026-57', ajuda: 'Formato 00000-00000000/0000-00.' }),
      ic_('NUMERO_NF', 'Número da NF', 'texto', { req: true, ex: '1001' }),
      ic_('FORNECEDOR', 'CNPJ do fornecedor', 'cnpj', { req: true, ex: '11.222.333/0001-81', ajuda: 'O fornecedor precisa estar na aba Fornecedores ou já cadastrado e ativo.' }),
      ic_('SERVICO', 'Código do serviço', 'texto', { req: true, ex: '101', ajuda: 'Um dos serviços do fornecedor (aba Fornecedores ou já cadastrado).' }),
      ic_('CONTRATO', 'Contrato', 'texto', { ex: '161/2021', ajuda: 'Opcional. Número do contrato, como texto.' }),
      ic_('OFICINA', 'Código da oficina', 'texto', { req: true, ex: '10', ajuda: 'Tem de ser uma oficina do serviço escolhido.' }),
      ic_('CENTRO', 'Código do centro de custo', 'texto', { req: true, ex: '2010' }),
      ic_('COMPETENCIA', 'Competência', 'mes', { req: true, ex: '10/2026', ajuda: 'Mês e ano do serviço: mm/aaaa.' }),
      ic_('DATA_EMISSAO', 'Data de emissão', 'data', { req: true, ex: '03/11/2026', ajuda: 'dd/mm/aaaa.' }),
      ic_('DATA_ATESTO', 'Data do atesto', 'data', { ex: '05/11/2026', ajuda: 'Opcional. Não pode ser antes da emissão.' }),
      ic_('VENCIMENTO', 'Vencimento', 'data', { ex: '05/12/2026', ajuda: 'Opcional. Em branco, o sistema usa o atesto + 30 dias.' }),
      ic_('VALOR_BRUTO', 'Valor bruto (R$)', 'moeda', { req: true, ex: '10000,00' }),
      ic_('DEDUCOES_INSS', 'Deduções do INSS (R$)', 'moeda', { ex: '0,00', ajuda: 'Opcional.' }),
      ic_('SITUACAO', 'Situação', 'lista', { lista: NOTAS.SITUACOES, sin: { 'LANCADO': 'LANCADA' }, padrao: 'PENDENTE', ex: 'Pendente', ajuda: 'Pendente ou Lançada (já lançada no MV). Em branco = Pendente.' }),
      ic_('ALIQUOTA_ISS', 'Alíquota do ISS (%)', 'pct', { ex: '2,5', ajuda: 'Só para fornecedor do Simples Nacional (obrigatória nesse caso).' }),
      ic_('BASE_IRRF', 'Base do IRRF (R$)', 'moeda', { ex: '', ajuda: 'Só quando a base do IRRF deste fornecedor é "Manual".' }),
      ic_('BASE_INSS', 'Base do INSS (R$)', 'moeda', { ex: '', ajuda: 'Só quando a base do INSS deste fornecedor é "Manual".' }),
      ic_('BASE_ISS', 'Base do ISS (R$)', 'moeda', { ex: '', ajuda: 'Só quando a base do ISS deste fornecedor é "Manual".' }),
      ic_('OUTRAS_BASES', 'Outras bases (SIGLA=valor)', 'texto', { ex: '', ajuda: 'Só para outros impostos de base "Manual". Exemplo: PIS=1500,00; COFINS=1500,00.' }),
      ic_('OBSERVACOES', 'Observações', 'texto', { ex: '' })
    ] }
];

/* ---------- leitura das células ---------- */

function impSemAcento_(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function impNorm_(s) {
  return impSemAcento_(s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}
function impTexto_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'SIM' : 'NAO';
  return String(v).replace(/ /g, ' ').trim();
}

function impNumero_(v) {
  if (typeof v === 'number') {
    if (!isFinite(v)) throw new Error('informe um número.');
    return v;
  }
  const s = impTexto_(v).replace(/^R\$\s*/i, '').replace(/\s/g, '');
  const n = numero_(s);
  if (n === null) throw new Error('informe um número (exemplo: 1234,56). Valor lido: "' + impTexto_(v) + '".');
  return n;
}

function impMontarData_(a, m, d) {
  const dt = new Date(Date.UTC(a, m - 1, d));
  if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (a < 1990 || a > 2100) return null;
  return a + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
}

// Aceita aaaa-mm-dd, dd/mm/aaaa e o número de série do Excel (dias desde 30/12/1899).
function impData_(v) {
  let achada = null;
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(impTexto_(v))) {
    const n = Math.floor(Number(v));
    if (n >= 20000 && n <= 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
      achada = impMontarData_(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
  } else {
    const s = impTexto_(v);
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
    if (m) achada = impMontarData_(Number(m[1]), Number(m[2]), Number(m[3]));
    else {
      m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:\s.*)?$/.exec(s);
      if (m) achada = impMontarData_(Number(m[3]), Number(m[2]), Number(m[1]));
    }
  }
  if (!achada) throw new Error('data inválida ("' + impTexto_(v) + '"). Use dd/mm/aaaa.');
  return achada;
}

// Competência: aceita aaaa-mm, mm/aaaa ou uma data completa (o Excel costuma transformar 10/2026 em 01/10/2026).
function impMes_(v) {
  const s = impTexto_(v);
  let m = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return m[1] + '-' + ('0' + Number(m[2])).slice(-2);
  m = /^(\d{1,2})[\/.-](\d{4})$/.exec(s);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return m[2] + '-' + ('0' + Number(m[1])).slice(-2);
  try { return impData_(v).slice(0, 7); } catch (e) { /* cai na mensagem abaixo */ }
  throw new Error('competência inválida ("' + s + '"). Use mm/aaaa. Exemplo: 10/2026.');
}

function impSimNao_(v) {
  const s = impNorm_(impTexto_(v));
  if (['SIM', 'S', 'YES', 'Y', '1', 'X', 'VERDADEIRO', 'TRUE'].indexOf(s) >= 0) return 'SIM';
  if (['NAO', 'N', 'NO', '0', 'FALSO', 'FALSE'].indexOf(s) >= 0) return 'NAO';
  throw new Error('use Sim ou Não (valor lido: "' + impTexto_(v) + '").');
}

function impLista_(col, v) {
  const s = impNorm_(impTexto_(v));
  const achado = col.lista.filter(function (x) { return impNorm_(x) === s; })[0];
  if (achado) return achado;
  if (col.sin && col.sin[s]) return col.sin[s];
  throw new Error('valor inválido ("' + impTexto_(v) + '"). Use: ' + col.lista.join(', ') + '.');
}

// Percentual digitado em % (4,65 ou "4,65%") vira fração (0,0465).
function impPct_(v, aviso) {
  let n;
  let comSinal = false;
  if (typeof v === 'number') n = v;
  else {
    let s = impTexto_(v);
    if (/%$/.test(s)) { comSinal = true; s = s.replace(/%$/, '').trim(); }
    n = numero_(s);
  }
  if (n === null || !isFinite(n) || n < 0 || n > 100) throw new Error('informe a porcentagem de 0 a 100, sem o sinal de % (exemplo: 4,65). Valor lido: "' + impTexto_(v) + '".');
  if (!comSinal && n > 0 && n < 1 && aviso) aviso('Há alíquotas menores que 1%. Confira: digite 4,65 para 4,65% (e não 0,0465).');
  return Number((n / 100).toFixed(6));
}

function impConverter_(col, bruto, aviso) {
  const texto = impTexto_(bruto);
  if (texto === '') {
    if (col.padrao !== undefined) return col.padrao;
    if (col.req) throw new Error('preencha esta coluna.');
    return '';
  }
  switch (col.tipo) {
    case 'cnpj': {
      const d = typeof bruto === 'number' ? String(Math.round(bruto)).padStart(14, '0') : cnpjLimpo_(texto);
      if (!cnpjValido_(d)) throw new Error('CNPJ inválido ("' + texto + '").');
      return d;
    }
    case 'numero': return impNumero_(bruto);
    case 'moeda': {
      const n = impNumero_(bruto);
      if (n < 0) throw new Error('o valor não pode ser negativo.');
      return dinheiro_(n);
    }
    case 'pct': return impPct_(bruto, aviso);
    case 'data': return impData_(bruto);
    case 'mes': return impMes_(bruto);
    case 'sn': return impSimNao_(bruto);
    case 'lista': return impLista_(col, bruto);
    default:
      if (texto.length > 2000) throw new Error('texto muito longo (máximo de 2.000 letras).');
      return texto;
  }
}

/* ---------- leitura do arquivo enviado (sem consultar a planilha) ---------- */

// "dados.abas" = { "Nome da aba": [[cabeçalho...], [linha 2...], ...] } (ou { linhas: [[...]] } no lugar da lista)
function lerPlanoImportacao_(d) {
  const abas = d && d.abas && typeof d.abas === 'object' && !Array.isArray(d.abas) ? d.abas : null;
  if (!abas) throw negocio_('Não recebi nenhuma planilha para conferir.');
  const porNome = {};
  Object.keys(abas).forEach(function (k) { porNome[impNorm_(k)] = abas[k]; });
  const plano = { abas: [], erros: [], avisos: [], reconhecidas: 0, ignoradas: [] };
  const conhecidas = {};
  IMPORTACAO.forEach(function (ab) { conhecidas[impNorm_(ab.aba)] = true; conhecidas[impNorm_(ab.titulo)] = true; });
  Object.keys(porNome).forEach(function (n) { if (!conhecidas[n] && n !== 'LEIA ME' && n !== 'LEIAME') plano.ignoradas.push(n); });

  IMPORTACAO.forEach(function (ab) {
    const bruto = porNome[impNorm_(ab.aba)] !== undefined ? porNome[impNorm_(ab.aba)] : porNome[impNorm_(ab.titulo)];
    const item = { ab: ab, enviada: false, linhas: [] };
    plano.abas.push(item);
    if (bruto === undefined || bruto === null) return;
    const matriz = Array.isArray(bruto) ? bruto : (Array.isArray(bruto.linhas) ? bruto.linhas : null);
    if (!matriz) return;
    // cabeçalho = primeira linha que tem alguma coisa (entre as 10 primeiras)
    let iCab = -1;
    for (let i = 0; i < Math.min(matriz.length, 10); i++) {
      if (Array.isArray(matriz[i]) && matriz[i].some(function (c) { return impTexto_(c) !== ''; })) { iCab = i; break; }
    }
    if (iCab < 0) return;   // aba vazia: é como se não tivesse sido enviada
    item.enviada = true;
    plano.reconhecidas++;
    if (matriz.length - iCab - 1 > IMP.MAX_LINHAS) {
      throw negocio_('A aba "' + ab.aba + '" tem mais de ' + IMP.MAX_LINHAS + ' linhas. Divida em arquivos menores e envie um de cada vez.');
    }
    const posicao = {};
    matriz[iCab].forEach(function (c, j) {
      const n = impNorm_(c);
      if (n !== '' && posicao[n] === undefined) posicao[n] = j;
    });
    const indice = {};
    const usadas = {};
    ab.colunas.forEach(function (col) {
      let j = posicao[impNorm_(col.rotulo)] !== undefined ? posicao[impNorm_(col.rotulo)] : posicao[impNorm_(col.k)];
      (col.alt || []).forEach(function (a) { if (j === undefined && posicao[impNorm_(a)] !== undefined) j = posicao[impNorm_(a)]; });   // nomes antigos da coluna
      if (j !== undefined) { indice[col.k] = j; usadas[j] = true; }
    });
    const faltam = ab.colunas.filter(function (col) { return col.req && indice[col.k] === undefined; });
    if (faltam.length) {
      faltam.forEach(function (col) { plano.erros.push({ chave: ab.chave, aba: ab.aba, linha: iCab + 1, coluna: col.rotulo, texto: 'Falta a coluna "' + col.rotulo + '" (obrigatória). Use o modelo do sistema, sem trocar os títulos da primeira linha.' }); });
      item.invalida = true;
      return;
    }
    const extras = [];
    matriz[iCab].forEach(function (c, j) { if (!usadas[j] && impTexto_(c) !== '') extras.push(impTexto_(c)); });
    if (extras.length) plano.avisos.push({ aba: ab.aba, texto: 'Coluna(s) que o sistema não usa e que serão ignoradas: ' + extras.join(', ') + '.', linhas: [iCab + 1], total: 1 });

    const avisosCelula = {};
    const aviso = function (t) { avisosCelula[t] = (avisosCelula[t] || 0) + 1; };
    for (let i = iCab + 1; i < matriz.length; i++) {
      const lin = Array.isArray(matriz[i]) ? matriz[i] : [];
      const vazia = !lin.some(function (c) { return impTexto_(c) !== ''; });
      if (vazia) continue;
      const primeira = lin.map(impTexto_).filter(function (t) { return t !== ''; })[0] || '';
      if (/^EXEMPLO/i.test(primeira)) continue;
      const reg = { linha: i + 1, v: {}, invalida: false };
      ab.colunas.forEach(function (col) {
        const bruta = indice[col.k] === undefined ? '' : lin[indice[col.k]];
        try {
          reg.v[col.k] = impConverter_(col, bruta, aviso);
        } catch (e) {
          if (e.name !== 'Error') throw e;
          reg.invalida = true;
          plano.erros.push({ chave: ab.chave, aba: ab.aba, linha: i + 1, coluna: col.rotulo, texto: e.message.charAt(0).toUpperCase() + e.message.slice(1) });
        }
      });
      item.linhas.push(reg);
    }
    Object.keys(avisosCelula).forEach(function (t) { plano.avisos.push({ aba: ab.aba, texto: t, linhas: [], total: avisosCelula[t] }); });
  });
  if (!plano.reconhecidas) {
    throw negocio_('Não encontrei nenhuma aba do modelo neste arquivo. As abas esperadas são: ' + IMPORTACAO.map(function (a) { return a.aba; }).join(', ') + '. Baixe o modelo e preencha nele.');
  }
  return plano;
}

/* ---------- execução (a mesma, valendo ou só simulando) ---------- */

function impNovoEstado_(plano, ctx, simular) {
  const est = {
    simular: simular, usuario: ctx.usuario.EMAIL, erros: [], totalErros: 0, avisos: {}, ordemAvisos: [],
    resumo: {}, idx: {}, falhos: {}, notasNovas: {}, impostosDasNotas: 0, tribVistos: {}
  };
  plano.abas.forEach(function (it) {
    est.resumo[it.ab.chave] = { chave: it.ab.chave, aba: it.ab.aba, titulo: it.ab.titulo, enviada: it.enviada && !it.invalida, linhas: it.linhas.length, novos: 0, jaExistem: 0, comErro: 0 };
  });
  est.erro = function (ab, linha, coluna, texto) {
    est.totalErros++;
    est.resumo[ab.chave].comErro++;
    if (est.erros.length < IMP.MAX_ERROS) est.erros.push({ aba: ab.aba, linha: linha, coluna: coluna || '', texto: texto });
  };
  est.aviso = function (ab, texto, linha, quantos) {
    const k = ab.aba + '|' + texto;
    if (!est.avisos[k]) { est.avisos[k] = { aba: ab.aba, texto: texto, linhas: [], total: 0 }; est.ordemAvisos.push(k); }
    const a = est.avisos[k];
    a.total += quantos || 1;
    if (linha && a.linhas.length < 12) a.linhas.push(linha);
  };
  plano.erros.forEach(function (e) {
    est.totalErros++;
    if (est.resumo[e.chave]) est.resumo[e.chave].comErro++;
    if (est.erros.length < IMP.MAX_ERROS) est.erros.push({ aba: e.aba, linha: e.linha, coluna: e.coluna, texto: e.texto });
  });
  plano.avisos.forEach(function (a) {
    const k = a.aba + '|' + a.texto;
    est.avisos[k] = { aba: a.aba, texto: a.texto, linhas: a.linhas.slice(), total: a.total };
    est.ordemAvisos.push(k);
  });
  // Índices dos cadastros que as outras abas consultam (chave de negócio -> registros)
  const indice = function (tabela, fnChave) {
    const m = {};
    ler_(tabela).forEach(function (r) { const k = fnChave(r); if (k) (m[k] = m[k] || []).push({ ID: r.ID, STATUS: r.STATUS, NOME: r.RAZAO_SOCIAL || '' }); });
    return m;
  };
  est.idx.FORNECEDORES = indice('FORNECEDORES', function (r) { return cnpjLimpo_(r.CNPJ); });
  est.idx.IMPOSTOS = indice('IMPOSTOS', function (r) { return String(r.SIGLA).trim().toUpperCase(); });
  est.idx.SERVICOS = indice('SERVICOS', function (r) { return String(r.CODIGO).trim().toLowerCase(); });
  est.idx.OFICINAS = indice('OFICINAS', function (r) { return String(r.CODIGO).trim().toLowerCase(); });
  est.idx.CENTROS_CUSTO = indice('CENTROS_CUSTO', function (r) { return String(r.CODIGO).trim().toLowerCase(); });
  est.registrar = function (grupo, chave, reg) {
    est.idx[grupo] = est.idx[grupo] || {};
    (est.idx[grupo][chave] = est.idx[grupo][chave] || []).push({ ID: reg.ID, STATUS: 'ATIVO' });
  };
  return est;
}

// Acha o cadastro apontado por uma chave de negócio (CNPJ, sigla, código). Erro com texto claro se não achar.
function impAchar_(est, grupo, chave, descricao) {
  const lista = (est.idx[grupo] && est.idx[grupo][chave]) || [];
  const exibe = grupo === 'FORNECEDORES' ? cnpjFormatado_(chave) : chave;
  const ativos = lista.filter(function (r) { return r.STATUS === 'ATIVO'; });
  if (ativos.length === 1) return ativos[0];
  if (ativos.length > 1) {
    const nomes = ativos.map(function (r) { return r.NOME; }).filter(Boolean).join('; ');
    throw new Error(descricao + ': existe mais de um cadastro ativo com "' + exibe + '"' + (nomes ? ' (' + nomes + ')' : '') + '. A planilha não sabe qual escolher: lance este vínculo direto pelo sistema, em Manutenção.');
  }
  if (lista.length) throw new Error(descricao + ': o cadastro "' + exibe + '" está inativo. Reative em Manutenção ou use outro.');
  const f = est.falhos[grupo] && est.falhos[grupo][chave];
  if (f) throw new Error(descricao + ': o cadastro "' + exibe + '" tem erro na linha ' + f.linha + ' da aba ' + f.aba + '. Corrija lá primeiro.');
  throw new Error(descricao + ': não achei "' + exibe + '" no sistema nem nesta planilha.');
}

function nomeParaChave_(x) { return String(x === undefined || x === null ? '' : x).trim().toLowerCase().replace(/\s+/g, ' '); }

function impStr_(x) { return x === undefined || x === null ? '' : String(x); }

function impTextoErro_(e, cad) {
  if (e && e.name === 'Error' && !e.codigo && cad) return mensagemAmigavel_(cad, e.message);
  return e.message;
}

const IMP_ESPECIFICO = {
  impostos: {
    grupo: 'IMPOSTOS', refChave: function (v) { return impStr_(v.SIGLA).toUpperCase(); },
    chave: function (v) { const k = String(v.SIGLA).toUpperCase(); return { chave: k, rotulo: 'a sigla ' + k }; },
    chaveExistente: function (r) { return String(r.SIGLA).trim().toUpperCase(); },
    montar: function (v) { return { dados: { NOME: v.NOME, SIGLA: String(v.SIGLA).toUpperCase(), ALIQUOTA_PADRAO: v.ALIQUOTA_PADRAO, TIPO_CALCULO: v.TIPO_CALCULO, BASE_PADRAO: v.BASE_PADRAO, RETIDO: v.RETIDO } }; }
  },
  fornecedores: {
    grupo: 'FORNECEDORES', refChave: function (v) { return v.CNPJ; },
    // v2.4: a chave é o CNPJ junto com a razão social. O mesmo CNPJ com nomes diferentes são dois cadastros.
    chave: function (v) { return { chave: cnpjLimpo_(v.CNPJ) + '|' + nomeParaChave_(v.RAZAO_SOCIAL), rotulo: 'o fornecedor ' + impStr_(v.RAZAO_SOCIAL) + ' (CNPJ ' + cnpjFormatado_(v.CNPJ) + ')' }; },
    chaveExistente: function (r) { return cnpjLimpo_(r.CNPJ) + '|' + nomeParaChave_(r.RAZAO_SOCIAL); },
    montar: function (v, est) {
      return { dados: { CNPJ: cnpjFormatado_(v.CNPJ), RAZAO_SOCIAL: v.RAZAO_SOCIAL, NOME_FANTASIA: v.NOME_FANTASIA, COD_MV: v.COD_MV, ENDERECO: v.ENDERECO,
        CONTATOS: v.CONTATOS, BANCO: v.BANCO, AGENCIA: v.AGENCIA, CONTA: v.CONTA, CPRB: v.CPRB, SIMPLES: v.SIMPLES },
        extra: { servicos: impServicosDoFornecedor_(v.SERVICOS, est) } };
    },
    // Grava os fornecedores e, junto, os serviços de cada um (uma ida só).
    inserir: function (est, ab, aceitos) {
      const regs = inserirLote_(ab.tabela, aceitos.map(function (a) { return a.dados; }), est.usuario, false);
      const vinculos = [];
      aceitos.forEach(function (a, i) { a.extra.servicos.forEach(function (sid) { vinculos.push({ FORNECEDOR_ID: regs[i].ID, SERVICO_ID: sid }); }); });
      inserirLote_('FORNECEDOR_SERVICOS', vinculos, est.usuario, true);
      return regs.map(function (r, i) { return { a: aceitos[i], reg: r }; });
    }
  },
  servicos: {
    grupo: 'SERVICOS', refChave: function (v) { return impStr_(v.CODIGO).toLowerCase(); },
    chave: function (v) { return { chave: String(v.CODIGO).toLowerCase(), rotulo: 'o código ' + v.CODIGO }; },
    chaveExistente: function (r) { return String(r.CODIGO).trim().toLowerCase(); },
    montar: function (v) {
      return { dados: { CODIGO: v.CODIGO, DESCRICAO: v.DESCRICAO, TIPO: v.TIPO, ALIQUOTA_IRRF: v.ALIQUOTA_IRRF, ALIQUOTA_INSS: v.ALIQUOTA_INSS, ALIQUOTA_ISS: v.ALIQUOTA_ISS, ALIQUOTA_CSRF: v.ALIQUOTA_CSRF } };
    }
  },
  oficinas: {
    grupo: 'OFICINAS', refChave: function (v) { return impStr_(v.CODIGO).toLowerCase(); },
    chave: function (v) { return { chave: String(v.CODIGO).toLowerCase(), rotulo: 'o código ' + v.CODIGO }; },
    chaveExistente: function (r) { return String(r.CODIGO).trim().toLowerCase(); },
    montar: function (v, est) {
      const ids = impServicosDaOficina_(v.SERVICO, est);
      return { dados: { CODIGO: v.CODIGO, NOME: v.NOME, SERVICO_ID: ids[0], DESCRICAO: v.DESCRICAO }, extra: { servicos: ids } };
    },
    // Grava as oficinas e, junto, os serviços de cada uma (uma ida só).
    inserir: function (est, ab, aceitos) {
      const regs = inserirLote_(ab.tabela, aceitos.map(function (a) { return a.dados; }), est.usuario, false);
      const vinculos = [];
      aceitos.forEach(function (a, i) { a.extra.servicos.forEach(function (sid) { vinculos.push({ OFICINA_ID: regs[i].ID, SERVICO_ID: sid }); }); });
      inserirLote_('OFICINA_SERVICOS', vinculos, est.usuario, true);
      return regs.map(function (r, i) { return { a: aceitos[i], reg: r }; });
    }
  },
  centros: {
    grupo: 'CENTROS_CUSTO', refChave: function (v) { return impStr_(v.CODIGO).toLowerCase(); },
    chave: function (v) { return { chave: String(v.CODIGO).toLowerCase(), rotulo: 'o código ' + v.CODIGO }; },
    chaveExistente: function (r) { return String(r.CODIGO).trim().toLowerCase(); },
    montar: function (v, est, ci) {
      const dados = { CODIGO: v.CODIGO, DESCRICAO: v.DESCRICAO };
      const extra = { pai: '' };
      const pai = String(v.PAI || '').toLowerCase();
      if (pai) {
        if (pai === ci.chave) throw new Error('um centro de custo não pode ficar dentro dele mesmo.');
        if (est.idx.CENTROS_CUSTO[pai]) dados.CENTRO_PAI_ID = impAchar_(est, 'CENTROS_CUSTO', pai, 'Centro de custo de cima').ID;
        else extra.pai = pai;   // pode estar nesta mesma aba: é resolvido na hora de gravar, nível por nível
      }
      return { dados: dados, extra: extra };
    },
    // O pai precisa entrar antes do filho. Confere se cada pai existe e monta os níveis.
    lote: function (est, ab, aceitos) {
      let mudou = true;
      while (mudou) {
        mudou = false;
        const noArquivo = {};
        aceitos.forEach(function (a) { if (!a.rejeitado) noArquivo[a.chave] = a; });
        aceitos.forEach(function (a) {
          if (a.rejeitado || !a.extra.pai) return;
          if (!noArquivo[a.extra.pai]) {
            const f = est.falhos.CENTROS_CUSTO && est.falhos.CENTROS_CUSTO[a.extra.pai];
            est.rejeitar(ab, a, f ? 'O centro de cima ("' + a.extra.pai + '") tem erro na linha ' + f.linha + ' desta aba.' : 'Fica dentro do centro "' + a.extra.pai + '", que não existe no sistema nem nesta aba.', 'Fica dentro do centro (código)');
            mudou = true;
          }
        });
      }
      const noArquivo = {};
      aceitos.forEach(function (a) { if (!a.rejeitado) noArquivo[a.chave] = a; });
      aceitos.forEach(function (a) {
        if (a.rejeitado) return;
        let nivel = 0, atual = a;
        const visitados = {};
        while (atual && atual.extra.pai && !visitados[atual.chave]) { visitados[atual.chave] = true; nivel++; atual = noArquivo[atual.extra.pai]; if (nivel > 200) break; }
        a.nivel = nivel;
        if (atual && atual.extra.pai && visitados[atual.chave]) { est.rejeitar(ab, a, 'Os centros ficam um dentro do outro em círculo. Corrija a coluna "Fica dentro do centro".', 'Fica dentro do centro (código)'); }
      });
    },
    inserir: function (est, ab, aceitos) {
      const porChave = {};
      let nivel = 0;
      const regs = [];
      for (;;) {
        const grupo = aceitos.filter(function (a) { return !a.rejeitado && (a.nivel || 0) === nivel; });
        if (!grupo.length) { if (aceitos.some(function (a) { return !a.rejeitado && (a.nivel || 0) > nivel; })) { nivel++; continue; } break; }
        grupo.forEach(function (a) { if (a.extra.pai) a.dados.CENTRO_PAI_ID = porChave[a.extra.pai]; });
        const novos = inserirLote_(ab.tabela, grupo.map(function (a) { return a.dados; }), est.usuario, false);
        grupo.forEach(function (a, i) { porChave[a.chave] = novos[i].ID; regs.push({ a: a, reg: novos[i] }); });
        nivel++;
      }
      return regs;
    }
  },
  colaboradores: {
    refChave: function (v) { return String(v.NOME).toLowerCase(); },
    chave: function (v) { return { chave: String(v.NOME).toLowerCase(), rotulo: 'o nome ' + v.NOME }; },
    chaveExistente: function (r) { return String(r.NOME).trim().toLowerCase(); },
    montar: function (v) { return { dados: { NOME: v.NOME } }; }
  },
  contratos: {
    chave: function (v, est) {
      const forn = impAchar_(est, 'FORNECEDORES', v.FORNECEDOR, 'CNPJ do fornecedor');
      return { chave: String(v.NUMERO).toLowerCase() + '|' + forn.ID, rotulo: 'o contrato ' + v.NUMERO + ' deste fornecedor', forn: forn };
    },
    chaveExistente: function (r) { return String(r.NUMERO).trim().toLowerCase() + '|' + r.FORNECEDOR_ID; },
    montar: function (v, est, ci) {
      return { dados: { NUMERO: v.NUMERO, FORNECEDOR_ID: ci.forn.ID, OBJETO: v.OBJETO, VIGENCIA_INICIO: v.VIGENCIA_INICIO, VIGENCIA_FIM: v.VIGENCIA_FIM, VALOR: v.VALOR } };
    }
  },
  tributacao: {
    chave: function (v, est) {
      const forn = impAchar_(est, 'FORNECEDORES', v.FORNECEDOR, 'CNPJ do fornecedor');
      const imp = impAchar_(est, 'IMPOSTOS', String(v.IMPOSTO).toUpperCase(), 'Sigla do imposto');
      return { chave: [forn.ID, imp.ID, v.VIGENCIA_INICIO || '', v.VIGENCIA_FIM || ''].join('|'), rotulo: 'este imposto, com esta vigência, para este fornecedor', forn: forn, imp: imp };
    },
    chaveExistente: function (r) { return [r.FORNECEDOR_ID, r.IMPOSTO_ID, r.VIGENCIA_INICIO || '', r.VIGENCIA_FIM || ''].join('|'); },
    montar: function (v, est, ci) {
      return { dados: { FORNECEDOR_ID: ci.forn.ID, IMPOSTO_ID: ci.imp.ID, ALIQUOTA: v.ALIQUOTA, TIPO_BASE: v.TIPO_BASE, PERCENTUAL_BASE: v.PERCENTUAL_BASE, VALOR_BASE_FIXA: v.VALOR_BASE_FIXA,
        VALOR_MINIMO_RETENCAO: v.VALOR_MINIMO_RETENCAO, REGRA_CALCULO: v.REGRA_CALCULO, VIGENCIA_INICIO: v.VIGENCIA_INICIO, VIGENCIA_FIM: v.VIGENCIA_FIM } };
    },
    // Dentro do arquivo, o mesmo imposto do mesmo fornecedor não pode ter períodos que se sobrepõem.
    conferir: function (a, est) {
      const k = a.dados.FORNECEDOR_ID + '|' + a.dados.IMPOSTO_ID;
      const de = a.dados.VIGENCIA_INICIO || '0000-00-00', ate = a.dados.VIGENCIA_FIM || '9999-99-99';
      const lista = est.tribVistos[k] = est.tribVistos[k] || [];
      const choque = lista.filter(function (o) { return o.de <= ate && o.ate >= de; })[0];
      if (choque) throw new Error('Este imposto do fornecedor tem período que se sobrepõe ao da linha ' + choque.linha + '. Ajuste as datas de vigência.');
      lista.push({ de: de, ate: ate, linha: a.linha });
    }
  },
  notas: {
    chave: function (v, est) {
      const forn = impAchar_(est, 'FORNECEDORES', v.FORNECEDOR, 'CNPJ do fornecedor');
      return { chave: forn.ID + '|' + String(v.NUMERO_NF).trim().toLowerCase(), rotulo: 'a NF ' + v.NUMERO_NF + ' deste fornecedor', forn: forn };
    },
    chaveExistente: function (r) { return r.STATUS === 'ATIVO' ? r.FORNECEDOR_ID + '|' + String(r.NUMERO_NF).trim().toLowerCase() : ''; },
    montar: function (v, est, ci, ab, linha) {
      const servico = impAchar_(est, 'SERVICOS', String(v.SERVICO).toLowerCase(), 'Código do serviço');
      const centro = impAchar_(est, 'CENTROS_CUSTO', String(v.CENTRO).toLowerCase(), 'Código do centro de custo');
      const oficina = v.OFICINA ? impAchar_(est, 'OFICINAS', String(v.OFICINA).toLowerCase(), 'Código da oficina') : null;
      const dados = {
        PROCESSO_SEI: v.PROCESSO_SEI, NUMERO_NF: v.NUMERO_NF, FORNECEDOR_ID: ci.forn.ID, SERVICO_ID: servico.ID, CONTRATO: v.CONTRATO,
        OFICINA_ID: oficina ? oficina.ID : '', CENTRO_CUSTO_ID: centro.ID, COMPETENCIA: v.COMPETENCIA, DATA_EMISSAO: v.DATA_EMISSAO,
        DATA_ATESTO: v.DATA_ATESTO, VENCIMENTO: v.VENCIMENTO, VALOR_BRUTO: v.VALOR_BRUTO, DEDUCOES_INSS: v.DEDUCOES_INSS, SITUACAO: v.SITUACAO, OBSERVACOES: v.OBSERVACOES
      };
      let calculo;
      try {
        executarNota_(function () {
          conferirNota_(dados, null);
          // Bases informadas por imposto (valem só para imposto de base "Manual")
          const bases = {};
          if (v.BASE_IRRF !== '') bases.IRRF = v.BASE_IRRF;
          if (v.BASE_INSS !== '') bases.INSS = v.BASE_INSS;
          if (v.BASE_ISS !== '') bases.ISS = v.BASE_ISS;
          String(v.OUTRAS_BASES || '').split(/[;\n]+/).forEach(function (par) {
            const p = par.trim();
            if (!p) return;
            const m = /^([^=:]+)[=:](.+)$/.exec(p);
            if (!m) throw negocio_('Outras bases: use SIGLA=valor, separando com ponto e vírgula. Valor lido: "' + p + '".');
            let n;
            try { n = impNumero_(m[2].trim()); } catch (e) { throw negocio_('Outras bases (' + m[1].trim() + '): ' + e.message); }
            bases[m[1].trim().toUpperCase()] = dinheiro_(n);
          });
          const fornecedor = obter_('FORNECEDORES', ci.forn.ID);
          const linhasForn = linhasDoFornecedor_(ci.forn.ID, dados.DATA_EMISSAO);
          Object.keys(bases).forEach(function (sigla) {
            const l = linhasForn.filter(function (x) { return x.SIGLA === sigla; })[0];
            const bloqueada = sigla === NOTAS.IMPOSTO_SOBRE_BRUTO || (fornecedor.SIMPLES === 'SIM' && sigla === NOTAS.IMPOSTO_SIMPLES);
            if (!l || l.TIPO_BASE !== 'MANUAL' || bloqueada) {
              delete bases[sigla];
              est.aviso(ab, 'A base informada do ' + sigla + ' foi ignorada: ' + (bloqueada ? 'a base deste imposto é sempre o valor bruto.' : 'o fornecedor não tem este imposto com base "Manual" na tributação.'), linha);
            }
          });
          let aliquotaIss;
          if (fornecedor.SIMPLES === 'SIM') {
            aliquotaIss = v.ALIQUOTA_ISS === '' ? '' : Number((v.ALIQUOTA_ISS * 100).toFixed(6));
          } else if (v.ALIQUOTA_ISS !== '') {
            est.aviso(ab, 'A alíquota do ISS foi ignorada em notas de fornecedor que não é do Simples Nacional.', linha);
          }
          dados.bases = bases;
          dados.aliquotaIss = aliquotaIss;
          calculo = resolverCalculo_(dados, null, true);
          delete dados.bases;
          delete dados.aliquotaIss;
          Object.assign(dados, totaisDaNota_(calculo));
        });
      } catch (e) {
        if (e.name === 'Error' && /^Informe a base de cálculo do (\w+)\.$/.test(e.message)) {
          throw new Error(e.message + ' Preencha a coluna da base desse imposto.');
        }
        throw e;
      }
      calculo.avisos.forEach(function (t) { est.aviso(ab, t, linha); });
      calculo.itens.forEach(function (i) { if (i.AVISO) est.aviso(ab, i.SIGLA + ': ' + i.AVISO, linha); });
      return { dados: dados, extra: { calculo: calculo } };
    },
    depois: function (a, reg, est) { est.notasNovas[digitosSei_(a.dados.PROCESSO_SEI)] = a.dados.PROCESSO_SEI; },
    inserir: function (est, ab, aceitos) {
      const regs = inserirLote_(ab.tabela, aceitos.map(function (a) { return a.dados; }), est.usuario, false);
      const impostos = [];
      aceitos.forEach(function (a, i) {
        a.extra.calculo.itens.forEach(function (it) {
          impostos.push({ NOTA_ID: regs[i].ID, IMPOSTO_ID: it.IMPOSTO_ID, BASE_CALCULO: it.BASE_CALCULO === null ? '' : it.BASE_CALCULO,
            ALIQUOTA: it.ALIQUOTA, VALOR_IMPOSTO: it.VALOR_IMPOSTO, ORIGEM_BASE: it.ORIGEM_BASE });
        });
      });
      try {
        inserirLote_('NOTA_IMPOSTOS', impostos, est.usuario, true);   // um resumo no histórico, em vez de uma linha por imposto
      } catch (e) {
        // Não deixa notas sem impostos: se os impostos não entraram, as notas desta importação ficam INATIVAS
        // (nota inativa não conta como repetida, então basta enviar a planilha de novo).
        if (e.name === 'Error' && !est.simular) {
          desativarNotasImportadas_(regs, est.usuario);
          throw new Error(e.message + ' As ' + regs.length + ' notas desta importação foram desativadas para não ficarem sem impostos.');
        }
        throw e;
      }
      est.impostosDasNotas = impostos.length;
      return regs.map(function (r, i) { return { a: aceitos[i], reg: r }; });
    }
  }
};

// Lê "101; 102" e devolve os IDs dos serviços (da aba Serviços ou já cadastrados). Sem repetição.
function impServicosDoFornecedor_(texto, est) {
  const ids = [];
  String(texto || '').split(/[;\n,]+/).forEach(function (cod) {
    const c = cod.trim().toLowerCase();
    if (!c) return;
    const id = impAchar_(est, 'SERVICOS', c, 'Código do serviço').ID;
    if (ids.indexOf(id) < 0) ids.push(id);
  });
  if (!ids.length) throw new Error('Informe ao menos um código de serviço do fornecedor.');
  return ids;
}

function impServicosDaOficina_(texto, est) {
  const ids = [];
  String(texto || '').split(/[;\n,]+/).forEach(function (cod) {
    const c = cod.trim().toLowerCase();
    if (!c) return;
    const id = impAchar_(est, 'SERVICOS', c, 'Código do serviço').ID;
    if (ids.indexOf(id) < 0) ids.push(id);
  });
  if (!ids.length) throw new Error('Informe ao menos um código de serviço da oficina.');
  return ids;
}

// Marca como INATIVAS, de uma vez só, as notas que acabaram de ser gravadas (elas ocupam linhas seguidas no fim da aba).
function desativarNotasImportadas_(regs, usuario) {
  const def = def_('NOTAS_FISCAIS');
  const coluna = def.colunas.map(function (c) { return c.n; }).indexOf('STATUS') + 1;
  const ids = {};
  regs.forEach(function (r) { ids[r.ID] = true; });
  const linhas = ler_('NOTAS_FISCAIS').filter(function (r) { return ids[r.ID]; }).map(function (r) { return r._linha; }).sort(function (a, b) { return a - b; });
  let i = 0;
  while (i < linhas.length) {
    let fim = i;
    while (fim + 1 < linhas.length && linhas[fim + 1] === linhas[fim] + 1) fim++;
    const n = fim - i + 1;
    aba_('NOTAS_FISCAIS').getRange(linhas[i], coluna, n, 1).setValues(Array.apply(null, Array(n)).map(function () { return ['INATIVO']; }));
    i = fim + 1;
  }
  invalidarCache_('NOTAS_FISCAIS');
  historico_('NOTAS_FISCAIS', '(lote)', 'IMPORTACAO_DESFEITA', { quantidade: regs.length }, { STATUS: 'INATIVO' }, usuario);
}

// Nota que já existe e não tem nenhum imposto gravado, embora o fornecedor tenha tributação: pode ter sido uma importação interrompida.
function impAvisarNotaSemImpostos_(est, ab, ln, ci, nota) {
  if (!est.notasComImposto) {
    est.notasComImposto = {};
    ler_('NOTA_IMPOSTOS').forEach(function (o) { if (o.STATUS === 'ATIVO') est.notasComImposto[o.NOTA_ID] = true; });
  }
  if (est.notasComImposto[nota.ID]) return;
  if (!linhasDoFornecedor_(nota.FORNECEDOR_ID, nota.DATA_EMISSAO).length) return;
  est.aviso(ab, 'A NF já existe no sistema, mas está SEM impostos gravados, embora o fornecedor tenha tributação. Se a importação anterior foi interrompida, inative esta nota e envie a planilha de novo.', ln.linha);
}

function impProcessarAba_(est, item) {
  const ab = item.ab;
  const esp = IMP_ESPECIFICO[ab.chave];
  const res = est.resumo[ab.chave];
  if (!item.enviada || item.invalida) return;
  const cad = ab.cadastro ? cadastro_({ cadastro: ab.cadastro }) : { campos: NOTAS.CAMPOS };
  const existentes = {};
  ler_(ab.tabela).forEach(function (r) {
    const k = esp.chaveExistente(r);
    if (k) (existentes[k] = existentes[k] || []).push(r);
  });
  const vistos = {};
  const aceitos = [];
  // Fornecedores: CNPJ -> nome do cadastro que já o usa (no sistema ou antes na planilha), para avisar sem barrar.
  const cnpjUsado = {};
  if (ab.chave === 'fornecedores') ler_(ab.tabela).forEach(function (r) { const c = cnpjLimpo_(r.CNPJ); if (c && !cnpjUsado[c]) cnpjUsado[c] = r.RAZAO_SOCIAL; });
  const falho = function (ln, v) {
    if (!esp.grupo || !esp.refChave) return;
    try { const k = esp.refChave(v); if (k) { est.falhos[esp.grupo] = est.falhos[esp.grupo] || {}; est.falhos[esp.grupo][k] = est.falhos[esp.grupo][k] || { linha: ln.linha, aba: ab.aba }; } } catch (e) { /* sem chave: nada a marcar */ }
  };
  item.linhas.forEach(function (ln) {
    if (ln.invalida) { falho(ln, ln.v); return; }
    let ci;
    try {
      ci = esp.chave(ln.v, est);
      if (vistos[ci.chave]) throw new Error('Esta linha repete ' + ci.rotulo + ' da linha ' + vistos[ci.chave] + ' desta aba.');
      vistos[ci.chave] = ln.linha;
      if (existentes[ci.chave]) {
        res.jaExistem++;
        if (ab.chave === 'notas') impAvisarNotaSemImpostos_(est, ab, ln, ci, existentes[ci.chave][0]);
        const inativo = existentes[ci.chave].every(function (r) { return r.STATUS !== 'ATIVO'; });
        est.aviso(ab, 'Já existe no sistema' + (inativo ? ' (inativo)' : '') + ' e foi pulado: ' + (ab.chave === 'tributacao' ? 'imposto do fornecedor com a mesma vigência' : ab.chave === 'notas' ? 'NF do mesmo fornecedor' : ab.chave === 'contratos' ? 'contrato do mesmo fornecedor' : 'mesma chave') + '.', ln.linha);
        return;
      }
      if (ab.chave === 'fornecedores') {
        const c = cnpjLimpo_(ln.v.CNPJ);
        if (cnpjUsado[c]) est.aviso(ab, 'O CNPJ ' + cnpjFormatado_(c) + ' já está no cadastro "' + cnpjUsado[c] + '". Este fornecedor foi importado como cadastro separado, porque o nome é diferente.', ln.linha);
        else cnpjUsado[c] = ln.v.RAZAO_SOCIAL;
      }
      const m = esp.montar(ln.v, est, ci, ab, ln.linha);
      const dados = m.dados;
      if (ab.cadastro) {
        regrasDoCadastro_(cad, dados, null);
        prepararRegistro_(ab.tabela, dados, null);   // confere tipos e campos obrigatórios (sem gravar)
      }
      const a = { linha: ln.linha, chave: ci.chave, ref: (esp.grupo && esp.refChave) ? String(esp.refChave(ln.v)) : ci.chave, dados: dados, extra: m.extra || {} };
      if (esp.conferir) esp.conferir(a, est);
      aceitos.push(a);
    } catch (e) {
      if (e.name !== 'Error') throw e;
      let texto = impTextoErro_(e, cad);
      if (/já tem este imposto ativo no mesmo período/.test(texto)) texto = 'Este fornecedor já tem este imposto ativo em período que se sobrepõe ao desta linha. Ajuste as datas de vigência ou inative o cadastro antigo em Manutenção.';
      est.erro(ab, ln.linha, '', texto);
      falho(ln, ln.v);
    }
  });
  est.rejeitar = function (abx, a, texto, coluna) {
    a.rejeitado = true;
    est.erro(abx, a.linha, coluna || '', texto);
    if (esp.grupo) { est.falhos[esp.grupo] = est.falhos[esp.grupo] || {}; est.falhos[esp.grupo][a.ref || a.chave] = est.falhos[esp.grupo][a.ref || a.chave] || { linha: a.linha, aba: abx.aba }; }
  };
  if (esp.lote) esp.lote(est, ab, aceitos);
  const validos = aceitos.filter(function (a) { return !a.rejeitado; });
  if (!validos.length) return;
  let gravados;
  try {
    gravados = esp.inserir ? esp.inserir(est, ab, validos) : (function () {
      const regs = inserirLote_(ab.tabela, validos.map(function (a) { return a.dados; }), est.usuario, false);
      return regs.map(function (r, i) { return { a: validos[i], reg: r }; });
    })();
  } catch (e) {
    if (e.name !== 'Error' || !est.simular) throw e;
    est.erro(ab, 0, '', 'Não foi possível gravar esta aba: ' + e.message);
    return;
  }
  res.novos = gravados.length;
  gravados.forEach(function (g) {
    if (esp.grupo && esp.refChave) {
      let chaveRef;
      if (ab.chave === 'fornecedores') chaveRef = cnpjLimpo_(g.a.dados.CNPJ);
      else if (ab.chave === 'impostos') chaveRef = String(g.a.dados.SIGLA).toUpperCase();
      else chaveRef = String(g.a.dados.CODIGO).trim().toLowerCase();
      est.registrar(esp.grupo, chaveRef, g.reg);
    }
    if (esp.depois) esp.depois(g.a, g.reg, est);
  });
}

// Roda todas as abas, na ordem. Com "simular", nada vai para a planilha.
function impRodar_(plano, ctx, simular) {
  const tamanhoH = _filaHistorico.length, tamanhoL = _filaLogs.length;
  _simulando = !!simular;
  _semCopia = true;
  _importando = true;
  _simTocadas = {};
  let est;
  try {
    est = impNovoEstado_(plano, ctx, simular);
    plano.abas.forEach(function (item) { impProcessarAba_(est, item); });
  } finally {
    _simulando = false;
    _semCopia = false;
    _importando = false;
    if (simular) {
      // descarta o que a simulação anotou: linhas virtuais, histórico e logs
      Object.keys(_simTocadas).forEach(function (t) { delete _memo[t]; delete _brutos[t]; });
      _simTocadas = {};
      _filaHistorico.length = tamanhoH;
      _filaLogs.length = tamanhoL;
    }
  }
  return est;
}

function impSaida_(est, plano, extra) {
  const resumo = IMPORTACAO.map(function (ab) { return est.resumo[ab.chave]; });
  const avisos = est.ordemAvisos.map(function (k) { return est.avisos[k]; });
  const algoNovo = resumo.some(function (r) { return r.novos > 0; });
  const saida = {
    podeImportar: est.totalErros === 0 && plano.reconhecidas > 0,
    algoNovo: algoNovo,
    resumo: resumo, erros: est.erros, totalErros: est.totalErros, errosOmitidos: Math.max(0, est.totalErros - est.erros.length),
    avisos: avisos, abasIgnoradas: plano.ignoradas, impostosDasNotas: est.impostosDasNotas
  };
  return Object.assign(saida, extra || {});
}

function acaoImportacaoModelo_() {
  return {
    limites: { linhasPorAba: IMP.MAX_LINHAS },
    abas: IMPORTACAO.map(function (ab) {
      return {
        chave: ab.chave, aba: ab.aba, titulo: ab.titulo, texto: ab.texto,
        colunas: ab.colunas.map(function (c) {
          return { rotulo: c.rotulo, tipo: c.tipo, obrigatorio: !!c.req, padrao: c.padrao === undefined ? '' : c.padrao, exemplo: c.ex || '', ajuda: c.ajuda || '' };
        })
      };
    })
  };
}

function acaoImportacaoConferir_(ctx, d) {
  const plano = lerPlanoImportacao_(d);
  const est = impRodar_(plano, ctx, true);
  return impSaida_(est, plano, { gravado: false });
}

function acaoImportacaoGravar_(ctx, d) {
  const inicio = new Date().getTime();
  const plano = lerPlanoImportacao_(d);
  const sim = impRodar_(plano, ctx, true);
  if (sim.totalErros > 0 || !plano.reconhecidas) return impSaida_(sim, plano, { gravado: false });
  if (new Date().getTime() - inicio > IMP.MAX_SEGUNDOS_SIMULACAO * 1000) {
    throw negocio_('A planilha é grande demais para importar de uma vez. Nada foi gravado. Divida em arquivos menores (por exemplo, até 1.000 notas) e envie um de cada vez.');
  }
  let real;
  try {
    real = impRodar_(plano, ctx, false);
  } catch (e) {
    if (e && e.name === 'Error') {
      throw negocio_('A importação parou no meio e parte dos dados já foi gravada. Motivo: ' + e.message + ' Envie a mesma planilha de novo: o que já entrou será pulado e o resto será gravado.', 'IMPORTACAO_PARCIAL');
    }
    throw e;
  }
  // As notas novas seguem o Diário (mesma regra da tela): só mexe nos processos que já estão no Diário.
  const seis = Object.keys(real.notasNovas);
  if (seis.length) {
    const noDiario = {};
    ler_('DIARIO').forEach(function (r) { if (r.STATUS === 'ATIVO') noDiario[digitosSei_(r.PROCESSO_SEI)] = true; });
    seis.forEach(function (dig) { if (noDiario[dig]) sincronizarDiarioComNotas_(real.notasNovas[dig], ctx.usuario.EMAIL); });
  }
  const saida = impSaida_(real, plano, { gravado: true });
  const partes = saida.resumo.filter(function (r) { return r.novos > 0; }).map(function (r) { return r.titulo + ': ' + r.novos; });
  log_('INFO', 'IMPORTACAO', (partes.join('; ') || 'nada novo') + (real.impostosDasNotas ? '; impostos das notas: ' + real.impostosDasNotas : ''), ctx.usuario.EMAIL);
  return saida;
}
