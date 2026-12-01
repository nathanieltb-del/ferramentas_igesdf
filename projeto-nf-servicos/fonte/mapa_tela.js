/* =====================================================================
   MAPA DE PROCESSOS (versão 2.0)
   Controla os processos do setor: fase, prazo, responsável, alertas e indicadores.
   - Painel: o que está vencido, o que vence em breve, quadros por responsável, tipo e fase.
   - Processos: lista com filtros, semáforo de prazo, cadastro, edição e exclusão.
   - Alertas: lista dos processos vencidos e a vencer; popup ao entrar no sistema e aviso no computador (push).
   Os dados vêm de mapa.listar. Cada pessoa escolhe os próprios dias de alerta em "Meus alertas".
   A fase de cada processo pertence a um grupo: Em curso (gera alerta), Suspenso ou Encerrado.
   ===================================================================== */
// Filtro que o Painel passa para a lista de Processos (some depois de usado).
let mapaFiltroInicial = null;

const nomeSemEmail = rotulo => String(rotulo || '').replace(/ \([^()]*\)$/, '');
const mapaAberto = r => r.STATUS === 'ATIVO' && r.GRUPO === 'EM_CURSO';
const MAPA_PRIORIDADES = [['ALTA', 'Alta'], ['MEDIA', 'Média'], ['BAIXA', 'Baixa']];
const mapaNomePrioridade = v => (MAPA_PRIORIDADES.find(x => x[0] === v) || ['', ''])[1];
const MAPA_GRUPOS = { EM_CURSO: 'Em curso', SUSPENSO: 'Suspenso', ENCERRADO: 'Encerrado' };

// "Venceu há 2 dias", "Vence hoje", "Vence em 3 dias". Sem prazo: "Sem prazo".
function mapaTextoPrazo(r) {
  if (r.DIAS === null || r.DIAS === undefined) return 'Sem prazo';
  const n = Math.abs(r.DIAS);
  if (r.DIAS < 0) return 'Venceu há ' + n + (n === 1 ? ' dia' : ' dias');
  if (r.DIAS === 0) return 'Vence hoje';
  if (r.DIAS === 1) return 'Vence amanhã';
  return 'Vence em ' + r.DIAS + ' dias';
}
// Selo do semáforo. A cor ajuda, mas o texto sempre diz a mesma coisa.
function mapaSelo(r) {
  switch (r.SEMAFORO) {
    case 'VERMELHO': return h('span', { class: 'selo vermelho', texto: mapaTextoPrazo(r) });
    case 'AMARELO': return h('span', { class: 'selo amarelo', texto: mapaTextoPrazo(r) });
    case 'VERDE': return h('span', { class: 'selo verde', texto: mapaTextoPrazo(r) });
    case 'SEM_PRAZO': return h('span', { class: 'selo', texto: 'Sem prazo' });
    case 'SUSPENSO': return h('span', { class: 'selo inativo', texto: 'Suspenso' });
    case 'FECHADO': return h('span', { class: 'selo inativo', texto: r.DATA_CONCLUSAO ? 'Encerrado em ' + dataBr(r.DATA_CONCLUSAO) : 'Encerrado' });
    default: return h('span', { class: 'selo inativo', texto: 'Inativo' });
  }
}
function mapaNomeRef(dados, chave, id) {
  const o = ((dados.referencias || {})[chave] || []).find(x => x.id === id);
  return o ? (chave === 'USUARIOS' ? nomeSemEmail(o.rotulo) : o.rotulo) : (chave === 'USUARIOS' ? (id || '') : '');
}
const mapaNomeUsuario = (dados, id) => mapaNomeRef(dados, 'USUARIOS', id);
const mapaNomeEtiqueta = (dados, id) => mapaNomeRef(dados, 'ETIQUETAS', id);
function mapaNomeFase(dados, id) {
  const o = (dados.fases || []).find(x => x.id === id);
  return o ? o.rotulo : '';
}

/* ---------- Meus alertas ---------- */
async function janelaMeusAlertas(aoSalvar) {
  let r;
  try { r = await chamar('alertas.obter', {}, { semCache: true }); } catch (e) { toque(e.message, 5000); return; }
  const erro = h('div');
  const campo = h('input', { type: 'text', id: 'al-dias', autocomplete: 'off', inputmode: 'numeric', placeholder: 'Ex.: 7, 3, 1', value: r.meus === '0' ? '0' : r.meus });
  const texto = lista => lista.length ? lista.join(', ') + ' dias antes' : 'só no dia do prazo e quando vencer';
  const padraoTxt = h('p', { class: 'ajuda', texto: 'Padrão do sistema: ' + texto(r.padrao) + '.' });
  const salvar = h('button', { type: 'submit', class: 'botao', texto: 'Salvar' });
  let janela;
  const guardar = valor => enviar(salvar, erro, 'Salvando…', async () => {
    await chamar('alertas.salvar', { dias: valor });
    janela.close();
    toque(valor === '' ? 'Voltou ao padrão do sistema.' : 'Dias de alerta salvos.');
    if (aoSalvar) await aoSalvar();
  });
  let administrador = null;
  if (pode('ADMIN')) {
    const padrao = h('input', { type: 'text', id: 'al-padrao', autocomplete: 'off', inputmode: 'numeric', value: r.padrao.length ? r.padrao.join(', ') : '0' });
    const erroPadrao = h('div');
    const botaoPadrao = h('button', { type: 'button', class: 'botao claro', texto: 'Salvar o padrão do sistema' });
    botaoPadrao.addEventListener('click', () => enviar(botaoPadrao, erroPadrao, 'Salvando…', async () => {
      await chamar('alertas.padrao', { dias: padrao.value });
      janela.close(); toque('Padrão do sistema salvo.'); if (aoSalvar) await aoSalvar();
    }));
    administrador = h('div', { class: 'campo', style: 'margin-top:18px;padding-top:14px;border-top:1px solid var(--linha)' },
      h('label', { for: 'al-padrao', texto: 'Padrão do sistema (só o administrador muda)' }), erroPadrao, padrao,
      h('p', { class: 'ajuda', texto: 'Vale para quem não escolheu os próprios dias. Deixe vazio para voltar a 7, 3 e 1.' }), botaoPadrao);
  }
  const form = h('form', { novalidate: true, onsubmit: ev => { ev.preventDefault(); guardar(campo.value.trim()); } },
    h('div', { class: 'jan-corpo' }, h('h2', { texto: 'Meus alertas de prazo' }),
      h('p', { class: 'ajuda-janela', texto: 'Você é avisado dos processos em que é responsável ou acompanhante. Escolha quantos dias antes do prazo quer o aviso. O sistema também avisa no dia do prazo e, depois dele, todo dia enquanto o processo estiver vencido.' }),
      erro,
      h('div', { class: 'campo' }, h('label', { for: 'al-dias', texto: 'Dias antes do prazo' }), campo,
        h('p', { class: 'ajuda', texto: 'Separe por vírgula. Exemplo: 10, 5, 2. Digite 0 para ser avisado só no dia do prazo e quando vencer. Use até 8 datas, de 1 a 365 dias.' }),
        h('p', { class: 'ajuda', role: 'status', texto: 'Hoje você recebe: ' + texto(r.efetivos) + '.' }), padraoTxt),
      administrador),
    h('div', { class: 'jan-pe' },
      h('button', { type: 'button', class: 'botao claro', texto: 'Voltar ao padrão', onclick: () => guardar('') }),
      h('button', { type: 'button', class: 'botao claro', texto: 'Cancelar', onclick: () => janela.close() }), salvar));
  janela = abrirJanela(form);
  campo.focus();
}

/* ---------- Itens que o usuário cria na hora (tipo, unidade, fase, etiqueta) ---------- */
const MAPA_ITENS = {
  tipo: { chave: 'TIPOS', nome: 'tipo de processo', um: 'um', titulo: 'Novo tipo de processo', rotulo: 'Nome do tipo', exemplo: 'Ex.: Gerencial' },
  unidade: { chave: 'UNIDADES', nome: 'unidade', um: 'uma', titulo: 'Nova unidade', rotulo: 'Sigla da unidade', exemplo: 'Ex.: NUCON' },
  fase: { chave: null, nome: 'fase', um: 'uma', titulo: 'Nova fase', rotulo: 'Nome da fase', exemplo: 'Ex.: Aguardando assinatura' },
  etiqueta: { chave: 'ETIQUETAS', nome: 'etiqueta', um: 'uma', titulo: 'Nova etiqueta do SEI', rotulo: 'Nome da etiqueta', exemplo: 'Escreva como aparece no SEI' }
};
// Lista atual de um tipo de item (as fases ficam em dados.fases; as outras listas, em dados.referencias).
function mapaItensDe(dados, item) { return item === 'fase' ? (dados.fases || []) : ((dados.referencias || {})[MAPA_ITENS[item].chave] || []); }
function mapaGuardarItens(dados, item, lista) {
  if (item === 'fase') dados.fases = lista; else { dados.referencias = dados.referencias || {}; dados.referencias[MAPA_ITENS[item].chave] = lista; }
}
// Janela pequena: pede o nome (e, para fase, o grupo) e cria o item. Depois devolve o id para a lista já escolher o novo item.
function mapaJanelaNovoItem(dados, item, aoCriar) {
  const cfg = MAPA_ITENS[item], erro = h('div');
  const nome = h('input', { type: 'text', id: 'ni-nome', maxlength: '120', autocomplete: 'off', placeholder: cfg.exemplo });
  const grupo = item === 'fase' ? h('select', { id: 'ni-grupo' }, [['EM_CURSO', 'Em curso: o prazo gera alerta'], ['SUSPENSO', 'Suspenso: parado, sem alerta'], ['ENCERRADO', 'Encerrado: terminou (concluído, arquivado)']].map(([v, t]) => h('option', { value: v, texto: t }))) : null;
  const salvar = h('button', { type: 'submit', class: 'botao', texto: 'Criar' });
  let janela;
  const form = h('form', { novalidate: true, onsubmit: ev => {
    ev.preventDefault(); erro.replaceChildren();
    if (!nome.value.trim()) { erro.append(caixaAviso('Escreva o nome.')); nome.focus(); return; }
    enviar(salvar, erro, 'Criando…', async () => {
      const r = await chamar('mapa.criar_item', { item, NOME: nome.value.trim(), GRUPO: grupo ? grupo.value : '' });
      mapaGuardarItens(dados, item, r.lista);
      janela.close();
      toque(r.criado ? 'Criado: ' + r.item.rotulo + '.' : 'Já existia "' + r.item.rotulo + '". Ele foi escolhido para você.');
      aoCriar(r.item.id);
    });
  } },
    h('div', { class: 'jan-corpo' }, h('h2', { texto: cfg.titulo }), erro,
      h('div', { class: 'campo' }, h('label', { for: 'ni-nome', texto: cfg.rotulo }), nome),
      grupo ? h('div', { class: 'campo' }, h('label', { for: 'ni-grupo', texto: 'Grupo da fase' }), grupo,
        h('p', { class: 'ajuda', texto: 'O grupo define se o prazo gera alerta. Dá para mudar depois em Manutenção > Fases do Mapa.' })) : null),
    h('div', { class: 'jan-pe' }, h('button', { type: 'button', class: 'botao claro', texto: 'Cancelar', onclick: () => janela.close() }), salvar));
  janela = abrirJanela(form);
  nome.focus();
}

/* ---------- Formulário do processo (novo e editar) ---------- */
function mapaFormulario(dados, r, depois) {
  const novo = !r;
  const erro = h('div');
  const refs = dados.referencias || {};
  const campoDe = (id, rotulo, entrada, extra, ajuda) => h('div', { class: 'campo' + (extra ? ' ' + extra : '') },
    h('label', { for: id, texto: rotulo }), entrada, ajuda ? h('p', { class: 'ajuda', texto: ajuda }) : null);
  // Lista suspensa de um cadastro com o botão "Novo": quem cadastra o processo cria o item na hora.
  // Mostra só os ativos (e o item já escolhido, mesmo inativo).
  const seletorNovo = (id, item, atualId, vazio) => {
    const sel = h('select', { id });
    const preencher = escolhido => {
      const itens = mapaItensDe(dados, item).filter(x => x.ativo || x.id === atualId);
      sel.replaceChildren(...(vazio ? [h('option', { value: '', texto: vazio })] : []),
        ...itens.map(x => h('option', { value: x.id, selected: x.id === escolhido, texto: x.rotulo + (x.ativo ? '' : (item === 'fase' ? ' (inativa)' : ' (inativo)')) })));
      if (escolhido) sel.value = escolhido;
    };
    preencher(atualId);
    const botao = h('button', { type: 'button', class: 'botao claro pequeno', texto: 'Novo', 'aria-label': 'Criar ' + MAPA_ITENS[item].um + ' ' + MAPA_ITENS[item].nome,
      onclick: () => mapaJanelaNovoItem(dados, item, id => preencher(id)) });
    return { sel, caixa: h('div', { class: 'campo-com-novo' }, sel, botao) };
  };
  const sei = h('input', { type: 'text', id: 'mp-sei', inputmode: 'numeric', maxlength: '22', autocomplete: 'off', placeholder: '04016-00130700/2026-57', value: novo ? '' : r.NUMERO_SEI });
  sei.addEventListener('input', () => { const p = mascaraSei(sei.value); if (p !== sei.value) sei.value = p; });
  const assunto = h('input', { type: 'text', id: 'mp-assunto', maxlength: '300', autocomplete: 'off', value: novo ? '' : r.ASSUNTO });
  const cEtiqueta = seletorNovo('mp-etiqueta', 'etiqueta', novo ? '' : r.ETIQUETA_ID, '— sem etiqueta —'), etiqueta = cEtiqueta.sel;
  const cTipo = seletorNovo('mp-tipo', 'tipo', novo ? '' : r.TIPO_ID, '— sem tipo —'), tipo = cTipo.sel;
  const cUnidade = seletorNovo('mp-unidade', 'unidade', novo ? '' : r.UNIDADE_ID, '— sem unidade —'), unidade = cUnidade.sel;
  const abertura = h('input', { type: 'date', id: 'mp-receb', value: novo ? '' : r.DATA_RECEBIMENTO });
  const faseInicial = novo ? ((mapaItensDe(dados, 'fase').find(f => f.ativo && f.grupo === 'EM_CURSO') || mapaItensDe(dados, 'fase').find(f => f.ativo) || {}).id || '') : r.FASE_ID;
  const cFase = seletorNovo('mp-fase', 'fase', faseInicial, ''), fase = cFase.sel;
  const prioridade = h('select', { id: 'mp-prior' }, h('option', { value: '', texto: '— sem prioridade —' }),
    MAPA_PRIORIDADES.map(([v, t]) => h('option', { value: v, selected: !novo && r.PRIORIDADE === v, texto: t })));
  const temPrazo = h('select', { id: 'mp-tem-prazo' },
    [['SIM', 'Tem prazo'], ['NAO', 'Sem prazo']].map(([v, t]) => h('option', { value: v, selected: v === (!novo && r.SEM_PRAZO === 'SIM' ? 'NAO' : 'SIM'), texto: t })));
  const prazo = h('input', { type: 'date', id: 'mp-prazo', value: novo ? '' : r.PRAZO, 'aria-label': 'Data do prazo' });
  const caixaPrazo = h('div', { class: 'linha-prazo' }, temPrazo, prazo);
  const ajustarPrazo = () => { prazo.hidden = temPrazo.value !== 'SIM'; };
  temPrazo.addEventListener('change', () => { ajustarPrazo(); if (!prazo.hidden) prazo.focus(); });
  ajustarPrazo();
  const usuarios = (refs.USUARIOS || []);
  const responsavel = h('select', { id: 'mp-resp' }, h('option', { value: '', texto: '— sem responsável —' }),
    usuarios.filter(x => x.ativo || (r && x.id === r.RESPONSAVEL_ID)).map(x => h('option', { value: x.id, selected: !novo && x.id === r.RESPONSAVEL_ID, texto: nomeSemEmail(x.rotulo) + (x.ativo ? '' : ' (inativo)') })));
  const acompanhantes = campoVarios({ id: 'mp-acomp', placeholder: 'Digite o nome de quem acompanha…', nomeLista: 'Acompanhantes',
    opcoes: usuarios.filter(x => x.ativo || (r && (r.ACOMPANHANTES || []).includes(x.id))).map(x => ({ id: x.id, ativo: x.ativo, rotulo: nomeSemEmail(x.rotulo) })),
    valores: novo ? [] : (r.ACOMPANHANTES || []) });
  const palavra = h('input', { type: 'text', id: 'mp-palavra', maxlength: '200', autocomplete: 'off', value: novo ? '' : r.PALAVRA_CHAVE });
  const obs = h('textarea', { id: 'mp-obs', rows: '3', maxlength: '2000' }, novo ? '' : r.OBSERVACAO);
  const salvar = h('button', { type: 'submit', class: 'botao', texto: novo ? 'Incluir no Mapa' : 'Salvar alterações' });
  let janela;
  const form = h('form', { novalidate: true, onsubmit: ev => {
    ev.preventDefault(); erro.replaceChildren();
    const faltam = [];
    if (!sei.value.trim()) faltam.push('Nº do processo SEI');
    if (!assunto.value.trim()) faltam.push('Assunto');
    if (!fase.value) faltam.push('Fase');
    if (faltam.length) { erro.append(caixaAviso('Preencha: ' + faltam.join(', ') + '.')); (!sei.value.trim() ? sei : (!assunto.value.trim() ? assunto : fase)).focus(); return; }
    if (soDigitos(sei.value).length !== 19) { erro.append(caixaAviso('O Nº do SEI está incompleto. Use o formato 00000-00000000/0000-00.')); sei.focus(); return; }
    const emCurso = (mapaItensDe(dados, 'fase').find(x => x.id === fase.value) || {}).grupo === 'EM_CURSO';
    if (temPrazo.value === 'SIM' && !prazo.value && emCurso) { erro.append(caixaAviso('Informe a data do prazo ou escolha "Sem prazo".')); prazo.focus(); return; }
    const envio = {
      NUMERO_SEI: sei.value.trim(), ASSUNTO: assunto.value.trim(), ETIQUETA_ID: etiqueta.value,
      TIPO_ID: tipo.value, UNIDADE_ID: unidade.value, FASE_ID: fase.value, PRIORIDADE: prioridade.value,
      DATA_RECEBIMENTO: abertura.value, SEM_PRAZO: temPrazo.value === 'SIM' ? 'NAO' : 'SIM', PRAZO: temPrazo.value === 'SIM' ? prazo.value : '',
      RESPONSAVEL_ID: responsavel.value, PALAVRA_CHAVE: palavra.value.trim(),
      OBSERVACAO: obs.value.trim(), ACOMPANHANTES: acompanhantes.valores()
    };
    enviar(salvar, erro, 'Salvando…', async () => {
      if (novo) await chamar('mapa.criar', { dados: envio }); else await chamar('mapa.atualizar', { ID: r.ID, dados: envio });
      janela.close(); toque(novo ? 'Processo incluído no Mapa.' : 'Alterações salvas.');
      if (depois) await depois();
    });
  } },
    h('div', { class: 'jan-corpo' }, h('h2', { texto: novo ? 'Novo processo no Mapa' : 'Editar processo' }), erro,
      h('div', { class: 'grade-campos' },
        campoDe('mp-sei', 'Nº do processo SEI (obrigatório)', sei),
        campoDe('mp-receb', 'Data de abertura', abertura),
        campoDe('mp-assunto', 'Assunto (obrigatório)', assunto, 'inteiro'),
        campoDe('mp-tipo', 'Tipo de processo', cTipo.caixa, '', 'Não achou o tipo? Clique em Novo e crie na hora.'),
        campoDe('mp-unidade', 'Unidade responsável (SEI)', cUnidade.caixa, '', 'Não achou a unidade? Clique em Novo.'),
        campoDe('mp-fase', 'Fase (obrigatório)', cFase.caixa, '', 'Só as fases "em curso" geram alerta de prazo. Clique em Novo para criar outra fase.'),
        campoDe('mp-prior', 'Prioridade', prioridade),
        campoDe('mp-tem-prazo', 'Prazo', caixaPrazo, '', 'O processo em curso precisa de uma data ou da marca "Sem prazo".'),
        campoDe('mp-resp', 'Responsável', responsavel, '', 'Recebe os alertas de prazo.'),
        campoDe('mp-acomp', 'Acompanhantes', acompanhantes, 'inteiro', 'Também recebem os alertas de prazo.'),
        campoDe('mp-etiqueta', 'Etiqueta do SEI', cEtiqueta.caixa, '', 'Como o processo está classificado no SEI. Clique em Novo para criar outra.'),
        campoDe('mp-palavra', 'Palavra-chave', palavra),
        campoDe('mp-obs', 'Observação', obs, 'inteiro'))),
    h('div', { class: 'jan-pe' }, h('button', { type: 'button', class: 'botao claro', texto: 'Cancelar', onclick: () => janela.close() }), salvar));
  janela = abrirJanela(form, 'larga');
  sei.focus();
}

// Carrega o Mapa uma vez para as duas telas.
async function mapaCarregar() { return chamar('mapa.listar', {}, { semCache: true }); }

/* ---------- Relatórios do Mapa (Excel e PDF, feitos na tela com os mesmos filtros) ---------- */
// Texto da situação do prazo (o mesmo do selo colorido da tela).
function mapaTextoSituacao(r) {
  switch (r.SEMAFORO) {
    case 'VERMELHO': case 'AMARELO': case 'VERDE': return mapaTextoPrazo(r);
    case 'SEM_PRAZO': return 'Sem prazo';
    case 'SUSPENSO': return 'Suspenso';
    case 'FECHADO': return r.DATA_CONCLUSAO ? 'Encerrado em ' + dataBr(r.DATA_CONCLUSAO) : 'Encerrado';
    default: return 'Inativo';
  }
}
// Colunas do relatório de processos. "pdf: false" = só entra no Excel (o PDF é uma folha A4 deitada e não comporta tudo).
function mapaColunasLista(dados) {
  const nomes = ids => (ids || []).map(id => mapaNomeUsuario(dados, id)).join(', ');
  return [
    { t: 'Prazo', f: r => r.PRAZO && r.SEM_PRAZO !== 'SIM' ? dataBr(r.PRAZO) : '—' },
    { t: 'Situação do prazo', f: r => mapaTextoSituacao(r) },
    { t: 'Nº do SEI', f: r => r.NUMERO_SEI },
    { t: 'Assunto', f: r => r.ASSUNTO },
    { t: 'Tipo de processo', f: r => mapaNomeRef(dados, 'TIPOS', r.TIPO_ID) },
    { t: 'Unidade', f: r => mapaNomeRef(dados, 'UNIDADES', r.UNIDADE_ID) },
    { t: 'Fase', f: r => mapaNomeFase(dados, r.FASE_ID) },
    { t: 'Prioridade', f: r => mapaNomePrioridade(r.PRIORIDADE) },
    { t: 'Responsável', f: r => r.RESPONSAVEL_ID ? mapaNomeUsuario(dados, r.RESPONSAVEL_ID) : 'Sem responsável' },
    { t: 'Etiqueta do SEI', f: r => mapaNomeEtiqueta(dados, r.ETIQUETA_ID) },
    { t: 'Acompanhantes', f: r => nomes(r.ACOMPANHANTES), pdf: false },
    { t: 'Data de abertura', f: r => r.DATA_RECEBIMENTO ? dataBr(r.DATA_RECEBIMENTO) : '', pdf: false },
    { t: 'Data de conclusão', f: r => r.DATA_CONCLUSAO ? dataBr(r.DATA_CONCLUSAO) : '', pdf: false },
    { t: 'Palavra-chave', f: r => r.PALAVRA_CHAVE || '', pdf: false },
    { t: 'Observação', f: r => r.OBSERVACAO || '', pdf: false },
    { t: 'Cadastro', f: r => r.STATUS === 'ATIVO' ? 'Ativo' : 'Inativo', pdf: false }
  ];
}
// Texto dos filtros usados na tela, para o cabeçalho do relatório.
function mapaDescricaoFiltros(dados, f) {
  const partes = [];
  const fasesTxt = { ABERTAS: 'Em curso', VIVOS: 'Em curso e suspensos', SUSPENSO: 'Suspensos', ENCERRADO: 'Encerrados', TODAS: 'Todas' };
  partes.push('Fase: ' + (fasesTxt[f.fase] || mapaNomeFase(dados, f.fase) || f.fase));
  const prazos = { CRITICOS: 'vencidos e a vencer', VENCIDOS: 'vencidos', BREVE: 'vencem em breve', NO_PRAZO: 'no prazo', SEM_PRAZO: 'sem prazo' };
  if (f.prazo) partes.push('Prazo: ' + prazos[f.prazo]);
  if (f.responsavel) partes.push('Responsável: ' + (f.responsavel === 'NENHUM' ? 'sem responsável' : f.responsavel === 'MEUS' ? 'os meus' : mapaNomeUsuario(dados, f.responsavel)));
  if (f.tipo) partes.push('Tipo: ' + (f.tipo === 'NENHUM' ? 'sem tipo' : mapaNomeRef(dados, 'TIPOS', f.tipo)));
  if (f.unidade) partes.push('Unidade: ' + (f.unidade === 'NENHUM' ? 'sem unidade' : mapaNomeRef(dados, 'UNIDADES', f.unidade)));
  if (f.prioridade) partes.push('Prioridade: ' + mapaNomePrioridade(f.prioridade));
  if (f.etiqueta) partes.push('Etiqueta: ' + (f.etiqueta === 'NENHUM' ? 'sem etiqueta' : mapaNomeEtiqueta(dados, f.etiqueta)));
  if (String(f.texto || '').trim()) partes.push('Busca: ' + String(f.texto).trim());
  if (f.inativos) partes.push('com inativos');
  return partes.join(' • ');
}
// Gera o arquivo da lista que a tela mostra agora (mesmos filtros e mesma ordem).
function mapaBaixarLista(formato, dados, lista, descricao, alertas) {
  const colunas = mapaColunasLista(dados).filter(c => formato === 'xlsx' || c.pdf !== false);
  const n = lista.length;
  return baixarTabela(formato, {
    arquivo: alertas ? 'mapa-alertas' : 'mapa-processos', aba: alertas ? 'Alertas de prazo' : 'Processos',
    titulo: alertas ? 'IGESDF — Mapa de processos: alertas de prazo' : 'IGESDF — Mapa de processos',
    info: ['Filtros: ' + descricao, 'Quantidade: ' + n + (n === 1 ? ' processo' : ' processos')],
    colunas: colunas.map(c => ({ t: c.t })), linhas: lista.map(r => colunas.map(c => c.f(r))),
    total: ['Total: ' + n + (n === 1 ? ' processo' : ' processos')].concat(colunas.slice(1).map(() => null))
  });
}
// Os dois botões de relatório que ficam no alto das telas do Mapa.
function mapaBotoesRelatorio(aoBaixar) {
  const excel = h('button', { type: 'button', class: 'botao claro', texto: 'Baixar Excel', disabled: true, onclick: () => aoBaixar('xlsx') });
  const pdf = h('button', { type: 'button', class: 'botao claro', texto: 'Baixar PDF', disabled: true, onclick: () => aoBaixar('pdf') });
  return { excel, pdf, ligar: sim => { excel.disabled = !sim; pdf.disabled = !sim; } };
}
function mapaTentar(formato, trabalho) {
  try { toque(trabalho(formato)); } catch (e) { toque('Não foi possível gerar o arquivo. ' + e.message, 5000); }
}

/* ---------- Painel ---------- */
function telaMapaPainel() {
  let dados = null, resumo = null;
  const caixa = h('div', {}, h('div', { class: 'painel' }, h('div', { class: 'vazio', texto: 'Carregando…' })));
  const rel = mapaBotoesRelatorio(formato => mapaTentar(formato, f => mapaBaixarResumo(f)));
  const botoes = h('div', { class: 'acoes-cab' },
    h('button', { type: 'button', class: 'botao claro', texto: 'Meus alertas', onclick: () => janelaMeusAlertas(recarregar) }),
    h('a', { class: 'botao claro', href: '#/mapa/alertas', texto: 'Ver alertas de prazo' }),
    h('a', { class: 'botao claro', href: '#/mapa/processos', texto: 'Ver todos os processos' }), rel.pdf, rel.excel);
  if (pode('OPERADOR')) botoes.append(h('button', { type: 'button', class: 'botao', texto: 'Novo processo', onclick: () => mapaFormulario(dados, null, recarregar) }));
  const bloco = h('div', {}, cabecalho('Mapa de processos', 'Veja o que vence, o que já venceu, em que fase está cada processo e quem cuida dele.', botoes), caixa);

  const COLUNAS_QUADRO = ['Total', 'Em curso', 'Suspensos', 'Encerrados', 'Vencidos'];
  function ir_(filtro) { mapaFiltroInicial = filtro; ir('mapa/processos'); }
  // Quadro com uma linha por item e um botão que abre a lista já filtrada.
  function quadro(titulo, colunas, linhas, rotuloCol) {
    if (!linhas.length) return null;
    const tab = h('div', { class: 'tabela-caixa' }, h('table', { class: 'tabela-notas tabela-mapa' },
      h('thead', {}, h('tr', {}, [rotuloCol].concat(colunas).map(t => h('th', { scope: 'col', texto: t })), h('th', { scope: 'col' }, h('span', { class: 'so-leitor', texto: 'Ações' })))),
      h('tbody', {}, linhas.map(l => h('tr', {},
        h('td', { class: 'principal', texto: l.nome }),
        l.valores.map((v, i) => h('td', { 'data-rotulo': colunas[i], texto: String(v) })),
        h('td', { class: 'acoes' }, h('button', { type: 'button', class: 'botao claro pequeno', texto: 'Ver processos', 'aria-label': 'Ver os processos: ' + l.nome, onclick: () => ir_(l.filtro) })))))));
    return h('section', { class: 'painel', 'aria-label': titulo }, h('div', { class: 'painel-corpo' }, h('h2', { texto: titulo }), tab));
  }
  function desenhar() {
    const noMapa = dados.registros.filter(r => r.STATUS === 'ATIVO');
    const emCurso = noMapa.filter(r => r.GRUPO === 'EM_CURSO');
    const suspensos = noMapa.filter(r => r.GRUPO === 'SUSPENSO');
    const encerrados = noMapa.filter(r => r.GRUPO === 'ENCERRADO');
    const vencidos = emCurso.filter(r => r.SEMAFORO === 'VERMELHO');
    const breve = emCurso.filter(r => r.SEMAFORO === 'AMARELO');
    const semPrazo = emCurso.filter(r => r.SEMAFORO === 'SEM_PRAZO');
    const ativos = ((dados.referencias || {}).USUARIOS || []);
    const semResp = emCurso.filter(r => !r.RESPONSAVEL_ID || !ativos.some(u => u.id === r.RESPONSAVEL_ID && u.ativo));
    const alta = noMapa.filter(r => r.GRUPO !== 'ENCERRADO' && r.PRIORIDADE === 'ALTA');
    const plural = (n, um, varios) => n === 1 ? um : varios;
    const cartao = (n, nome, classe, filtro, grupo) => h('button', { type: 'button', class: 'cartao-mapa ' + classe, onclick: () => ir_(filtro), 'aria-label': n + ' ' + nome + (grupo ? ' (' + grupo + ')' : '') + '. Abrir a lista.' },
      h('span', { class: 'valor', texto: String(n) }), h('span', { class: 'nome', texto: nome }), grupo ? h('span', { class: 'grupo', texto: grupo }) : null);
    const efetivos = (dados.alertas && dados.alertas.efetivos) || [];
    const limite = efetivos.length ? efetivos[0] : 3;
    const cartoes = h('div', { class: 'cartoes-mapa' },
      cartao(vencidos.length, plural(vencidos.length, 'processo vencido', 'processos vencidos'), 'vermelho', { prazo: 'VENCIDOS' }),
      cartao(breve.length, 'vencem em até ' + limite + (limite === 1 ? ' dia' : ' dias'), 'amarelo', { prazo: 'BREVE' }),
      cartao(semPrazo.length, 'em curso sem prazo', '', { prazo: 'SEM_PRAZO' }),
      cartao(semResp.length, 'sem responsável', '', { responsavel: 'NENHUM' }),
      cartao(alta.length, 'de prioridade alta', '', { fase: 'VIVOS', prioridade: 'ALTA' }));

    // Os cartões de fase seguem o cadastro: fase nova criada por qualquer usuário aparece aqui sozinha.
    const contagemFase = new Map();
    noMapa.forEach(r => contagemFase.set(r.FASE_ID, (contagemFase.get(r.FASE_ID) || 0) + 1));
    const fasesVisiveis = (dados.fases || []).filter(f => f.ativo || contagemFase.get(f.id));
    const cartoesFase = h('div', { class: 'cartoes-mapa' }, fasesVisiveis.map(f =>
      cartao(contagemFase.get(f.id) || 0, f.rotulo, f.grupo === 'EM_CURSO' ? 'azul' : '', { fase: f.id }, MAPA_GRUPOS[f.grupo])));
    const totais = 'Em curso: ' + emCurso.length + ' • Suspensos: ' + suspensos.length + ' • Encerrados: ' + encerrados.length + ' • Total no Mapa: ' + noMapa.length;

    // Quadros: uma linha para cada tipo, unidade, etiqueta e responsável que existir nos processos.
    const grupos = (lista, chaveDe) => {
      const m = new Map();
      lista.forEach(r => {
        const k = chaveDe(r) || '';
        const x = m.get(k) || { total: 0, emCurso: 0, susp: 0, enc: 0, venc: 0 };
        x.total++; if (r.GRUPO === 'ENCERRADO') x.enc++; else if (r.GRUPO === 'SUSPENSO') x.susp++; else x.emCurso++;
        if (r.SEMAFORO === 'VERMELHO') x.venc++;
        m.set(k, x);
      });
      return m;
    };
    const linhasDe = (chaveDe, nomeDe, semNome, filtroChave) => [...grupos(noMapa, chaveDe).entries()]
      .sort((a, b) => b[1].venc - a[1].venc || b[1].total - a[1].total || String(nomeDe(a[0])).localeCompare(String(nomeDe(b[0])), 'pt-BR'))
      .map(([id, x]) => ({ nome: id ? nomeDe(id) : semNome, valores: [x.total, x.emCurso, x.susp, x.enc, x.venc], filtro: { [filtroChave]: id || 'NENHUM', fase: 'TODAS' } }));
    const linhasResp = linhasDe(r => r.RESPONSAVEL_ID, id => mapaNomeUsuario(dados, id), 'Sem responsável', 'responsavel');
    const linhasTipo = linhasDe(r => r.TIPO_ID, id => mapaNomeRef(dados, 'TIPOS', id), 'Sem tipo', 'tipo');
    const linhasUnidade = linhasDe(r => r.UNIDADE_ID, id => mapaNomeRef(dados, 'UNIDADES', id), 'Sem unidade', 'unidade');
    const linhasEtiqueta = linhasDe(r => r.ETIQUETA_ID, id => mapaNomeEtiqueta(dados, id), 'Sem etiqueta', 'etiqueta');

    // Dados do relatório (Excel e PDF): o mesmo resumo que a tela mostra, em uma tabela só.
    const porFase = grupos(noMapa, r => r.FASE_ID);
    const linhasFaseRel = fasesVisiveis.map(f => { const x = porFase.get(f.id) || { total: 0, emCurso: 0, susp: 0, enc: 0, venc: 0 };
      return { nome: f.rotulo + ' (' + MAPA_GRUPOS[f.grupo].toLowerCase() + ')', valores: [x.total, x.emCurso, x.susp, x.enc, x.venc] }; });
    resumo = {
      info: ['Em curso: ' + emCurso.length + ' • Suspensos: ' + suspensos.length + ' • Encerrados: ' + encerrados.length + ' • Total no Mapa: ' + noMapa.length,
        'Vencidos: ' + vencidos.length + ' • Vencem em até ' + limite + (limite === 1 ? ' dia: ' : ' dias: ') + breve.length + ' • Em curso sem prazo: ' + semPrazo.length + ' • Sem responsável: ' + semResp.length + ' • Prioridade alta: ' + alta.length],
      quadros: [['Por fase', linhasFaseRel], ['Por responsável', linhasResp], ['Por tipo de processo', linhasTipo], ['Por unidade', linhasUnidade], ['Por etiqueta do SEI', linhasEtiqueta]]
    };
    rel.ligar(dados.registros.length > 0);

    // próximos vencimentos
    const proximos = emCurso.filter(r => r.DIAS !== null).sort((a, b) => a.DIAS - b.DIAS).slice(0, 10);
    const tabProx = h('div', { class: 'tabela-caixa' }, h('table', { class: 'tabela-notas tabela-mapa' },
      h('thead', {}, h('tr', {}, ['Prazo', 'Nº do SEI', 'Assunto', 'Responsável'].map(t => h('th', { scope: 'col', texto: t })))),
      h('tbody', {}, proximos.map(r => h('tr', {},
        h('td', { class: 'principal' }, h('div', { texto: dataBr(r.PRAZO) }), mapaSelo(r)),
        h('td', { 'data-rotulo': 'Nº do SEI', class: 'data sei' }, h('span', { class: 'sei-linha' }, h('span', { texto: r.NUMERO_SEI }), botaoCopiarSei(r.NUMERO_SEI))),
        h('td', { 'data-rotulo': 'Assunto', texto: r.ASSUNTO }),
        h('td', { 'data-rotulo': 'Responsável', texto: r.RESPONSAVEL_ID ? mapaNomeUsuario(dados, r.RESPONSAVEL_ID) : 'Sem responsável' }))))));

    caixa.replaceChildren(...[
      dados.registros.length === 0 ? h('div', { class: 'painel' }, h('div', { class: 'painel-corpo' }, h('h2', { texto: 'Nenhum processo no Mapa ainda' }),
        h('p', { texto: pode('OPERADOR') ? 'Use "Novo processo" para incluir o primeiro.' : 'Quando alguém incluir processos, eles aparecem aqui.' }))) : null,
      cartoes,
      h('section', { class: 'painel', 'aria-label': 'Processos por fase' }, h('div', { class: 'painel-corpo' }, h('h2', { texto: 'Processos por fase' }),
        h('p', { class: 'ajuda', style: 'margin:-4px 0 12px', role: 'status', texto: totais }), cartoesFase)),
      proximos.length ? h('section', { class: 'painel', 'aria-label': 'Próximos vencimentos' }, h('div', { class: 'painel-corpo' }, h('h2', { texto: 'Próximos vencimentos' }), tabProx)) : null,
      quadro('Por responsável', COLUNAS_QUADRO, linhasResp, 'Responsável'),
      quadro('Por tipo de processo', COLUNAS_QUADRO, linhasTipo, 'Tipo de processo'),
      quadro('Por unidade', COLUNAS_QUADRO, linhasUnidade, 'Unidade'),
      quadro('Por etiqueta do SEI', COLUNAS_QUADRO, linhasEtiqueta, 'Etiqueta')].filter(Boolean));
  }
  // Relatório do Painel: uma tabela só, com os quadros um depois do outro.
  function mapaBaixarResumo(formato) {
    if (!resumo) throw new Error('O Painel ainda não carregou.');
    const linhas = [];
    resumo.quadros.forEach(([titulo, itens]) => itens.forEach(l => linhas.push([titulo, l.nome].concat(l.valores))));
    return baixarTabela(formato, {
      arquivo: 'mapa-resumo', aba: 'Resumo do Mapa', titulo: 'IGESDF — Mapa de processos: resumo', info: resumo.info,
      colunas: [{ t: 'Quadro' }, { t: 'Item' }].concat(COLUNAS_QUADRO.map(t => ({ t, tipo: 'int' }))), linhas
    });
  }
  async function recarregar() { dados = await mapaCarregar(); desenhar(); }
  (async () => {
    try { dados = await mapaCarregar(); desenhar(); }
    catch (e) { caixa.replaceChildren(h('div', { class: 'painel' }, h('div', { class: 'painel-corpo' }, caixaAviso(e.message), h('button', { type: 'button', class: 'botao claro', texto: 'Tentar de novo', onclick: () => ir('mapa/painel') })))); }
  })();
  return bloco;
}

/* ---------- Processos e Alertas (a mesma lista; "Alertas" já abre filtrada nos prazos críticos) ---------- */
function telaMapaProcessos(modo) {
  const alertas = modo === 'alertas';
  let dados = null;
  const padrao = alertas ? { prazo: 'CRITICOS' } : {};
  const filtro = Object.assign({ texto: '', fase: 'ABERTAS', responsavel: '', etiqueta: '', tipo: '', unidade: '', prioridade: '', prazo: '', inativos: false }, padrao, mapaFiltroInicial || {});
  mapaFiltroInicial = null;
  const pag = paginador(() => desenharLinhas(), 25);
  const caixaLista = h('div', { class: 'painel' }, h('div', { class: 'vazio', texto: 'Carregando…' }));
  let visiveisAtuais = [];
  const rel = mapaBotoesRelatorio(formato => mapaTentar(formato, f => mapaBaixarLista(f, dados, visiveisAtuais, mapaDescricaoFiltros(dados, filtro), alertas)));
  const botoes = h('div', { class: 'acoes-cab' },
    h('button', { type: 'button', class: 'botao claro', texto: 'Meus alertas', onclick: () => janelaMeusAlertas(recarregar) }),
    h('a', { class: 'botao claro', href: '#/mapa/painel', texto: 'Painel' }),
    alertas ? h('a', { class: 'botao claro', href: '#/mapa/processos', texto: 'Todos os processos' }) : h('a', { class: 'botao claro', href: '#/mapa/alertas', texto: 'Alertas de prazo' }), rel.pdf, rel.excel);
  if (pode('OPERADOR')) botoes.append(h('button', { type: 'button', class: 'botao', texto: 'Novo processo', onclick: () => mapaFormulario(dados, null, recarregar) }));
  const bloco = h('div', {}, alertas
    ? cabecalho('Alertas de prazo', 'Processos vencidos ou que vencem em breve, do mais urgente ao menos urgente.', botoes)
    : cabecalho('Processos do Mapa', 'Todos os processos sob a gestão do setor, com fase, prazo e responsável.', botoes), caixaLista);
  const corpo = h('tbody'), vazio = h('div', { class: 'vazio', hidden: true }), contagem = h('span', { class: 'contagem', role: 'status' });
  const tabela = h('div', { class: 'tabela-caixa' }, h('table', { class: 'tabela-notas tabela-mapa' },
    h('thead', {}, h('tr', {}, ['Prazo', 'Nº do SEI', 'Assunto', 'Responsável', 'Fase'].map(t => h('th', { scope: 'col', texto: t })), h('th', { scope: 'col' }, h('span', { class: 'so-leitor', texto: 'Ações' })))), corpo));

  function achar(r) {
    if (!filtro.inativos && r.STATUS !== 'ATIVO') return false;
    switch (filtro.fase) {
      case 'ABERTAS': if (r.GRUPO !== 'EM_CURSO') return false; break;
      case 'VIVOS': if (r.GRUPO === 'ENCERRADO') return false; break;
      case 'SUSPENSO': case 'ENCERRADO': if (r.GRUPO !== filtro.fase) return false; break;
      case 'TODAS': break;
      default: if (r.FASE_ID !== filtro.fase) return false;
    }
    if (filtro.responsavel === 'NENHUM') { if (r.RESPONSAVEL_ID) return false; }
    else if (filtro.responsavel === 'MEUS') { if (r.RESPONSAVEL_ID !== estado.usuario.ID && !(r.ACOMPANHANTES || []).includes(estado.usuario.ID)) return false; }
    else if (filtro.responsavel && r.RESPONSAVEL_ID !== filtro.responsavel) return false;
    if (filtro.etiqueta === 'NENHUM') { if (r.ETIQUETA_ID) return false; } else if (filtro.etiqueta && r.ETIQUETA_ID !== filtro.etiqueta) return false;
    if (filtro.tipo === 'NENHUM') { if (r.TIPO_ID) return false; } else if (filtro.tipo && r.TIPO_ID !== filtro.tipo) return false;
    if (filtro.unidade === 'NENHUM') { if (r.UNIDADE_ID) return false; } else if (filtro.unidade && r.UNIDADE_ID !== filtro.unidade) return false;
    if (filtro.prioridade && r.PRIORIDADE !== filtro.prioridade) return false;
    if (filtro.prazo === 'VENCIDOS' && r.SEMAFORO !== 'VERMELHO') return false;
    if (filtro.prazo === 'BREVE' && r.SEMAFORO !== 'AMARELO') return false;
    if (filtro.prazo === 'CRITICOS' && r.SEMAFORO !== 'VERMELHO' && r.SEMAFORO !== 'AMARELO') return false;
    if (filtro.prazo === 'NO_PRAZO' && r.SEMAFORO !== 'VERDE') return false;
    if (filtro.prazo === 'SEM_PRAZO' && r.SEMAFORO !== 'SEM_PRAZO') return false;
    const q = semAcento(filtro.texto).trim();
    if (!q) return true;
    const qd = soDigitos(q);
    const alvo = [r.NUMERO_SEI, r.ASSUNTO, r.OBSERVACAO, r.PALAVRA_CHAVE, mapaNomeUsuario(dados, r.RESPONSAVEL_ID), mapaNomeFase(dados, r.FASE_ID),
      mapaNomeEtiqueta(dados, r.ETIQUETA_ID), mapaNomeRef(dados, 'TIPOS', r.TIPO_ID), mapaNomeRef(dados, 'UNIDADES', r.UNIDADE_ID)].join(' ');
    return semAcento(alvo).includes(q) || (qd.length >= 3 && soDigitos(r.NUMERO_SEI).includes(qd));
  }
  // Em curso com prazo (o mais urgente primeiro), em curso sem prazo, suspensos, encerrados (mais recentes primeiro), inativos.
  function ordem(a, b) {
    const grupo = r => r.STATUS !== 'ATIVO' ? 4 : r.GRUPO === 'ENCERRADO' ? 3 : r.GRUPO === 'SUSPENSO' ? 2 : r.DIAS === null ? 1 : 0;
    const ga = grupo(a), gb = grupo(b);
    if (ga !== gb) return ga - gb;
    if (ga === 0) return a.DIAS - b.DIAS || a.NUMERO_SEI.localeCompare(b.NUMERO_SEI);
    if (ga === 3) return String(b.DATA_CONCLUSAO).localeCompare(String(a.DATA_CONCLUSAO));
    return a.NUMERO_SEI.localeCompare(b.NUMERO_SEI);
  }
  function mudarFase(r, nova, seletor) {
    if (nova === r.FASE_ID) return;
    seletor.disabled = true;
    chamar('mapa.situacao', { ID: r.ID, FASE_ID: nova })
      .then(() => { toque('Fase alterada.'); return recarregar(); })
      .catch(e => { toque(e.message, 6000); seletor.value = r.FASE_ID; seletor.disabled = false; });
  }
  function inativar(r) {
    janelaConfirmar('Inativar o processo ' + r.NUMERO_SEI + '?', 'O processo sai da lista e deixa de gerar alertas, mas continua guardado. Para vê-lo ou reativá-lo, marque "Mostrar inativos".', 'Inativar', true,
      async () => { await chamar('mapa.inativar', { ID: r.ID }); toque('Processo inativado.'); await recarregar(); });
  }
  function excluir(r) {
    janelaConfirmar('Excluir o processo ' + r.NUMERO_SEI + ' de vez?', 'O processo e os vínculos de responsável e acompanhantes serão apagados. Não dá para desfazer. O sistema guarda só o registro de quem excluiu. Se você quer apenas tirar o processo da lista, use "Inativar".', 'Excluir de vez', true,
      async () => { await chamar('mapa.excluir', { ID: r.ID }); toque('Processo excluído.'); await recarregar(); });
  }
  function reativar(r) {
    chamar('mapa.reativar', { ID: r.ID }).then(() => { toque('Processo reativado.'); return recarregar(); }).catch(e => toque(e.message, 6000));
  }
  // Linhas de detalhe sob o assunto: só aparecem as que têm conteúdo.
  function detalhes(r) {
    const tipo = mapaNomeRef(dados, 'TIPOS', r.TIPO_ID), unidade = mapaNomeRef(dados, 'UNIDADES', r.UNIDADE_ID), etq = mapaNomeEtiqueta(dados, r.ETIQUETA_ID);
    const linhas = [
      [tipo && 'Tipo: ' + tipo, unidade && 'Unidade: ' + unidade, etq && 'Etiqueta: ' + etq].filter(Boolean).join(' • '),
      r.PRIORIDADE && r.PRIORIDADE !== 'ALTA' && 'Prioridade: ' + mapaNomePrioridade(r.PRIORIDADE),
      r.PALAVRA_CHAVE && 'Palavra-chave: ' + r.PALAVRA_CHAVE,
      r.OBSERVACAO
    ];
    return linhas.filter(Boolean).map(t => h('div', { class: 'ajuda', texto: t }));
  }
  function desenharLinhas() {
    const visiveis = dados.registros.filter(achar).sort(ordem);
    visiveisAtuais = visiveis; rel.ligar(visiveis.length > 0);
    const pagina = pag.fatiar(visiveis);
    corpo.replaceChildren(...pagina.map(r => {
      const resp = r.RESPONSAVEL_ID ? mapaNomeUsuario(dados, r.RESPONSAVEL_ID) : '';
      const acomp = (r.ACOMPANHANTES || []).map(id => mapaNomeUsuario(dados, id));
      const fasesDoSelect = (dados.fases || []).filter(f => f.ativo || f.id === r.FASE_ID);
      const seletor = pode('OPERADOR') && r.STATUS === 'ATIVO'
        ? h('select', { class: 'sit-rapida', 'aria-label': 'Fase do processo ' + r.NUMERO_SEI, onchange: ev => mudarFase(r, ev.target.value, ev.target) },
          fasesDoSelect.map(f => h('option', { value: f.id, selected: f.id === r.FASE_ID, texto: f.rotulo })))
        : h('span', { texto: mapaNomeFase(dados, r.FASE_ID) });
      return h('tr', { class: r.STATUS === 'ATIVO' ? '' : 'linha-inativa' },
        h('td', { class: 'principal data' }, h('div', { texto: r.PRAZO && r.SEM_PRAZO !== 'SIM' ? dataBr(r.PRAZO) : '—' }), mapaSelo(r),
          r.PRIORIDADE === 'ALTA' ? h('div', {}, h('span', { class: 'selo vermelho', texto: 'Prioridade alta' })) : null),
        h('td', { 'data-rotulo': 'Nº do SEI', class: 'data sei' }, h('span', { class: 'sei-linha' }, h('span', { texto: r.NUMERO_SEI }), botaoCopiarSei(r.NUMERO_SEI))),
        h('td', { 'data-rotulo': 'Assunto' }, h('div', { texto: r.ASSUNTO }), detalhes(r)),
        h('td', { 'data-rotulo': 'Responsável' }, h('div', { texto: resp || 'Sem responsável' }), acomp.length ? h('div', { class: 'ajuda', texto: 'Acompanham: ' + acomp.join(', ') }) : null),
        h('td', { 'data-rotulo': 'Fase' }, seletor),
        h('td', { class: 'acoes' }, h('div', { class: 'acoes-col' },
          pode('OPERADOR') && r.STATUS === 'ATIVO' ? h('button', { type: 'button', class: 'botao claro pequeno', texto: 'Editar', 'aria-label': 'Editar o processo ' + r.NUMERO_SEI, onclick: () => mapaFormulario(dados, r, recarregar) }) : null,
          pode('GESTOR') && r.STATUS === 'ATIVO' ? h('button', { type: 'button', class: 'botao perigo pequeno', texto: 'Inativar', 'aria-label': 'Inativar o processo ' + r.NUMERO_SEI, onclick: () => inativar(r) }) : null,
          pode('GESTOR') && r.STATUS !== 'ATIVO' ? h('button', { type: 'button', class: 'botao claro pequeno', texto: 'Reativar', 'aria-label': 'Reativar o processo ' + r.NUMERO_SEI, onclick: () => reativar(r) }) : null,
          pode('GESTOR') ? h('button', { type: 'button', class: 'botao perigo pequeno', texto: 'Excluir', 'aria-label': 'Excluir o processo ' + r.NUMERO_SEI, onclick: () => excluir(r) }) : null)));
    }));
    tabela.hidden = visiveis.length === 0; vazio.hidden = visiveis.length !== 0;
    vazio.textContent = dados.registros.length === 0 ? 'Nenhum processo no Mapa ainda.' + (pode('OPERADOR') ? ' Use "Novo processo".' : '')
      : (alertas && filtro.prazo === 'CRITICOS' && !filtro.texto ? 'Nenhum processo vencido ou perto de vencer. Tudo em dia.' : 'Nenhum processo com este filtro.');
    contagem.textContent = visiveis.length + (visiveis.length === 1 ? ' processo' : ' processos');
  }
  function montarFiltros() {
    const aoMudar = () => { pag.inicio(); desenharLinhas(); };
    const campoDe = (id, rotulo, entrada, classe) => h('div', { class: 'campo ' + (classe || '') }, h('label', { for: id, texto: rotulo }), entrada);
    const sel = (id, chave, opcoes) => h('select', { id, onchange: ev => { filtro[chave] = ev.target.value; aoMudar(); } }, opcoes.map(([v, t]) => h('option', { value: v, selected: v === filtro[chave], texto: t })));
    const refs = dados.referencias || {};
    const usuarios = refs.USUARIOS || [];
    const fases = [['ABERTAS', 'Em curso'], ['VIVOS', 'Em curso e suspensos'], ['SUSPENSO', 'Suspensos'], ['ENCERRADO', 'Encerrados'], ['TODAS', 'Todas']]
      .concat((dados.fases || []).map(x => [x.id, 'Fase: ' + x.rotulo]));
    const responsaveis = [['', 'Todos'], ['MEUS', 'Os meus (responsável ou acompanhante)'], ['NENHUM', 'Sem responsável']].concat(usuarios.map(u => [u.id, nomeSemEmail(u.rotulo) + (u.ativo ? '' : ' (inativo)')]));
    const lista = (chave, extra) => [['', 'Todos']].concat(extra || []).concat((refs[chave] || []).map(e => [e.id, e.rotulo + (e.ativo ? '' : ' (inativo)')]));
    const prazos = [['', 'Todos'], ['CRITICOS', 'Vencidos e a vencer'], ['VENCIDOS', 'Vencidos'], ['BREVE', 'Vencem em breve'], ['NO_PRAZO', 'No prazo'], ['SEM_PRAZO', 'Sem prazo']];
    const busca = h('input', { type: 'search', id: 'mf-busca', autocomplete: 'off', placeholder: 'SEI, assunto, responsável, tipo, palavra-chave…', value: filtro.texto });
    busca.addEventListener('input', () => { filtro.texto = busca.value; aoMudar(); });
    const inativos = h('input', { type: 'checkbox', id: 'mf-inativos', checked: filtro.inativos ? true : null });
    inativos.addEventListener('change', () => { filtro.inativos = inativos.checked; aoMudar(); });
    return h('div', { class: 'filtros-rel' },
      campoDe('mf-busca', 'Pesquisar', busca, 'largo'),
      campoDe('mf-sit', 'Fase', sel('mf-sit', 'fase', fases)),
      campoDe('mf-prazo', 'Prazo', sel('mf-prazo', 'prazo', prazos)),
      campoDe('mf-resp', 'Responsável', sel('mf-resp', 'responsavel', responsaveis)),
      campoDe('mf-tipo', 'Tipo de processo', sel('mf-tipo', 'tipo', lista('TIPOS', [['NENHUM', 'Sem tipo']]))),
      campoDe('mf-unidade', 'Unidade', sel('mf-unidade', 'unidade', lista('UNIDADES', [['NENHUM', 'Sem unidade']]))),
      campoDe('mf-prior', 'Prioridade', sel('mf-prior', 'prioridade', [['', 'Todas']].concat(MAPA_PRIORIDADES))),
      campoDe('mf-etq', 'Etiqueta', sel('mf-etq', 'etiqueta', lista('ETIQUETAS', [['NENHUM', 'Sem etiqueta']]))),
      pode('GESTOR') ? h('label', { class: 'marcar', for: 'mf-inativos', style: 'margin-bottom:16px' }, inativos, 'Mostrar inativos') : null);
  }
  async function recarregar() { dados = await mapaCarregar(); desenharLinhas(); }
  (async () => {
    try {
      dados = await mapaCarregar();
      caixaLista.replaceChildren(montarFiltros(), h('div', { class: 'filtros', style: 'border-top:1px solid var(--linha)' }, contagem), tabela, vazio, pag.el);
      desenharLinhas();
    } catch (e) {
      caixaLista.replaceChildren(h('div', { class: 'painel-corpo' }, caixaAviso(e.message), h('button', { type: 'button', class: 'botao claro', texto: 'Tentar de novo', onclick: () => ir(alertas ? 'mapa/alertas' : 'mapa/processos') })));
    }
  })();
  return bloco;
}

/* ---------- Alertas: popup ao entrar, ao voltar para a aba e quando chega o aviso do computador ---------- */
const MAPAAL = { ativo: false, relogio: null, consultando: false, ultima: 0, atraso: null };
const INTERVALO_MAPA_MS = 30 * 60 * 1000;     // confere de 30 em 30 minutos com o sistema aberto
const MINIMO_VOLTA_MAPA_MS = 10 * 60 * 1000;  // ao voltar para a aba, só confere se faz mais de 10 minutos
const chaveSemResp = () => 'igesdf.mapa-sem-resp.' + ((estado.usuario && estado.usuario.ID) || '');

function iniciarAlertasMapa() {
  if (MAPAAL.ativo) return;
  MAPAAL.ativo = true; MAPAAL.ultima = 0;
  pushOuvirRecados();
  atualizarBotaoPush(); pushSincronizarEmSilencio();
  MAPAAL.atraso = setTimeout(() => consultarAlertasMapa(true).then(convidarParaAvisoDoNavegador), 1500);
  MAPAAL.relogio = setInterval(() => consultarAlertasMapa(false), INTERVALO_MAPA_MS);
  document.addEventListener('visibilitychange', aoVoltarMapa);
}
function pararAlertasMapa() {
  MAPAAL.ativo = false; clearInterval(MAPAAL.relogio); clearTimeout(MAPAAL.atraso); MAPAAL.relogio = null;
  document.removeEventListener('visibilitychange', aoVoltarMapa);
  fecharAvisoMapa();
}
function aoVoltarMapa() { if (!document.hidden && Date.now() - MAPAAL.ultima > MINIMO_VOLTA_MAPA_MS) consultarAlertasMapa(false); }
function fecharAvisoMapa() { const a = document.getElementById('aviso-mapa'); if (a) a.remove(); }

async function consultarAlertasMapa(naEntrada) {
  if (!MAPAAL.ativo || !estado.sessao || MAPAAL.consultando) return;
  MAPAAL.consultando = true;
  try {
    const r = await chamarDireto('mapa.meus', {}, { discreto: true });
    if (!MAPAAL.ativo) return;
    MAPAAL.ultima = Date.now();
    let semResp = 0;
    try {
      if (r.semResponsavel > 0 && localStorage.getItem(chaveSemResp()) !== r.hoje) semResp = r.semResponsavel;
    } catch (e) { semResp = r.semResponsavel > 0 && naEntrada ? r.semResponsavel : 0; }
    if (!r.itens.length && !semResp) return;
    mostrarAvisoMapa(r, semResp);
    avisoDoNavegadorMapa(r);
    if (semResp) { try { localStorage.setItem(chaveSemResp(), r.hoje); } catch (e) { /* segue */ } }
    if (r.itens.length) { try { await chamarDireto('mapa.visto', { ids: r.itens.map(x => x.ID) }, { discreto: true }); } catch (e) { /* já foi mostrado; na próxima volta o sistema tenta de novo */ } }
  } catch (e) {
    /* sem internet ou servidor ocupado: fica quieto e tenta na próxima vez */
  } finally { MAPAAL.consultando = false; }
}

function mapaTextoItem(x) {
  if (x.NOVO && x.DIAS === null) return 'Novo para você' + (x.PAPEL === 'RESPONSAVEL' ? ' (você é o responsável).' : ' (você acompanha).');
  const base = mapaTextoPrazo({ DIAS: x.DIAS });
  return (x.NOVO ? 'Novo para você • ' : '') + base + (x.PRAZO ? ' (' + dataBr(x.PRAZO) + ')' : '');
}

function mostrarAvisoMapa(r, semResp) {
  fecharAvisoMapa();
  const n = r.total;
  const titulo = n ? (n === 1 ? '1 processo pede a sua atenção' : n + ' processos pedem a sua atenção') : 'Processos sem responsável';
  const outro = document.getElementById('aviso-processos');
  const fechar = () => fecharAvisoMapa();
  const caixa = h('section', { id: 'aviso-mapa', role: 'alert', 'aria-live': 'assertive', 'aria-labelledby': 'aviso-mapa-titulo', style: 'top:' + (outro ? outro.offsetHeight + 32 : 16) + 'px' },
    h('h2', { id: 'aviso-mapa-titulo', texto: titulo }),
    n ? h('p', { class: 'ajuda', texto: 'Mapa de processos. Prazos dos processos em que você é responsável ou acompanhante.' }) : null,
    n ? h('ul', { 'aria-label': 'Processos com prazo' }, r.itens.map(x => h('li', { class: x.DIAS !== null && x.DIAS < 0 ? 'vencido' : '' },
      h('strong', { texto: x.NUMERO_SEI }), h('span', { texto: x.ASSUNTO }), h('em', { texto: mapaTextoItem(x) })))) : null,
    r.total > r.itens.length ? h('p', { class: 'ajuda', texto: 'Mostrando os ' + r.itens.length + ' mais urgentes. Veja todos no Mapa.' }) : null,
    semResp ? h('p', { texto: (semResp === 1 ? '1 processo aberto está sem responsável.' : semResp + ' processos abertos estão sem responsável.') }) : null,
    h('div', { class: 'acoes' },
      h('button', { type: 'button', class: 'botao', texto: semResp && !n ? 'Ver processos sem responsável' : 'Abrir o Mapa', onclick: () => {
        fechar(); mapaFiltroInicial = semResp && !n ? { responsavel: 'NENHUM' } : { responsavel: 'MEUS' };
        if (rotaAtual() === 'mapa/processos') desenharRota(); else ir('mapa/processos');
      } }),
      h('button', { type: 'button', class: 'botao claro', texto: 'Fechar', onclick: fechar })));
  document.body.append(caixa);
}

// Aviso do sistema (fora da página): só aparece se a pessoa permitiu e a aba não está à vista.
function avisoDoNavegadorMapa(r) {
  try {
    if (!r.itens.length || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
    const aviso = new Notification('IGESDF • Mapa de processos', { body: r.total === 1 ? '1 processo pede a sua atenção.' : r.total + ' processos pedem a sua atenção.', tag: 'aviso-igesdf' });
    aviso.onclick = () => { window.focus(); ir('mapa/processos'); aviso.close(); };
  } catch (e) { /* o navegador não deixou: a tela já avisou */ }
}
