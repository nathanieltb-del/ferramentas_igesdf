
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
