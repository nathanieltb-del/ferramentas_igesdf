/* ============================================================================
 * EXPORTAR PARA O SUPABASE
 * ----------------------------------------------------------------------------
 *  Este arquivo é SÓ para a mudança de sistema. Ele NÃO altera o Code.gs
 *  e NÃO mexe na planilha: só LÊ os dados e guarda uma cópia em um arquivo
 *  (.json) no seu Google Drive.
 *
 *  Como usar:
 *   1. No editor do Apps Script (o mesmo projeto do sistema), clique em "+" ao lado
 *      de "Arquivos" e escolha "Script". Dê o nome  Exportar  e cole TODO este texto.
 *   2. Escolha a função  exportarParaSupabase  na lista do alto e clique em "Executar".
 *   3. Na primeira vez o Google pede autorização (acesso ao Drive): autorize.
 *   4. Quando terminar, aparece o nome do arquivo criado no seu Drive.
 *      Baixe esse arquivo: ele será usado na página "migrar.html".
 *
 *  Pode rodar quantas vezes quiser. Cada vez cria um arquivo novo.
 * ========================================================================== */

function exportarParaSupabase() {
  // Limpa a memória de leitura, para pegar o que está na planilha agora.
  Object.keys(TABELAS).forEach(function (nome) { invalidarCache_(nome); });

  const saida = { formato: 'nf-exportacao-1', geradoEm: agora_(), versao: CFG.VERSAO, tabelas: {}, contagens: {} };
  Object.keys(TABELAS).forEach(function (nome) {
    let linhas = ler_(nome).map(function (r) { const c = Object.assign({}, r); delete c._linha; return c; });
    // Os LOGS só servem para consulta: levamos os 3.000 mais recentes.
    if (nome === 'LOGS' && linhas.length > 3000) linhas = linhas.slice(linhas.length - 3000);
    saida.tabelas[nome] = linhas;
    saida.contagens[nome] = linhas.length;
  });

  const carimbo = Utilities.formatDate(new Date(), CFG.FUSO, 'yyyy-MM-dd_HH-mm');
  const nomeArquivo = 'nf_exportacao_' + carimbo + '.json';
  const arquivo = DriveApp.createFile(nomeArquivo, JSON.stringify(saida), 'application/json');

  const resumo = Object.keys(saida.contagens).map(function (n) { return n + ': ' + saida.contagens[n]; }).join('\n');
  const texto = 'Pronto! Arquivo criado no seu Google Drive:\n' + nomeArquivo + '\n' + arquivo.getUrl() + '\n\nRegistros exportados:\n' + resumo;
  Logger.log(texto);
  try { SpreadsheetApp.getUi().alert(texto); } catch (e) { /* rodando pelo editor: o texto já está no registro de execução */ }
  return texto;
}
