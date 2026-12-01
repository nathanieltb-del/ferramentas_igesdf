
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
