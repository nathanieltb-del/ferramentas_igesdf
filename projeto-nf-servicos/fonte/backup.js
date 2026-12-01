
/* ============================================================================
 * BACKUP (só o administrador, e a rotina automática do Google Drive com chave própria)
 *  - backup.exportar    : o administrador baixa todos os dados (a tela monta o Excel e o JSON).
 *  - backup.resumo      : diz quando foi o último backup (manual e automático) e se a rotina tem chave.
 *  - backup.chave       : cria (ou troca) a chave da rotina automática. A chave aparece UMA vez; o banco guarda só a "impressão digital" dela.
 *  - backup.automatico  : usada pelo script do Google Drive. Só responde se a chave estiver certa.
 *  O backup NÃO leva a senha nem o "sal" dos usuários.
 * ========================================================================== */

const BACKUP_SEM_CAMPOS = { USUARIOS: ['SENHA_HASH', 'SAL'] };
const BACKUP_EVENTO_MANUAL = 'BACKUP';
const BACKUP_EVENTO_AUTO = 'BACKUP_AUTOMATICO';
const BACKUP_USUARIO_ROTINA = 'rotina-backup';

ACOES['backup.exportar'] = { minimo: 'ADMIN', fn: acaoBackupExportar_ };
ACOES['backup.resumo'] = { minimo: 'ADMIN', fn: acaoBackupResumo_ };
ACOES['backup.chave'] = { minimo: 'ADMIN', fn: acaoBackupChave_ };
ACOES['backup.automatico'] = { publico: true, fn: acaoBackupAutomatico_ };

function montarBackup_() {
  const imut = (_pre.backupImutaveis || {});
  const tabelas = ORDEM_IMPORTACAO.map(function (nome) {
    const def = def_(nome);
    const fora = BACKUP_SEM_CAMPOS[nome] || [];
    const colunas = def.colunas.map(function (c) { return c.n; }).filter(function (n) { return fora.indexOf(n) < 0; });
    const origem = def.imutavel ? (imut[nome] || []) : tabelaCarregada_(nome);
    const linhas = origem.map(function (r) {
      return colunas.map(function (n) { return r[n] === undefined || r[n] === null ? '' : r[n]; });
    });
    return { nome: nome, colunas: colunas, linhas: linhas };
  });
  const totais = {};
  tabelas.forEach(function (t) { totais[t.nome] = t.linhas.length; });
  return { geradoEm: agora_(), versaoSistema: CFG.VERSAO, tabelas: tabelas, totais: totais };
}

function textoTotais_(b) {
  return Object.keys(b.totais).filter(function (k) { return b.totais[k] > 0; }).map(function (k) { return k + ': ' + b.totais[k]; }).join('; ') || 'sem dados';
}

function acaoBackupExportar_(ctx) {
  const b = montarBackup_();
  log_('INFO', BACKUP_EVENTO_MANUAL, 'Backup baixado pelo administrador. ' + textoTotais_(b), ctx.usuario.EMAIL);
  return b;
}

function acaoBackupResumo_() {
  const i = _pre.backupInfo || {};
  return {
    ultimoManual: i.manual || '', ultimoAutomatico: i.automatico || '', temChave: !!i.temChave,
    agora: agora_()
  };
}

function acaoBackupChave_(ctx) {
  const chave = 'nfb_' + (uuid_() + uuid_()).replace(/-/g, '');
  _ops.push({ t: 'cfg', chave: 'chave_backup_hash', valor: sha256Hex_(chave) });
  log_('AVISO', 'BACKUP_CHAVE', 'Chave da rotina automática de backup criada ou trocada.', ctx.usuario.EMAIL);
  return { chave: chave, aviso: 'Guarde esta chave agora. Ela não aparece de novo. Se perder, crie outra (a anterior deixa de valer).' };
}

function acaoBackupAutomatico_(ctx, d) {
  const quem = 'backup-automatico';
  exigirSemBloqueio_(quem);
  const hash = _pre.backupHash || '';
  const recebida = String((d && d.chave) || '');
  if (!hash || !recebida || recebida.length > 200 || !iguais_(sha256Hex_(recebida), hash)) {
    registrarFalha_(quem);
    log_('AVISO', 'BACKUP_CHAVE_INVALIDA', 'Tentativa de backup automático com chave inválida.', BACKUP_USUARIO_ROTINA);
    throw negocio_('Chave inválida.', 'CREDENCIAIS');
  }
  limparTentativas_(quem);
  const b = montarBackup_();
  log_('INFO', BACKUP_EVENTO_AUTO, 'Backup automático entregue à rotina. ' + textoTotais_(b), BACKUP_USUARIO_ROTINA);
  return b;
}
