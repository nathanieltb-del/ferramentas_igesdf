
/* =====================================================================
   QUEM ESTÁ ONLINE (faixa no alto de todas as telas, para todos os perfis)
   Mostra só a quantidade e os nomes. Atualiza ao abrir e a cada 2 minutos,
   e só quando a aba está visível. Cada chamada também avisa o servidor de que a pessoa está ativa.
   ===================================================================== */
const PRESENCA_INTERVALO_MS = 120000;
let presencaTemporizador = null;

function textoOnline(r) {
  if (!r || !r.total) return '';
  if (r.total === 1) return 'Só você está online agora.';
  return r.total + ' pessoas online agora: ' + r.nomes.join(', ') + '.';
}

async function atualizarPresenca() {
  const faixa = document.getElementById('faixa-online');
  if (!faixa || !estado.usuario || document.visibilityState !== 'visible') return;
  try {
    const r = await chamar('online.listar', {});
    const texto = textoOnline(r);
    const alvo = faixa.querySelector('.faixa-online-texto');
    if (texto && alvo.textContent !== texto) alvo.textContent = texto;
    faixa.hidden = !texto;
  } catch (e) { /* a lista de online nunca atrapalha o trabalho: se falhar, tenta de novo no próximo ciclo */ }
}

function pararPresenca() {
  if (presencaTemporizador) { clearInterval(presencaTemporizador); presencaTemporizador = null; }
}

function iniciarPresenca() {
  pararPresenca();
  if (MODO_LOCAL) return;
  atualizarPresenca();
  presencaTemporizador = setInterval(atualizarPresenca, PRESENCA_INTERVALO_MS);
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualizarPresenca(); });
