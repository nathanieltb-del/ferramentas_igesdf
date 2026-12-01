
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
