/* ============================================================================
 * PUSH (parte da rede): guarda a chave de envio e manda o aviso aos navegadores.
 *  - A chave (par VAPID) é criada sozinha na primeira vez e fica na tabela "config" do banco.
 *    Ninguém precisa copiar nem colar chave. A parte privada nunca sai do servidor.
 *  - O aviso vai SEM conteúdo (sem número de processo nem nome de fornecedor).
 *    A tela do navegador (sw.js) escreve a mensagem fixa.
 *  - Só roda DEPOIS que a gravação do Diário deu certo. Se falhar, o resto do sistema não é afetado.
 * ========================================================================== */

import { pushEndpointValido_, pushListaDe_ } from '../build/motor.mjs';

export const TRAVA_GRAVACAO = 7461001;                     // número da trava (advisory lock) do sistema
const PUSH_VALIDADE_SEG = 43200;      // se o computador estiver desligado, o aviso vale por 12 horas
let pushChavesMemoria = null;

function pushBase64Url_(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function pushTextoBase64Url_(t) { return pushBase64Url_(new TextEncoder().encode(t)); }

// Lê as chaves do banco. Com "criar", gera o par de chaves se ainda não existir.
export async function pushChaves_(sql, criar) {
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

export function pushPermitirLocal_() {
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
export async function pushAvisar_(sql, usuarios, contato) {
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
export function pushContato_(tabelas) {
  const adm = ((tabelas && tabelas.USUARIOS) || []).filter(function (u) { return u.PERFIL === 'ADMIN' && u.STATUS === 'ATIVO'; })[0];
  return 'mailto:' + (adm ? adm.EMAIL : 'admin@igesdf.org.br');
}
