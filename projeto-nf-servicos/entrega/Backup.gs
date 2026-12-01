/**
 * BACKUP AUTOMÁTICO DO SISTEMA DE NOTAS FISCAIS (IGESDF) PARA O GOOGLE DRIVE
 *
 * O que este script faz:
 *  - Todo dia, de madrugada, ele confere se já passaram 6 dias e meio desde o último backup.
 *  - Se passaram, ele pede os dados ao sistema (com a chave da rotina) e salva, no Drive, uma pasta com:
 *      1) um arquivo Excel (.xlsx), com uma aba para cada assunto;
 *      2) um arquivo JSON, com os mesmos dados.
 *  - Ele guarda as 12 últimas pastas e manda as mais antigas para a lixeira do Drive.
 *  - Se der erro, ele manda um e-mail para a conta dona do script (sem dados) e tenta de novo no dia seguinte.
 *
 * O backup NÃO leva senhas.
 *
 * COMO INSTALAR: siga o guia "GUIA_BACKUP.md". Resumo:
 *  1. Em script.google.com, crie um projeto novo e cole este arquivo inteiro.
 *  2. Em "Configurações do projeto" > "Propriedades do script", crie CHAVE_BACKUP e cole a chave
 *     que o sistema mostrou na tela Backup. NUNCA escreva a chave dentro deste arquivo.
 *  3. Execute "testarAgora" uma vez e aceite as permissões.
 *  4. Execute "instalarRotina" uma vez.
 */

const BK = {
  ENDERECO: 'https://gstkfryfsfyglunvamkc.supabase.co/functions/v1/nf',
  NOME_PASTA_RAIZ: 'Backup - Notas Fiscais IGESDF',
  PREFIXO: 'backup-notas-fiscais-',
  GUARDAR: 12,                    // quantas pastas de backup ficam no Drive
  INTERVALO_DIAS: 6.5,            // só faz um backup novo se o último tem mais que isso
  HORA_DA_ROTINA: 3,              // a rotina olha todo dia, perto das 3 da manhã
  LIMITE_CELULA: 45000            // o Google Planilhas aceita 50.000 letras por célula
};

/* ------------------------------------------------------------------ */
/*  PONTOS DE ENTRADA (os que você executa)                            */
/* ------------------------------------------------------------------ */

/** Roda um backup agora, sem esperar. Use para testar. */
function testarAgora() {
  const r = fazerBackup_();
  Logger.log('Backup salvo em: ' + r.urlPasta);
}

/** Cria a rotina diária. Execute UMA vez. Se executar de novo, ela se refaz sem duplicar. */
function instalarRotina() {
  removerRotina();
  ScriptApp.newTrigger('rodarSeNecessario').timeBased().everyDays(1).atHour(BK.HORA_DA_ROTINA).create();
  Logger.log('Rotina criada: todo dia perto das ' + BK.HORA_DA_ROTINA + ' h o script confere se precisa de um backup novo.');
}

/** Desliga a rotina. */
function removerRotina() {
  ScriptApp.getProjectTriggers().forEach(function (g) {
    if (g.getHandlerFunction() === 'rodarSeNecessario') ScriptApp.deleteTrigger(g);
  });
}

/** É o que a rotina diária chama. */
function rodarSeNecessario() {
  const props = PropertiesService.getScriptProperties();
  const ultimo = props.getProperty('ULTIMO_BACKUP');
  if (ultimo) {
    const dias = (Date.now() - new Date(ultimo).getTime()) / 86400000;
    if (dias < BK.INTERVALO_DIAS) return;           // ainda está em dia
  }
  try {
    fazerBackup_();
  } catch (e) {
    avisarErro_(e);
    throw e;                                        // fica registrado em "Execuções"; amanhã tenta de novo
  }
}

/* ------------------------------------------------------------------ */
/*  O BACKUP                                                           */
/* ------------------------------------------------------------------ */

function fazerBackup_() {
  const dados = buscarDados_();
  const agora = new Date();
  const carimbo = Utilities.formatDate(agora, 'America/Sao_Paulo', 'yyyy-MM-dd-HHmm');
  const raiz = pastaRaiz_();
  const pasta = raiz.createFolder(BK.PREFIXO + carimbo);

  // 1) JSON (o texto inteiro, sem cortes)
  pasta.createFile(BK.PREFIXO + carimbo + '.json', montarJson_(dados), 'application/json');

  // 2) Excel: monta uma planilha do Google, exporta como .xlsx e joga a planilha temporária na lixeira
  const planilha = montarPlanilha_(dados, BK.PREFIXO + carimbo);
  let excelOk = false;
  try {
    const xlsx = exportarXlsx_(planilha.getId());
    pasta.createFile(xlsx.setName(BK.PREFIXO + carimbo + '.xlsx'));
    DriveApp.getFileById(planilha.getId()).setTrashed(true);
    excelOk = true;
  } catch (e) {
    // Se a exportação falhar, a planilha do Google fica na pasta (ainda serve como backup).
    DriveApp.getFileById(planilha.getId()).moveTo(pasta);
    Logger.log('Não consegui gerar o .xlsx; deixei a planilha do Google na pasta. Motivo: ' + e.message);
  }

  PropertiesService.getScriptProperties().setProperties({
    ULTIMO_BACKUP: agora.toISOString(),
    ULTIMO_RESULTADO: excelOk ? 'ok' : 'ok, mas sem .xlsx (ficou a planilha do Google)'
  });
  manterSoOsUltimos_(raiz);
  return { urlPasta: pasta.getUrl(), excelOk: excelOk };
}

function buscarDados_() {
  const chave = PropertiesService.getScriptProperties().getProperty('CHAVE_BACKUP');
  if (!chave) throw new Error('Falta a propriedade do script CHAVE_BACKUP. Veja o passo 2 do guia.');
  const resp = UrlFetchApp.fetch(BK.ENDERECO, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ acao: 'backup.automatico', dados: { chave: chave } }),
    muteHttpExceptions: true
  });
  const codigo = resp.getResponseCode();
  let json = null;
  try { json = JSON.parse(resp.getContentText()); } catch (e) { /* trata abaixo */ }
  if (codigo !== 200 || !json) throw new Error('O sistema respondeu com erro HTTP ' + codigo + '.');
  if (!json.ok) throw new Error('O sistema recusou o pedido: ' + (json.erro || json.mensagem || json.codigo || 'sem detalhe') + '.');
  const d = json.dados;
  if (!d || !d.tabelas || !d.tabelas.length) throw new Error('A resposta do sistema veio sem tabelas.');
  return d;
}

/** JSON legível: cada linha de dados fica em uma linha do arquivo. */
function montarJson_(b) {
  const tabelas = b.tabelas.map(function (t) {
    return '  {"nome":' + JSON.stringify(t.nome) + ',"colunas":' + JSON.stringify(t.colunas) + ',"linhas":[\n' +
      t.linhas.map(function (l) { return '   ' + JSON.stringify(l); }).join(',\n') + '\n  ]}';
  });
  return '{\n "geradoEm":' + JSON.stringify(b.geradoEm) + ',\n "versaoSistema":' + JSON.stringify(b.versaoSistema) +
    ',\n "totais":' + JSON.stringify(b.totais) + ',\n "tabelas":[\n' + tabelas.join(',\n') + '\n ]\n}\n';
}

/** Uma aba "Resumo" e uma aba para cada tabela. Tudo como TEXTO, para o Excel não mexer (zeros, "=..." etc.). */
function montarPlanilha_(b, nome) {
  const planilha = SpreadsheetApp.create(nome);
  const usados = { 'resumo': true };
  let cortes = 0;

  const resumo = planilha.getSheets()[0];
  resumo.setName('Resumo');
  const linhasResumo = [
    ['Backup do Sistema de Notas Fiscais de Serviços (IGESDF)', ''],
    ['Gerado em', String(b.geradoEm)],
    ['Versão do sistema', String(b.versaoSistema)],
    ['Senhas', 'Não fazem parte do backup.'],
    ['', ''],
    ['Aba (assunto)', 'Linhas']
  ];
  const abas = [];
  b.tabelas.forEach(function (t) {
    const nomeAba = nomeDeAba_(t.nome, usados);
    abas.push({ t: t, nomeAba: nomeAba });
    linhasResumo.push([nomeAba, t.linhas.length]);
  });

  abas.forEach(function (a) {
    const folha = planilha.insertSheet(a.nomeAba);
    const colunas = a.t.colunas.length;
    const matriz = [a.t.colunas.map(String)].concat(a.t.linhas.map(function (l) {
      return l.map(function (v) {
        if (v === null || v === undefined) return '';
        if (typeof v === 'number') return v;
        let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
        if (s.length > BK.LIMITE_CELULA) { s = s.substring(0, BK.LIMITE_CELULA) + '… [cortado]'; cortes++; }
        return s;
      });
    }));
    folha.getRange(1, 1, matriz.length, colunas).setNumberFormat('@').setValues(matriz);   // '@' = formato Texto: "=..." fica como texto
    folha.getRange(1, 1, 1, colunas).setFontWeight('bold').setBackground('#1E5B7B').setFontColor('#FFFFFF');
    folha.setFrozenRows(1);
  });

  if (cortes) linhasResumo.push(['', ''], ['Atenção', cortes + ' célula(s) com texto longo foram cortadas aqui. O arquivo JSON tem o texto inteiro.']);
  resumo.getRange(1, 1, linhasResumo.length, 2).setNumberFormat('@').setValues(linhasResumo.map(function (l) { return [String(l[0]), typeof l[1] === 'number' ? l[1] : String(l[1])]; }));
  resumo.getRange(1, 1).setFontWeight('bold').setFontSize(13);
  resumo.getRange(6, 1, 1, 2).setFontWeight('bold');
  resumo.setColumnWidth(1, 260); resumo.setColumnWidth(2, 380);
  SpreadsheetApp.flush();
  return planilha;
}

/** Nome de aba: até 31 letras, sem [ ] : * ? / \ e sem repetir. */
function nomeDeAba_(nome, usados) {
  const base = String(nome).replace(/[\[\]:*?\/\\]/g, ' ').trim().substring(0, 31) || 'Aba';
  let n = base, i = 2;
  while (usados[n.toLowerCase()]) { n = base.substring(0, 31 - String(i).length - 1) + '_' + i; i++; }
  usados[n.toLowerCase()] = true;
  return n;
}

function exportarXlsx_(idPlanilha) {
  const url = 'https://docs.google.com/spreadsheets/d/' + idPlanilha + '/export?format=xlsx';
  const resp = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) throw new Error('Exportação para .xlsx falhou (HTTP ' + resp.getResponseCode() + ').');
  return resp.getBlob();
}

/* ------------------------------------------------------------------ */
/*  PASTAS                                                             */
/* ------------------------------------------------------------------ */

function pastaRaiz_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PASTA_RAIZ_ID');
  if (id) {
    try { const p = DriveApp.getFolderById(id); if (!p.isTrashed()) return p; } catch (e) { /* cria outra */ }
  }
  const p = DriveApp.createFolder(BK.NOME_PASTA_RAIZ);
  props.setProperty('PASTA_RAIZ_ID', p.getId());
  return p;
}

/** Guarda as últimas BK.GUARDAR pastas (o nome tem a data, então a ordem do nome é a ordem do tempo). */
function manterSoOsUltimos_(raiz) {
  const nomes = [];
  const it = raiz.getFolders();
  while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf(BK.PREFIXO) === 0) nomes.push({ nome: f.getName(), pasta: f }); }
  nomes.sort(function (a, b) { return a.nome < b.nome ? 1 : (a.nome > b.nome ? -1 : 0); });   // mais novas primeiro
  nomes.slice(BK.GUARDAR).forEach(function (x) { x.pasta.setTrashed(true); });                 // lixeira: dá para recuperar por 30 dias
}

/* ------------------------------------------------------------------ */
/*  AVISO DE ERRO                                                      */
/* ------------------------------------------------------------------ */

function avisarErro_(e) {
  try {
    PropertiesService.getScriptProperties().setProperty('ULTIMO_RESULTADO', 'ERRO: ' + e.message);
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
      'Falha no backup automático do Sistema de Notas Fiscais',
      'O backup automático não terminou.\n\nMotivo: ' + e.message +
      '\n\nO script tenta de novo amanhã. Se o erro continuar, confira a chave (tela Backup do sistema) e as permissões do script.');
  } catch (x) { /* sem e-mail: o erro continua em "Execuções" */ }
}
