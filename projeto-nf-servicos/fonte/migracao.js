
/* ============================================================================
 * MIGRAÇÃO: trazer os dados da planilha antiga para o banco (só o ADMIN pode)
 *  A ferramenta "migrar.html" manda os dados em pedaços (até 2000 linhas por vez),
 *  das tabelas "pais" para as "filhas". Cada pedaço é gravado inteiro ou não é gravado.
 *  Pode ser repetido: registros com o mesmo ID são atualizados.
 * ========================================================================== */

const ORDEM_IMPORTACAO = ['IMPOSTOS', 'FORNECEDORES', 'SERVICOS', 'OFICINAS', 'OFICINA_SERVICOS', 'CENTROS_CUSTO', 'COLABORADORES', 'USUARIOS',
  'CONTRATOS', 'FORNECEDOR_SERVICOS', 'FORNECEDOR_IMPOSTOS', 'DIARIO', 'NOTAS_FISCAIS', 'NOTA_IMPOSTOS',
  'ETIQUETAS_SEI', 'TIPOS_PROCESSO', 'UNIDADES_SEI', 'FASES_PROCESSO', 'MAPA_PROCESSOS', 'MAPA_ACOMPANHANTES', 'HISTORICO', 'LOGS'];

ACOES['migracao.importar'] = { login: true, minimo: 'ADMIN', fn: acaoMigracaoImportar_ };
ACOES['migracao.conferir'] = { login: true, minimo: 'ADMIN', fn: acaoMigracaoConferir_ };

function converterLinhaImportada_(def, linha, posicao) {
  const reg = {};
  const onde = def.nome + ', linha ' + (posicao + 1) + ': ';
  def.colunas.forEach(function (col) {
    let v = linha ? linha[col.n] : '';
    if (v === undefined || v === null) v = '';
    if (typeof v === 'string') v = v.trim();
    if (v === '') { reg[col.n] = ''; return; }
    switch (col.t) {
      case 'numero': case 'moeda': case 'pct': {
        const n = numero_(v);
        if (n === null) throw negocio_(onde + col.n + ' não é um número ("' + v + '").');
        reg[col.n] = n;
        break;
      }
      case 'data': {
        const s = String(v).substring(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw negocio_(onde + col.n + ' não é uma data aaaa-mm-dd ("' + v + '").');
        reg[col.n] = s;
        break;
      }
      default:
        reg[col.n] = String(v);
    }
  });
  if (!reg.ID) throw negocio_(onde + 'faltou o ID.');
  return reg;
}

function acaoMigracaoImportar_(ctx, d) {
  const nome = String(d.tabela || '').toUpperCase();
  if (ORDEM_IMPORTACAO.indexOf(nome) < 0) throw negocio_('Tabela desconhecida: ' + d.tabela + '.');
  const def = def_(nome);
  const linhas = Array.isArray(d.linhas) ? d.linhas : [];
  if (linhas.length > 2000) throw negocio_('Envie no máximo 2000 linhas por vez.');
  if (d.limpar && nome === 'USUARIOS') throw negocio_('A tabela USUARIOS não pode ser limpa: você está usando uma conta dela.');
  const regs = linhas.map(function (l, i) { return converterLinhaImportada_(def, l, i); });
  _ops.push({ t: 'importar', tabela: nome, regs: regs, limpar: !!d.limpar });
  _tocadas[nome] = true;
  log_('AVISO', 'MIGRACAO', nome + ': ' + regs.length + ' linhas' + (d.limpar ? ' (tabela limpa antes)' : ''), ctx.usuario.EMAIL);
  return { tabela: nome, recebidas: regs.length };
}

function acaoMigracaoConferir_() {
  return { contagens: _pre.contagens || {} };
}
