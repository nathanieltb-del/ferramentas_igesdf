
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
