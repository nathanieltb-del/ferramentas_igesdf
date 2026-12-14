// @ts-nocheck
// =====================================================================
// Sistema de Notas Fiscais de Serviços — IGESDF
// Função do Supabase (Edge Function). ARQUIVO GERADO: não edite à mão.
// Cole este arquivo inteiro no editor da função (nome sugerido: nf).
// =====================================================================
import { createHash, createHmac, pbkdf2Sync, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import postgres from 'npm:postgres@3.4.5';

// =====================================================================
// MOTOR DO SISTEMA DE NOTAS FISCAIS (IGESDF) — versão Supabase
// Arquivo gerado por fonte/montar.js a partir do Code.gs. Não edite à mão.
// =====================================================================

/* ============================================================================
 * 1. CONFIGURAÇÃO
 * ========================================================================== */

const CFG = {
  VERSAO: '2.7',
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
  PBKDF2_VOLTAS: Number((typeof process !== 'undefined' && process.env && process.env.NF_PBKDF2_VOLTAS) || 600000),     // senhas novas (PBKDF2-SHA256). Mais voltas = mais seguro e um pouco mais lento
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







function numero_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = String(v).replace(/\s/g, '');
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  if (/^-?\d+,\d+$/.test(s)) return Number(s.replace(',', '.'));
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return null;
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







// ---------- bloqueio por tentativas ----------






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
  'cadastros.listar':         { minimo: 'OPERADOR', fn: acaoCadastrosListar_ },
  'cadastros.criar':          { minimo: 'GESTOR', fn: acaoCadastrosCriar_ },
  'cadastros.atualizar':      { minimo: 'GESTOR', fn: acaoCadastrosAtualizar_ },
  'cadastros.inativar':       { minimo: 'GESTOR', fn: acaoCadastrosInativar_ },
  'cadastros.reativar':       { minimo: 'GESTOR', fn: acaoCadastrosReativar_ },
  // Tributação por fornecedor (Etapa 5)
  'tributacao.listar':        { minimo: 'OPERADOR', fn: acaoTributacaoListar_ },
  'tributacao.resumo':        { minimo: 'OPERADOR', fn: acaoTributacaoResumo_ },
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
  'avisos.meus':              { minimo: 'OPERADOR', fn: acaoAvisosMeus_ },
  'avisos.visto':             { minimo: 'OPERADOR', fn: acaoAvisosVisto_ },
  'diario.listar':            { minimo: 'OPERADOR', fn: acaoDiarioListar_ },
  'diario.cargas':            { minimo: 'OPERADOR', fn: acaoDiarioCargas_ },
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

/* ---------- painel de uso: quanto tempo o sistema trabalha por dia ----------
 * Cada pedido soma o seu tempo num contador do dia (uma propriedade do script por dia, guardada por 31 dias).
 * É uma conta aproximada: pedidos no mesmo instante podem perder uma parcela. Serve para acompanhar a tendência.
 */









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



/* ============================================================================
 * IMPORTAÇÃO POR PLANILHA — parte do Supabase
 *  No Apps Script a importação simulava primeiro e gravava depois, em duas rodadas.
 *  Aqui o motor trabalha na memória e só grava no fim, numa transação única.
 *  Por isso basta rodar uma vez:
 *    - conferir: roda, mostra o resultado e DESFAZ tudo na memória;
 *    - gravar: roda e, se não houver nenhum erro, mantém (a camada de fora grava tudo de uma vez);
 *      se houver erro, desfaz tudo e nada vai para o banco.
 * ========================================================================== */

// No Supabase tudo é gravado junto, ou nada é gravado. Por isso não existe "desativar notas" depois de um erro.
function desativarNotasImportadas_() { /* sem uso: se algo falhar, nenhuma nota é gravada */ }

function impRodar_(plano, ctx, simular) {
  const tamanhoH = _filaHistorico.length, tamanhoL = _filaLogs.length, tamanhoO = _ops.length;
  const copiaT = {};
  Object.keys(_t).forEach(function (k) { copiaT[k] = _t[k].slice(); });
  const tocadasAntes = Object.assign({}, _tocadas);
  _semCopia = true;
  _importando = true;
  let est;
  let desfazer = true;
  try {
    est = impNovoEstado_(plano, ctx, true);   // sempre no modo que junta os erros, linha por linha
    plano.abas.forEach(function (item) { impProcessarAba_(est, item); });
    desfazer = !!simular || est.totalErros > 0 || !plano.reconhecidas;
  } finally {
    _semCopia = false;
    _importando = false;
    if (desfazer) {
      Object.keys(copiaT).forEach(function (k) { _t[k] = copiaT[k]; });
      _tocadas = tocadasAntes;
      _ops.length = tamanhoO;
      _filaHistorico.length = tamanhoH;
      _filaLogs.length = tamanhoL;
      _memoAuth = {};
    }
  }
  return est;
}

function acaoImportacaoGravar_(ctx, d) {
  const plano = lerPlanoImportacao_(d);
  const real = impRodar_(plano, ctx, false);
  if (real.totalErros > 0 || !plano.reconhecidas) return impSaida_(real, plano, { gravado: false });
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


/* ============================================================================
 * MIGRAÇÃO: trazer os dados da planilha antiga para o banco (só o ADMIN pode)
 *  A ferramenta "migrar.html" manda os dados em pedaços (até 2000 linhas por vez),
 *  das tabelas "pais" para as "filhas". Cada pedaço é gravado inteiro ou não é gravado.
 *  Pode ser repetido: registros com o mesmo ID são atualizados.
 * ========================================================================== */

const ORDEM_IMPORTACAO = ['IMPOSTOS', 'FORNECEDORES', 'SERVICOS', 'OFICINAS', 'OFICINA_SERVICOS', 'CENTROS_CUSTO', 'COLABORADORES', 'USUARIOS',
  'CONTRATOS', 'FORNECEDOR_SERVICOS', 'FORNECEDOR_IMPOSTOS', 'DIARIO', 'NOTAS_FISCAIS', 'NOTA_IMPOSTOS',
  'ETIQUETAS_SEI', 'TIPOS_PROCESSO', 'UNIDADES_SEI', 'FASES_PROCESSO', 'MAPA_PROCESSOS', 'MAPA_ACOMPANHANTES', 'HISTORICO', 'LOGS'];

ACOES['migracao.importar'] = { login: true, minimo: 'ADMIN', fn: acaoMigracaoImportar_ };
ACOES['migracao.conferir'] = { login: true, minimo: 'ADMIN', fn: acaoMigracaoConferir_ };

function converterLinhaImportada_(def, linha, posicao) {
  const reg = {};
  const onde = def.nome + ', linha ' + (posicao + 1) + ': ';
  def.colunas.forEach(function (col) {
    let v = linha ? linha[col.n] : '';
    if (v === undefined || v === null) v = '';
    if (typeof v === 'string') v = v.trim();
    if (v === '') { reg[col.n] = ''; return; }
    switch (col.t) {
      case 'numero': case 'moeda': case 'pct': {
        const n = numero_(v);
        if (n === null) throw negocio_(onde + col.n + ' não é um número ("' + v + '").');
        reg[col.n] = n;
        break;
      }
      case 'data': {
        const s = String(v).substring(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw negocio_(onde + col.n + ' não é uma data aaaa-mm-dd ("' + v + '").');
        reg[col.n] = s;
        break;
      }
      default:
        reg[col.n] = String(v);
    }
  });
  if (!reg.ID) throw negocio_(onde + 'faltou o ID.');
  return reg;
}

function acaoMigracaoImportar_(ctx, d) {
  const nome = String(d.tabela || '').toUpperCase();
  if (ORDEM_IMPORTACAO.indexOf(nome) < 0) throw negocio_('Tabela desconhecida: ' + d.tabela + '.');
  const def = def_(nome);
  const linhas = Array.isArray(d.linhas) ? d.linhas : [];
  if (linhas.length > 2000) throw negocio_('Envie no máximo 2000 linhas por vez.');
  if (d.limpar && nome === 'USUARIOS') throw negocio_('A tabela USUARIOS não pode ser limpa: você está usando uma conta dela.');
  const regs = linhas.map(function (l, i) { return converterLinhaImportada_(def, l, i); });
  _ops.push({ t: 'importar', tabela: nome, regs: regs, limpar: !!d.limpar });
  _tocadas[nome] = true;
  log_('AVISO', 'MIGRACAO', nome + ': ' + regs.length + ' linhas' + (d.limpar ? ' (tabela limpa antes)' : ''), ctx.usuario.EMAIL);
  return { tabela: nome, recebidas: regs.length };
}

function acaoMigracaoConferir_() {
  return { contagens: _pre.contagens || {} };
}


/* ============================================================================
 * BACKUP (só o administrador, e a rotina automática do Google Drive com chave própria)
 *  - backup.exportar    : o administrador baixa todos os dados (a tela monta o Excel e o JSON).
 *  - backup.resumo      : diz quando foi o último backup (manual e automático) e se a rotina tem chave.
 *  - backup.chave       : cria (ou troca) a chave da rotina automática. A chave aparece UMA vez; o banco guarda só a "impressão digital" dela.
 *  - backup.automatico  : usada pelo script do Google Drive. Só responde se a chave estiver certa.
 *  O backup NÃO leva a senha nem o "sal" dos usuários.
 * ========================================================================== */

const BACKUP_SEM_CAMPOS = { USUARIOS: ['SENHA_HASH', 'SAL'] };
const BACKUP_EVENTO_MANUAL = 'BACKUP';
const BACKUP_EVENTO_AUTO = 'BACKUP_AUTOMATICO';
const BACKUP_USUARIO_ROTINA = 'rotina-backup';

ACOES['backup.exportar'] = { minimo: 'ADMIN', fn: acaoBackupExportar_ };
ACOES['backup.resumo'] = { minimo: 'ADMIN', fn: acaoBackupResumo_ };
ACOES['backup.chave'] = { minimo: 'ADMIN', fn: acaoBackupChave_ };
ACOES['backup.automatico'] = { publico: true, fn: acaoBackupAutomatico_ };

function montarBackup_() {
  const imut = (_pre.backupImutaveis || {});
  const tabelas = ORDEM_IMPORTACAO.map(function (nome) {
    const def = def_(nome);
    const fora = BACKUP_SEM_CAMPOS[nome] || [];
    const colunas = def.colunas.map(function (c) { return c.n; }).filter(function (n) { return fora.indexOf(n) < 0; });
    const origem = def.imutavel ? (imut[nome] || []) : tabelaCarregada_(nome);
    const linhas = origem.map(function (r) {
      return colunas.map(function (n) { return r[n] === undefined || r[n] === null ? '' : r[n]; });
    });
    return { nome: nome, colunas: colunas, linhas: linhas };
  });
  const totais = {};
  tabelas.forEach(function (t) { totais[t.nome] = t.linhas.length; });
  return { geradoEm: agora_(), versaoSistema: CFG.VERSAO, tabelas: tabelas, totais: totais };
}

function textoTotais_(b) {
  return Object.keys(b.totais).filter(function (k) { return b.totais[k] > 0; }).map(function (k) { return k + ': ' + b.totais[k]; }).join('; ') || 'sem dados';
}

function acaoBackupExportar_(ctx) {
  const b = montarBackup_();
  log_('INFO', BACKUP_EVENTO_MANUAL, 'Backup baixado pelo administrador. ' + textoTotais_(b), ctx.usuario.EMAIL);
  return b;
}

function acaoBackupResumo_() {
  const i = _pre.backupInfo || {};
  return {
    ultimoManual: i.manual || '', ultimoAutomatico: i.automatico || '', temChave: !!i.temChave,
    agora: agora_()
  };
}

function acaoBackupChave_(ctx) {
  const chave = 'nfb_' + (uuid_() + uuid_()).replace(/-/g, '');
  _ops.push({ t: 'cfg', chave: 'chave_backup_hash', valor: sha256Hex_(chave) });
  log_('AVISO', 'BACKUP_CHAVE', 'Chave da rotina automática de backup criada ou trocada.', ctx.usuario.EMAIL);
  return { chave: chave, aviso: 'Guarde esta chave agora. Ela não aparece de novo. Se perder, crie outra (a anterior deixa de valer).' };
}

function acaoBackupAutomatico_(ctx, d) {
  const quem = 'backup-automatico';
  exigirSemBloqueio_(quem);
  const hash = _pre.backupHash || '';
  const recebida = String((d && d.chave) || '');
  if (!hash || !recebida || recebida.length > 200 || !iguais_(sha256Hex_(recebida), hash)) {
    registrarFalha_(quem);
    log_('AVISO', 'BACKUP_CHAVE_INVALIDA', 'Tentativa de backup automático com chave inválida.', BACKUP_USUARIO_ROTINA);
    throw negocio_('Chave inválida.', 'CREDENCIAIS');
  }
  limparTentativas_(quem);
  const b = montarBackup_();
  log_('INFO', BACKUP_EVENTO_AUTO, 'Backup automático entregue à rotina. ' + textoTotais_(b), BACKUP_USUARIO_ROTINA);
  return b;
}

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


/* ============================================================================
 * PAINEL DO ADMINISTRADOR (só o administrador)
 *  - painel.resumo : junta, numa resposta só, o que o administrador precisa acompanhar:
 *      1) espaço que o banco usa (e quanto cada tabela ocupa);
 *      2) quantos registros existem em cada tabela;
 *      3) backup: data do último, manual e automático, e se está atrasado;
 *      4) rotina diária de avisos do Mapa: última execução;
 *      5) uso por dia (pedidos, tempo de trabalho e erros).
 *  Só lê. Não grava nada. O que depende do agendador do banco (pg_cron) vem vazio se o banco não deixar ler.
 * ========================================================================== */

const PAINEL_LIMITE_PADRAO_MB = 500;     // limite do plano gratuito do Supabase; pode ser trocado com a configuração "limite_banco_mb"
const PAINEL_BACKUP_DIAS = 7;            // acima disso o backup é considerado atrasado
const PAINEL_ROTINA_DIAS = 4;            // a rotina roda de segunda a sexta; 4 dias cobre fim de semana com feriado

ACOES['painel.resumo'] = { login: true, minimo: 'ADMIN', fn: acaoPainelResumo_ };

// Dias inteiros entre duas datas 'AAAA-MM-DD...' (só a parte da data conta). Vazio quando falta uma das duas.
function painelDias_(de, ate) {
  const a = String(de || '').substring(0, 10), b = String(ate || '').substring(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

function acaoPainelResumo_() {
  const p = _pre.painel || {};
  const agora = agora_();
  const limiteMb = p.limiteMb > 0 ? p.limiteMb : PAINEL_LIMITE_PADRAO_MB;
  const contagens = _pre.contagens || {};
  const bytesBanco = p.bytesBanco || 0;
  const tabelas = (p.tabelas || []).map(function (t) {
    const n = contagens[String(t.nome).toUpperCase()];
    return { nome: String(t.nome).toUpperCase(), bytes: t.bytes, linhas: n === undefined ? null : Number(n) };
  });
  const bytesDados = tabelas.reduce(function (s, t) { return s + t.bytes; }, 0);

  const b = _pre.backupInfo || {};
  const ultimoBackup = [b.manual || '', b.automatico || ''].sort().pop();
  const diasBackup = ultimoBackup ? painelDias_(ultimoBackup, agora) : null;

  const r = p.rotinaUltima || null;
  const diasRotina = r ? painelDias_(r.quando, agora) : null;

  const u = acaoUsoResumo_();
  return {
    agora: agora,
    banco: {
      bytes: bytesBanco, limiteMb: limiteMb,
      percentual: Math.round(bytesBanco * 1000 / (limiteMb * 1048576)) / 10,
      bytesDados: bytesDados, bytesSistema: Math.max(0, bytesBanco - bytesDados),
      tabelas: tabelas
    },
    totalRegistros: Object.keys(contagens).reduce(function (s, k) { return s + Number(contagens[k] || 0); }, 0),
    backup: {
      ultimoManual: b.manual || '', ultimoAutomatico: b.automatico || '', temChave: !!b.temChave,
      dias: diasBackup, limiteDias: PAINEL_BACKUP_DIAS,
      atrasado: !ultimoBackup || (diasBackup !== null && diasBackup > PAINEL_BACKUP_DIAS)
    },
    rotina: {
      temChave: !!p.rotinaTemChave,
      ultima: r ? r.quando : '', resumo: r ? String(r.detalhe || '') : '',
      dias: diasRotina, limiteDias: PAINEL_ROTINA_DIAS,
      atrasada: !r || (diasRotina !== null && diasRotina > PAINEL_ROTINA_DIAS),
      agendamento: p.agenda ? { cron: p.agenda.cron, ativa: p.agenda.ativa } : null,
      execucao: p.execucao || null
    },
    uso: u.dias
  };
}


/* ============================================================================
 * QUEM ESTÁ ONLINE
 *  - online.listar : qualquer pessoa logada. Devolve quem esteve ativo nos últimos 5 minutos (só os nomes) e quantas são.
 *    A própria chamada serve de sinal de vida: a tela chama de 2 em 2 minutos, com a aba visível.
 *  - A presença fica na tabela "presenca" (uma linha por pessoa), gravada no máximo 1 vez por minuto (quem grava é a camada do banco, atender.js).
 *    Não passa pela memória do sistema nem muda a versão de nenhuma tabela, então não pesa nos outros pedidos.
 * ========================================================================== */

const PRESENCA_JANELA_SEG = 300;   // ativo = fez um pedido nos últimos 5 minutos
const PRESENCA_GRAVAR_SEG = 60;    // não grava a atividade da mesma pessoa mais de 1 vez por minuto

ACOES['online.listar'] = { login: true, minimo: 'CONSULTA', fn: acaoOnlineListar_ };

// Data e hora (no mesmo formato do sistema) de N segundos atrás.
function presencaHora_(segundosAtras) {
  return formatarData_(new Date(Date.now() - segundosAtras * 1000), 'yyyy-MM-dd HH:mm:ss');
}

function acaoOnlineListar_(ctx) {
  const nomes = (_pre.online || []).slice();
  // Quem está pedindo a lista está online, mesmo que a atividade dele ainda não tenha sido gravada.
  if (nomes.indexOf(ctx.usuario.NOME) < 0) nomes.push(ctx.usuario.NOME);
  nomes.sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
  _presenca = ctx.usuario.ID;
  return { total: nomes.length, nomes: nomes, minutos: PRESENCA_JANELA_SEG / 60 };
}


/* ============================================================================
 * PUSH (parte da rede): guarda a chave de envio e manda o aviso aos navegadores.
 *  - A chave (par VAPID) é criada sozinha na primeira vez e fica na tabela "config" do banco.
 *    Ninguém precisa copiar nem colar chave. A parte privada nunca sai do servidor.
 *  - O aviso vai SEM conteúdo (sem número de processo nem nome de fornecedor).
 *    A tela do navegador (sw.js) escreve a mensagem fixa.
 *  - Só roda DEPOIS que a gravação do Diário deu certo. Se falhar, o resto do sistema não é afetado.
 * ========================================================================== */


const TRAVA_GRAVACAO = 7461001;                     // número da trava (advisory lock) do sistema
const PUSH_VALIDADE_SEG = 43200;      // se o computador estiver desligado, o aviso vale por 12 horas
let pushChavesMemoria = null;

function pushBase64Url_(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function pushTextoBase64Url_(t) { return pushBase64Url_(new TextEncoder().encode(t)); }

// Lê as chaves do banco. Com "criar", gera o par de chaves se ainda não existir.
async function pushChaves_(sql, criar) {
  if (pushChavesMemoria) return pushChavesMemoria;
  let l = await sql`select valor from config where chave = 'vapid'`;
  if (!l.length) {
    if (!criar) return null;
    const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', par.privateKey);
    const bruta = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
    const valor = JSON.stringify({ publica: pushBase64Url_(bruta), d: jwk.d, x: jwk.x, y: jwk.y });
    await sql`insert into config (chave, valor) values ('vapid', ${valor}) on conflict (chave) do nothing`;
    l = await sql`select valor from config where chave = 'vapid'`;
  }
  const v = JSON.parse(l[0].valor);
  const privada = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: v.d, x: v.x, y: v.y, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  pushChavesMemoria = { publica: v.publica, privada: privada };
  return pushChavesMemoria;
}

async function pushAssinatura_(chaves, audiencia, contato) {
  const cab = pushTextoBase64Url_(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const corpo = pushTextoBase64Url_(JSON.stringify({ aud: audiencia, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contato }));
  const ass = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, chaves.privada, new TextEncoder().encode(cab + '.' + corpo)));
  return cab + '.' + corpo + '.' + pushBase64Url_(ass);
}

function pushPermitirLocal_() {
  // só nos testes (no sistema de verdade esta variável não existe)
  const v = typeof Deno !== 'undefined' ? Deno.env.get('NF_PUSH_LOCAL') : (typeof process !== 'undefined' ? process.env.NF_PUSH_LOCAL : '');
  return v === '1';
}

// Manda um aviso para um endereço. Devolve { status, motivo }: o código HTTP (0 se não conseguiu falar com o serviço de push) e um texto curto do serviço, se houver.
async function pushEnviarUm_(chaves, endereco, contato) {
  if (!pushEndpointValido_(endereco, pushPermitirLocal_())) return { status: 400, motivo: 'endereço não aceito' };
  const jwt = await pushAssinatura_(chaves, new URL(endereco).origin, contato);
  const r = await fetch(endereco, {
    method: 'POST',
    headers: { Authorization: 'vapid t=' + jwt + ', k=' + chaves.publica, TTL: String(PUSH_VALIDADE_SEG), Urgency: 'normal' },
    signal: AbortSignal.timeout(8000)
  });
  let motivo = '';
  try { motivo = (await r.text()).replace(/\s+/g, ' ').substring(0, 120); } catch (e) { /* sem corpo */ }
  return { status: r.status, motivo: motivo };
}

// Tira da lista de um usuário os endereços que o serviço de push disse que não existem mais.
async function pushRemover_(sql, usuarioId, mortos) {
  await sql.begin(async function (tx) {
    await tx`select pg_advisory_xact_lock(${TRAVA_GRAVACAO})`;
    const chave = 'push_u:' + usuarioId;
    const l = await tx`select valor from config where chave = ${chave}`;
    if (!l.length) return;
    let lista = [];
    try { lista = JSON.parse(l[0].valor); } catch (e) { lista = []; }
    const nova = (Array.isArray(lista) ? lista : []).filter(function (x) { return mortos.indexOf(x) < 0; });
    await tx`update config set valor = ${JSON.stringify(nova)} where chave = ${chave}`;
  });
}

// Avisa os usuários da lista. Nunca lança erro: o aviso é um extra, o processo já foi gravado.
// Devolve { enviados, detalhes: [{ servico, status, motivo }] } (sem endereço completo: ele é como uma senha de entrega).
async function pushAvisar_(sql, usuarios, contato) {
  const detalhes = [];
  try {
    const chaves = await pushChaves_(sql, false);
    if (!chaves) return { enviados: 0, detalhes: detalhes };
    let enviados = 0;
    for (const uid of usuarios) {
      const l = await sql`select valor from config where chave = ${'push_u:' + uid}`;
      if (!l.length) continue;
      const lista = pushListaDe_(l[0].valor);
      const mortos = [];
      await Promise.all(lista.map(async function (ep) {
        let servico = '?';
        try { servico = new URL(ep).hostname; } catch (e) { /* segue */ }
        try {
          const r = await pushEnviarUm_(chaves, ep, contato);
          detalhes.push({ servico: servico, status: r.status, motivo: r.motivo });
          if (r.status >= 200 && r.status < 300) enviados++;
          else if (r.status === 404 || r.status === 410) mortos.push(ep);
        } catch (e) { detalhes.push({ servico: servico, status: 0, motivo: String((e && e.message) || e).substring(0, 120) }); }
      }));
      if (mortos.length) await pushRemover_(sql, uid, mortos);
    }
    // Fica no registro da função (Supabase > Edge Functions > nf > Logs): quantos avisos foram aceitos e, se não, por quê.
    console.log('Aviso no computador: ' + enviados + ' de ' + detalhes.length + ' aceitos. ' + detalhes.map(function (d) { return d.servico + '=' + d.status + (d.motivo && (d.status < 200 || d.status >= 300) ? ' (' + d.motivo + ')' : ''); }).join('; '));
    return { enviados: enviados, detalhes: detalhes };
  } catch (e) {
    console.error('Falha no aviso no computador: ' + (e && e.message));
    return { enviados: 0, detalhes: detalhes };
  }
}

// E-mail de contato exigido pelo padrão (vai no cabeçalho): o primeiro administrador ativo.
function pushContato_(tabelas) {
  const adm = ((tabelas && tabelas.USUARIOS) || []).filter(function (u) { return u.PERFIL === 'ADMIN' && u.STATUS === 'ATIVO'; })[0];
  return 'mailto:' + (adm ? adm.EMAIL : 'admin@igesdf.org.br');
}

/* ============================================================================
 * CAMADA DO BANCO (atender.js)
 * ----------------------------------------------------------------------------
 *  O motor (motor.mjs) é todo "de memória": não conversa com o banco.
 *  Esta camada faz a ponte:
 *    1. busca no banco o que o motor precisa (tabelas, sessão, tentativas de senha...);
 *    2. roda o motor;
 *    3. grava no banco tudo o que o motor pediu, numa transação só (tudo ou nada).
 *
 *  Leitura: não usa trava. As tabelas ficam em memória e só são lidas de novo quando a
 *  "versão" delas muda no banco (tabela "versoes").
 *  Gravação: pega uma trava do banco, de modo que uma gravação por vez (sem uma passar por cima da outra).
 * ========================================================================== */


const TABELAS_DADOS = Object.keys(TABELAS).filter(function (n) { return !TABELAS[n].imutavel; });

/* ---------- consultas prontas (uma por tabela) ---------- */

// Tabelas que não ficam em memória (histórico e logs): só são lidas inteiras no backup.
const TABELAS_IMUTAVEIS = Object.keys(TABELAS).filter(function (n) { return TABELAS[n].imutavel; });

const minusculo = function (s) { return s.toLowerCase(); };

const SQL_LER = {};
TABELAS_DADOS.forEach(function (nome) {
  const cols = TABELAS[nome].colunas.map(function (c) {
    const l = minusculo(c.n);
    if (c.t === 'data') return "coalesce(to_char(" + l + ", 'YYYY-MM-DD'), '') as \"" + c.n + '"';
    if (c.t === 'numero' || c.t === 'moeda' || c.t === 'pct') return l + '::float8 as "' + c.n + '"';
    return "coalesce(" + l + ", '') as \"" + c.n + '"';
  });
  SQL_LER[nome] = 'select ' + cols.join(', ') + ' from ' + minusculo(nome) + ' order by length(id), id';
});

function limparLinhas_(nome, linhas) {
  const numericas = TABELAS[nome].colunas.filter(function (c) { return c.t === 'numero' || c.t === 'moeda' || c.t === 'pct'; });
  return linhas.map(function (l) {
    const r = Object.assign({}, l);
    numericas.forEach(function (c) { if (r[c.n] === null || r[c.n] === undefined) r[c.n] = ''; });
    return r;
  });
}

/* ---------- memória das tabelas ---------- */

const memoria = new Map();      // tabela -> { versao: '12', linhas: [...] }
let segredoGuardado = '';

function esquecerTabela_(nome) {
  memoria.delete(nome);
}

async function tabelasAtuais_(q, versoes) {
  const faltam = TABELAS_DADOS.filter(function (n) {
    const m = memoria.get(n);
    return !m || m.versao !== String(versoes[n]);
  });
  if (faltam.length) {
    const lidas = await Promise.all(faltam.map(function (n) { return q.unsafe(SQL_LER[n]); }));
    faltam.forEach(function (n, i) {
      memoria.set(n, { versao: String(versoes[n]), linhas: limparLinhas_(n, Array.from(lidas[i])) });
    });
  }
  const t = {};
  const versaoLida = {};
  TABELAS_DADOS.forEach(function (n) { t[n] = memoria.get(n).linhas.slice(); versaoLida[n] = memoria.get(n).versao; });
  return { tabelas: t, versaoLida: versaoLida };
}

/* ---------- o que o motor precisa saber antes de rodar ---------- */

async function preCarregar_(q, info) {
  const consultas = [];
  const nomes = [];
  let pushUid = '';
  let pushChave = null;
  const pedir = function (nome, consulta) { nomes.push(nome); consultas.push(consulta); };

  pedir('versoes', q`select tabela, versao::text as versao from versoes`);
  if (!segredoGuardado) pedir('segredo', q`select valor from config where chave = 'segredo_token'`);
  const jti = info.token ? leitorDoToken_(info.token).j : '';
  if (jti) pedir('revogado', q`select 1 as x from sessoes_revogadas where jti = ${jti} and expira_em > now()`);
  if (info.email) pedir('tentativas', q`select falhas from tentativas where email_hash = ${chaveTentativas_(info.email)} and expira_em > now()`);
  info.notasObter.forEach(function (id) {
    pedir('hist:' + id, q`select data_hora as "DATA_HORA", acao as "ACAO", usuario as "USUARIO" from historico where tabela = 'NOTAS_FISCAIS' and registro_id = ${id} order by data_hora desc, length(id), id`);
  });
  if (info.uso) {
    pedir('uso', q`select dia, pedidos::text, ms_total::text, ms_max::text, erros::text from uso order by dia desc limit 31`);
    pedir('usoAcao', q`select dia, acao, pedidos::text, ms_total::text from uso_acao where dia in (select dia from uso order by dia desc limit 31)`);
  }
  if (info.contagens) {
    pedir('contagens', q.unsafe(ORDEM_IMPORTACAO.map(function (n) {
      return "select '" + n + "' as tabela, count(*)::int as n from " + minusculo(n);
    }).join(' union all ')));
  }
  if (info.backup) {
    TABELAS_IMUTAVEIS.forEach(function (n) {
      pedir('imut:' + n, q.unsafe('select ' + TABELAS[n].colunas.map(function (c) { return "coalesce(" + minusculo(c.n) + "::text, '') as \"" + c.n + '"'; }).join(', ') + ' from ' + minusculo(n) + ' order by length(id), id'));
    });
  }
  if (info.online) {
    // Quem esteve ativo nos últimos 5 minutos (lido direto do banco: a presença não passa pela memória do sistema).
    pedir('online', q`select u.nome from presenca p join usuarios u on u.id = p.usuario_id
                       where u.status = 'ATIVO' and p.em >= ${presencaHora_(PRESENCA_JANELA_SEG)} order by u.nome limit 60`);
  }
  if (info.painel) {
    // Painel do administrador: espaço do banco, última rotina de avisos e (se o banco tiver o agendador) a última execução agendada.
    // Cada consulta que pode falhar por falta de permissão devolve lista vazia em vez de derrubar o painel.
    const semFalha = function (consulta) { return consulta.catch(function () { return []; }); };
    pedir('painelBanco', q`select pg_database_size(current_database())::text as bytes`);
    pedir('painelTabelas', q`select c.relname as nome, pg_total_relation_size(c.oid)::text as bytes
                               from pg_class c join pg_namespace n on n.oid = c.relnamespace
                              where n.nspname = 'public' and c.relkind = 'r' order by pg_total_relation_size(c.oid) desc`);
    pedir('painelLimite', q`select valor from config where chave = 'limite_banco_mb'`);
    pedir('painelRotina', q`select data_hora, detalhe from logs where evento = 'MAPA_ROTINA' order by length(id) desc, id desc limit 1`);
    pedir('painelRotinaChave', q`select 1 as x from config where chave = 'chave_rotina_hash'`);
    pedir('painelAgenda', semFalha(q`select jobname, schedule, active::text as active from cron.job where jobname = 'nf-alertas-mapa' limit 1`));
    pedir('painelExecucao', semFalha(q`select to_char(start_time at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS') as inicio, status
                                         from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                                        where j.jobname = 'nf-alertas-mapa' order by d.start_time desc limit 1`));
  }
  if (info.alerta) pedir('alertaPadrao', q`select valor from config where chave = 'alerta_dias_padrao'`);
  if (info.rotinaHash) pedir('rotinaHash', q`select valor from config where chave = 'chave_rotina_hash'`);
  if (info.backupHash || info.backupInfo) pedir('backupHash', q`select valor from config where chave = 'chave_backup_hash'`);
  if (info.backupInfo) {
    pedir('backupManual', q`select data_hora from logs where evento = 'BACKUP' order by length(id) desc, id desc limit 1`);
    pedir('backupAuto', q`select data_hora from logs where evento = 'BACKUP_AUTOMATICO' order by length(id) desc, id desc limit 1`);
  }
  if (info.push) {
    // aviso no computador (push): lista de endereços de quem está logado e, para o registro, quem mais tem o mesmo endereço
    pushUid = info.token ? String(leitorDoToken_(info.token).u || '') : '';
    if (pushUid) pedir('pushLista', q`select valor from config where chave = ${'push_u:' + pushUid}`);
    if (info.pushEndpoint && pushEndpointValido_(info.pushEndpoint, pushPermitirLocal_())) {
      pedir('pushOutros', q`select chave, valor from config where starts_with(chave, 'push_u:') and position(${info.pushEndpoint} in valor) > 0`);
    }
    if (info.acoes.indexOf('push.obter') >= 0) pushChave = await pushChaves_(q, true);
  }
  const res = await Promise.all(consultas);
  const por = {};
  nomes.forEach(function (n, i) { por[n] = res[i]; });

  const versoes = {};
  por.versoes.forEach(function (l) { versoes[l.tabela] = l.versao; });
  if (por.segredo && por.segredo.length) segredoGuardado = por.segredo[0].valor;

  const pre = { segredo: segredoGuardado, revogados: {}, tentativas: {}, historico: {}, uso: null };
  if (por.revogado && por.revogado.length) pre.revogados[jti] = true;
  if (por.tentativas && por.tentativas.length) pre.tentativas[chaveTentativas_(info.email)] = Number(por.tentativas[0].falhas);
  info.notasObter.forEach(function (id) { pre.historico['NOTAS_FISCAIS|' + id] = Array.from(por['hist:' + id]); });
  if (por.uso) pre.uso = { dias: Array.from(por.uso), acoes: Array.from(por.usoAcao) };
  if (info.backup) {
    pre.backupImutaveis = {};
    TABELAS_IMUTAVEIS.forEach(function (n) { pre.backupImutaveis[n] = Array.from(por['imut:' + n]); });
  }
  if (por.alertaPadrao) pre.alertaPadrao = por.alertaPadrao.length ? String(por.alertaPadrao[0].valor) : '';
  if (por.rotinaHash) pre.rotinaHash = por.rotinaHash.length ? por.rotinaHash[0].valor : '';
  if (por.backupHash) pre.backupHash = por.backupHash.length ? por.backupHash[0].valor : '';
  if (info.online) pre.online = Array.from(por.online).map(function (l) { return String(l.nome); });
  if (info.painel) {
    const um = function (lista) { return lista && lista.length ? lista[0] : null; };
    pre.painel = {
      bytesBanco: Number((um(por.painelBanco) || {}).bytes || 0),
      tabelas: Array.from(por.painelTabelas).map(function (t) { return { nome: t.nome, bytes: Number(t.bytes) }; }),
      limiteMb: um(por.painelLimite) ? Number(um(por.painelLimite).valor) : 0,
      rotinaUltima: um(por.painelRotina) ? { quando: um(por.painelRotina).data_hora, detalhe: um(por.painelRotina).detalhe } : null,
      rotinaTemChave: !!um(por.painelRotinaChave),
      agenda: um(por.painelAgenda) ? { nome: um(por.painelAgenda).jobname, cron: um(por.painelAgenda).schedule, ativa: um(por.painelAgenda).active === 'true' } : null,
      execucao: um(por.painelExecucao) ? { quando: um(por.painelExecucao).inicio, situacao: um(por.painelExecucao).status } : null
    };
  }
  if (info.backupInfo) {
    pre.backupInfo = {
      manual: por.backupManual.length ? por.backupManual[0].data_hora : '',
      automatico: por.backupAuto.length ? por.backupAuto[0].data_hora : '',
      temChave: !!(por.backupHash && por.backupHash.length)
    };
  }
  if (info.push) {
    pre.pushDe = pushUid;
    pre.pushLista = por.pushLista && por.pushLista.length ? por.pushLista[0].valor : '';
    pre.pushOutros = por.pushOutros ? Array.from(por.pushOutros) : [];
    pre.pushPublica = pushChave ? pushChave.publica : '';
    pre.pushLocal = pushPermitirLocal_();
  }
  if (por.contagens) {
    pre.contagens = {};
    por.contagens.forEach(function (l) { pre.contagens[l.tabela] = l.n; });
  }
  return { versoes: versoes, pre: pre };
}

// Troca de senha: o bloqueio por tentativas é do e-mail de quem está logado (só dá para saber depois de ler os usuários).
async function tentativasDoLogado_(q, info, tabelas, pre) {
  if (info.acoes.indexOf('trocarSenha') < 0 || !info.token) return;
  const id = leitorDoToken_(info.token).u;
  const u = (tabelas.USUARIOS || []).filter(function (x) { return x.ID === id; })[0];
  if (!u) return;
  const chave = chaveTentativas_(String(u.EMAIL).toLowerCase());
  const l = await q`select falhas from tentativas where email_hash = ${chave} and expira_em > now()`;
  if (l.length) pre.tentativas[chave] = Number(l[0].falhas);
}

/* ---------- gravação ---------- */

function paraBanco_(def, reg, incluirId) {
  const o = {};
  def.colunas.forEach(function (c) {
    if (c.n === 'ID' && !incluirId) return;
    const v = reg[c.n];
    o[minusculo(c.n)] = (v === '' || v === undefined || v === null) ? null : v;
  });
  return o;
}

function colunasDe_(def, incluirId) {
  return def.colunas.filter(function (c) { return incluirId || c.n !== 'ID'; }).map(function (c) { return minusculo(c.n); });
}

// Insere em pedaços (o banco aceita no máximo 65 mil valores por comando).
function bdInserir_(tx, tabela, def, regs, incluirId) {
  const cols = colunasDe_(def, incluirId);
  const porPedaco = Math.max(1, Math.floor(30000 / cols.length));
  const comandos = [];
  for (let i = 0; i < regs.length; i += porPedaco) {
    const linhas = regs.slice(i, i + porPedaco).map(function (r) { return paraBanco_(def, r, incluirId); });
    comandos.push(tx`insert into ${tx(minusculo(tabela))} ${tx(linhas, ...cols)}`);
  }
  return comandos;
}

function comandosDe_(tx, op) {
  const def = TABELAS[op.tabela];
  switch (op.t) {
    case 'ins':
      return bdInserir_(tx, op.tabela, def, op.regs, !def.imutavel);
    case 'upd': {
      const nomes = Object.keys(op.colunas);
      if (!nomes.length) return [];
      const v = {};
      nomes.forEach(function (n) {
        const x = op.colunas[n];
        v[minusculo(n)] = (x === '' || x === undefined || x === null) ? null : x;
      });
      return [tx`update ${tx(minusculo(op.tabela))} set ${tx(v, ...nomes.map(minusculo))} where id = ${op.id}`];
    }
    case 'excluir':
      return [tx`delete from ${tx(minusculo(op.tabela))} where id = any(${op.ids})`];
    case 'rev':
      return [tx`insert into sessoes_revogadas (jti, expira_em) values (${op.jti}, to_timestamp(${op.ate})) on conflict (jti) do nothing`,
        tx`delete from sessoes_revogadas where expira_em < now()`];
    case 'tent_mais':
      return [tx`insert into tentativas (email_hash, falhas, expira_em) values (${op.chave}, 1, now() + ${op.minutos + ' minutes'}::interval)
        on conflict (email_hash) do update set
          falhas = case when tentativas.expira_em < now() then 1 else tentativas.falhas + 1 end,
          expira_em = excluded.expira_em`,
        tx`delete from tentativas where expira_em < now() - interval '1 day'`];
    case 'cfg':
      return [tx`insert into config (chave, valor) values (${op.chave}, ${op.valor}) on conflict (chave) do update set valor = excluded.valor`];
    case 'tent_zerar':
      return [tx`delete from tentativas where email_hash = ${op.chave}`];
    case 'importar': {
      const cmds = [];
      const nome = minusculo(op.tabela);
      if (op.limpar) cmds.push(tx`delete from ${tx(nome)}`);
      if (op.regs.length) {
        // Registros que já existem (mesmo ID ou mesma chave única) são trocados pelos novos.
        const ids = op.regs.map(function (r) { return r.ID; });
        cmds.push(tx`delete from ${tx(nome)} where id = any(${ids})`);
        (def.unicos || []).forEach(function (grupo) {
          if (grupo.length !== 1) return;
          const col = minusculo(grupo[0]);
          const valores = op.regs.map(function (r) { return String(r[grupo[0]]).toLowerCase(); });
          cmds.push(tx`delete from ${tx(nome)} where lower(${tx(col)}) = any(${valores})`);
        });
        bdInserir_(tx, op.tabela, def, op.regs, true).forEach(function (c) { cmds.push(c); });
      }
      if (def.imutavel) {
        cmds.push(tx.unsafe("select setval('seq_" + nome + "', coalesce((select max(substring(id from '[0-9]+$')::bigint) from " + nome + "), 0) + 1, false)"));
      }
      return cmds;
    }
    default:
      throw new Error('Gravação desconhecida: ' + op.t);
  }
}

// Grava a lista inteira e sobe a versão das tabelas mexidas (quem estiver com a tabela em memória vai reler).
async function gravar_(tx, ops) {
  const cmds = [];
  const mexidas = {};
  ops.forEach(function (op) {
    comandosDe_(tx, op).forEach(function (c) { cmds.push(c); });
    if (op.tabela && TABELAS_DADOS.indexOf(op.tabela) >= 0) mexidas[op.tabela] = true;
  });
  const nomes = Object.keys(mexidas);
  const subir = nomes.length
    ? tx`update versoes set versao = versao + 1 where tabela = any(${nomes}) returning tabela, versao::text as versao`
    : null;
  if (subir) cmds.push(subir);
  const res = await Promise.all(cmds);
  const novas = {};
  if (subir) Array.from(res[res.length - 1]).forEach(function (l) { novas[l.tabela] = l.versao; });
  return novas;
}

/* ---------- um pedido, do começo ao fim ---------- */

async function executar_(q, travado, pedido, info) {
  const base = await preCarregar_(q, info);
  const lidas = await tabelasAtuais_(q, base.versoes);
  await tentativasDoLogado_(q, info, lidas.tabelas, base.pre);
  const r = rodar_(pedido, { tabelas: lidas.tabelas, pre: base.pre });
  const ok = r.resposta.ok !== false;
  const ops = r.ops.filter(function (o) { return ok || o.sempre; });
  let novas = {};
  if (ops.length) {
    if (travado) novas = await gravar_(q, ops);
    else novas = await q.begin(function (tx) { return gravar_(tx, ops); });
  }
  return { r: r, ok: ok, ops: ops, novas: novas, versaoLida: lidas.versaoLida };
}

// Depois que a transação terminou bem: guarda na memória as tabelas que este pedido mexeu (se mais ninguém mexeu nelas).
function atualizarMemoria_(res, travado) {
  if (!res.ops.length) return;
  const importadas = {};
  res.ops.forEach(function (o) { if (o.t === 'importar') importadas[o.tabela] = true; });
  Object.keys(res.novas).forEach(function (nome) {
    const lida = res.versaoLida[nome];
    const nova = res.novas[nome];
    const seguro = travado && res.ok && !importadas[nome] && lida !== undefined && BigInt(nova) === BigInt(lida) + 1n && res.r.tabelas[nome];
    if (seguro) memoria.set(nome, { versao: String(nova), linhas: res.r.tabelas[nome] });
    else esquecerTabela_(nome);
  });
}

function respostaDeFalha_(e) {
  const texto = String((e && e.message) || e);
  console.error('Falha ao atender o pedido: ' + texto);
  if (e && (e.code === '55P03' || /lock timeout|canceling statement due to lock/i.test(texto))) {
    return { ok: false, erro: 'O sistema está ocupado. Tente novamente em alguns segundos.', codigo: 'INTERNO' };
  }
  return { ok: false, erro: 'Não consegui falar com o banco de dados. Tente de novo em instantes e, se continuar, avise o administrador.', codigo: 'INTERNO' };
}

function registrarUso_(sql, pedido, ms, ok) {
  const dia = agora_().substring(0, 10);
  const acao = String((pedido && typeof pedido === 'object' && pedido.acao) || '?').substring(0, 40);
  return Promise.all([
    sql`insert into uso (dia, pedidos, ms_total, ms_max, erros) values (${dia}, 1, ${ms}, ${ms}, ${ok ? 0 : 1})
        on conflict (dia) do update set pedidos = uso.pedidos + 1, ms_total = uso.ms_total + excluded.ms_total,
          ms_max = greatest(uso.ms_max, excluded.ms_max), erros = uso.erros + excluded.erros`,
    sql`insert into uso_acao (dia, acao, pedidos, ms_total, erros) values (${dia}, ${acao}, 1, ${ms}, ${ok ? 0 : 1})
        on conflict (dia, acao) do update set pedidos = uso_acao.pedidos + 1, ms_total = uso_acao.ms_total + excluded.ms_total,
          erros = uso_acao.erros + excluded.erros`
  ]).then(function () {
    if (Math.random() < 0.02) {
      return sql`delete from uso where dia < to_char(now() - interval '40 days', 'YYYY-MM-DD')`
        .then(function () { return sql`delete from uso_acao where dia < to_char(now() - interval '40 days', 'YYYY-MM-DD')`; });
    }
  }).catch(function (e) { console.error('Falha ao anotar o uso: ' + (e && e.message)); });
}

// Grava a atividade de quem pediu a lista de online (no máximo 1 vez por minuto por pessoa). Nunca derruba o pedido.
function presencaAnotar_(sql, usuarioId) {
  return sql`insert into presenca (usuario_id, em) values (${usuarioId}, ${agora_()})
             on conflict (usuario_id) do update set em = excluded.em where presenca.em < ${presencaHora_(PRESENCA_GRAVAR_SEG)}`
    .catch(function (e) { console.error('Falha ao anotar a presença: ' + (e && e.message)); });
}

/*  Atende um pedido da tela e devolve a resposta (objeto).
 *   sql      conexão do postgres.js
 *   pedido   { acao, dados, token, depois }
 *   opcoes   { depois: function(promessa) }  (quem chama pode deixar o registro de uso rodar "por trás")
 */
async function atender(sql, pedido, opcoes) {
  opcoes = opcoes || {};
  const inicio = Date.now();
  const info = classificar_(pedido);
  let resposta;
  let pushPendente = null;
  let presencaPendente = null;
  try {
    if (!info.valido || info.semBanco) {
      resposta = rodar_(pedido, { tabelas: {}, pre: {} }).resposta;
    } else if (info.grava) {
      let res;
      try {
        res = await sql.begin(async function (tx) {
          await tx`set local lock_timeout = '20s'`;
          await tx`select pg_advisory_xact_lock(${TRAVA_GRAVACAO})`;
          return executar_(tx, true, pedido, info);
        });
      } catch (e) {
        // A transação falhou (nada foi gravado). A memória pode ter ficado atrás do banco: relê tudo no próximo pedido.
        memoria.clear();
        throw e;
      }
      atualizarMemoria_(res, true);
      resposta = res.r.resposta;
      if (res.ok && res.r.push && res.r.push.length) pushPendente = pushAvisar_(sql, res.r.push, pushContato_(res.r.tabelas));
      if (res.ok && res.r.pushTeste) {
        // aviso de teste: espera o envio para devolver à tela o que cada serviço respondeu
        const t = await pushAvisar_(sql, [res.r.pushTeste], pushContato_(res.r.tabelas));
        resposta.dados = Object.assign({}, resposta.dados, { enviados: t.enviados, resultados: t.detalhes });
      }
    } else {
      const res = await executar_(sql, false, pedido, info);
      atualizarMemoria_(res, false);
      resposta = res.r.resposta;
      if (res.r.presenca && resposta.ok !== false) presencaPendente = presencaAnotar_(sql, res.r.presenca);
    }
  } catch (e) {
    resposta = respostaDeFalha_(e);
  }
  const ms = Date.now() - inicio;
  resposta.ms = ms;
  if (info.valido && !info.semBanco && !(pedido && (pedido.acao === 'uso.resumo' || pedido.acao === 'painel.resumo' || pedido.acao === 'online.listar'))) {
    const p = registrarUso_(sql, pedido, ms, resposta.ok !== false);
    if (opcoes.depois) opcoes.depois(p); else await p;
  }
  if (pushPendente) { if (opcoes.depois) opcoes.depois(pushPendente); else await pushPendente; }
  if (presencaPendente) { if (opcoes.depois) opcoes.depois(presencaPendente); else await presencaPendente; }
  return resposta;
}

/* ---------- instalação: cria o primeiro administrador (uma vez só) ---------- */

async function instalar(sql, chave, email) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    return { ok: false, erro: 'Informe um e-mail válido (…&email=seu@email.com).', codigo: 'VALIDACAO' };
  }
  try {
    return await sql.begin(async function (tx) {
      await tx`select pg_advisory_xact_lock(${TRAVA_GRAVACAO})`;
      const c = await tx`select valor from config where chave = 'chave_instalacao'`;
      const usuarios = await tx`select count(*)::int as n from usuarios`;
      if (usuarios[0].n > 0) {
        return { ok: false, erro: 'O sistema já foi instalado: já existe um administrador.', codigo: 'VALIDACAO' };
      }
      if (!c.length || String(c[0].valor) !== String(chave || '')) {
        return { ok: false, erro: 'Chave de instalação incorreta.', codigo: 'VALIDACAO' };
      }
      const senha = gerarSenhaTemporaria_();
      const sal = novoSal_();
      const agora = agora_();
      const segredo = (uuid_() + uuid_() + uuid_()).replace(/-/g, '');
      await tx`insert into config (chave, valor) values ('segredo_token', ${segredo}) on conflict (chave) do nothing`;
      await tx`insert into usuarios (id, nome, email, senha_hash, sal, perfil, trocar_senha, status, criado_em, criado_por, atualizado_em, atualizado_por)
        values ('USR-00001', 'Administrador', ${email}, ${hashSenha_(senha, sal)}, ${sal}, 'ADMIN', 'SIM', 'ATIVO', ${agora}, 'instalacao', ${agora}, 'instalacao')`;
      await tx`delete from config where chave = 'chave_instalacao'`;
      await tx`update versoes set versao = versao + 1 where tabela = 'USUARIOS'`;
      await tx`insert into logs (data_hora, nivel, usuario, evento, detalhe) values (${agora}, 'INFO', 'instalacao', 'INSTALACAO', ${'Administrador criado: ' + email})`;
      memoria.clear();
      segredoGuardado = '';
      return { ok: true, dados: { email: email, senhaTemporaria: senha, aviso: 'Anote a senha agora. Ela não aparece de novo. No primeiro acesso o sistema pede para trocá-la.' } };
    });
  } catch (e) {
    return respostaDeFalha_(e);
  }
}

function estado() {
  return { ok: true, dados: { sistema: CFG.NOME_SISTEMA, versao: CFG.VERSAO } };
}

function limparMemoria() {
  memoria.clear();
  segredoGuardado = '';
}


/* ============================================================================
 * SERVIDOR (a "porta" do Supabase)
 *  Recebe o pedido da tela, entrega para o atender() e devolve a resposta.
 *    POST  {acao, dados, token}  ->  {ok, dados} ou {ok:false, erro, codigo}
 *    GET   (sem nada)            ->  mostra que o sistema está no ar
 *    GET   ?instalar=CHAVE&email=...  ->  cria o primeiro administrador (uma vez só)
 *    GET   ?vivo=1                    ->  consulta mínima ao banco (rotina diária que evita a pausa do plano gratuito)
 * ========================================================================== */

const SRV_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400'
};
const SRV_MAX_IMPORTACAO = 8000000;   // a importação da planilha antiga manda pedaços maiores

let srvConexao = null;
function srvBanco_() {
  if (!srvConexao) {
    const url = Deno.env.get('NF_DB_URL') || Deno.env.get('SUPABASE_DB_URL');
    if (!url) throw new Error('Falta o endereço do banco (SUPABASE_DB_URL).');
    srvConexao = postgres(url, { prepare: false, max: 4, idle_timeout: 20, connect_timeout: 10 });
  }
  return srvConexao;
}

function srvResposta_(objeto, status) {
  return new Response(JSON.stringify(objeto), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SRV_CORS)
  });
}

async function srvAtender_(req) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: SRV_CORS });
  try {
    if (req.method === 'GET') {
      const u = new URL(req.url);
      if (u.searchParams.get('vivo')) {
        // Usado pela rotina diária que mantém o projeto ativo: faz uma consulta mínima ao banco. Não mostra nada de dados.
        await srvBanco_()`select 1`;
        return srvResposta_({ ok: true, dados: { vivo: true } });
      }
      const chave = u.searchParams.get('instalar');
      if (chave) return srvResposta_(await instalar(srvBanco_(), chave, u.searchParams.get('email')));
      return srvResposta_(estado());
    }
    if (req.method !== 'POST') return srvResposta_({ ok: false, erro: 'Pedido inválido.', codigo: 'VALIDACAO' }, 405);
    const bruto = await req.text();
    if (bruto.length > SRV_MAX_IMPORTACAO) return srvResposta_({ ok: false, erro: 'Pedido grande demais.', codigo: 'VALIDACAO' });
    let pedido;
    try { pedido = JSON.parse(bruto); } catch (e) { return srvResposta_({ ok: false, erro: 'Pedido inválido.', codigo: 'VALIDACAO' }); }
    const ehImportacao = pedido && typeof pedido === 'object' && /^importacao\.(conferir|gravar)$/.test(String(pedido.acao));
    if (ehImportacao && bruto.length > IMP.MAX_PEDIDO) {
      return srvResposta_({ ok: false, erro: 'Pedido grande demais.', codigo: 'VALIDACAO' });
    }
    if (bruto.length > CFG.MAX_PEDIDO && !ehImportacao && !(pedido && pedido.acao === 'migracao.importar')) {
      return srvResposta_({ ok: false, erro: 'Pedido grande demais.', codigo: 'VALIDACAO' });
    }
    const depois = (typeof EdgeRuntime !== 'undefined' && EdgeRuntime.waitUntil) ? function (p) { EdgeRuntime.waitUntil(p); } : null;
    return srvResposta_(await atender(srvBanco_(), pedido, { depois: depois }));
  } catch (e) {
    console.error('Erro no servidor: ' + (e && e.stack ? e.stack : e));
    return srvResposta_({ ok: false, erro: 'Erro interno. Tente de novo e, se continuar, avise o administrador.', codigo: 'INTERNO' });
  }
}

Deno.serve(srvAtender_);
