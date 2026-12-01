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

import {
  CFG, TABELAS, rodar_, classificar_, leitorDoToken_, hashSenha_, gerarSenhaTemporaria_, novoSal_,
  agora_, chaveTentativas_, uuid_, ORDEM_IMPORTACAO, pushEndpointValido_, PRESENCA_JANELA_SEG, PRESENCA_GRAVAR_SEG, presencaHora_
} from '../build/motor.mjs';
import { TRAVA_GRAVACAO, pushChaves_, pushPermitirLocal_, pushAvisar_, pushContato_ } from './push.js';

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
export async function atender(sql, pedido, opcoes) {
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

export async function instalar(sql, chave, email) {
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

export function estado() {
  return { ok: true, dados: { sistema: CFG.NOME_SISTEMA, versao: CFG.VERSAO } };
}

export function limparMemoria() {
  memoria.clear();
  segredoGuardado = '';
}
