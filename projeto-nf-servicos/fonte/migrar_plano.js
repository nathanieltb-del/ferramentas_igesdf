/* Plano da migração: transforma o arquivo exportado do Apps Script em uma lista de pedidos para o sistema novo.
 * Primeiro limpa as tabelas (das "filhas" para as "pais"), depois grava (das "pais" para as "filhas").
 * A tabela USUARIOS vai por último e não é limpada (quem está importando está usando uma conta dela). */
const ORDEM_DAS_TABELAS = ['IMPOSTOS', 'FORNECEDORES', 'SERVICOS', 'OFICINAS', 'CENTROS_CUSTO', 'COLABORADORES', 'USUARIOS',
  'CONTRATOS', 'FORNECEDOR_SERVICOS', 'FORNECEDOR_IMPOSTOS', 'DIARIO', 'NOTAS_FISCAIS', 'NOTA_IMPOSTOS', 'HISTORICO', 'LOGS'];

function planejarEnvios_(exportacao, limiteBytes) {
  limiteBytes = limiteBytes || 1500000;
  if (!exportacao || exportacao.formato !== 'nf-exportacao-1' || !exportacao.tabelas) {
    throw new Error('Este arquivo não parece ser a exportação do sistema (esperado: formato nf-exportacao-1).');
  }
  ORDEM_DAS_TABELAS.forEach(function (t) {
    if (!Array.isArray(exportacao.tabelas[t])) throw new Error('O arquivo não traz a tabela ' + t + '. Exporte de novo.');
  });
  const pedidos = [];
  ORDEM_DAS_TABELAS.slice().reverse().forEach(function (t) {
    if (t !== 'USUARIOS') pedidos.push({ fase: 'limpar', tabela: t, limpar: true, linhas: [] });
  });
  const cargas = ORDEM_DAS_TABELAS.filter(function (t) { return t !== 'USUARIOS'; }).concat(['USUARIOS']);
  cargas.forEach(function (t) {
    let linhas = exportacao.tabelas[t].slice();
    if (t === 'CENTROS_CUSTO') {   // quem tem "pai" vai depois do pai
      linhas.sort(function (a, b) { return (a.CENTRO_PAI_ID ? 1 : 0) - (b.CENTRO_PAI_ID ? 1 : 0); });
    }
    let atual = [], tamanho = 0;
    linhas.forEach(function (l) {
      const n = JSON.stringify(l).length;
      if (atual.length && (atual.length >= 2000 || tamanho + n > limiteBytes)) {
        pedidos.push({ fase: 'gravar', tabela: t, limpar: false, linhas: atual });
        atual = []; tamanho = 0;
      }
      atual.push(l); tamanho += n;
    });
    if (atual.length) pedidos.push({ fase: 'gravar', tabela: t, limpar: false, linhas: atual });
  });
  return pedidos;
}
