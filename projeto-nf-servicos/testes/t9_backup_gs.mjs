// Testa o Backup.gs com um "Google de mentira": o servidor é o de verdade; Drive, Planilhas e propriedades são simulados.
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';
import { subirServidor } from '/home/claude/supabase/testes/servidor_deno.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_bkp_gs');
const run = p => S.chamar(p);
let r = await run({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await run({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Teste2026Forte' }, token: r.dados.token });
const token = r.dados.token;
const api = (acao, dados) => run({ acao, dados, token });
await api('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: '=HIPERLINK("x")' } });
const chave = (await api('backup.chave', {})).dados.chave;

// ---------- Google de mentira ----------
const props = { CHAVE_BACKUP: chave };
const pastas = [], arquivos = [], planilhas = [], emails = [], gatilhos = [];
let falharXlsx = false, ultimaUrl = null;
class Pasta {
  constructor(nome) { this.nome = nome; this.arqs = []; this.lixo = false; this.id = 'P' + pastas.length; pastas.push(this); }
  getName() { return this.nome; } getId() { return this.id; } getUrl() { return 'https://drive/' + this.id; }
  isTrashed() { return this.lixo; } setTrashed(v) { this.lixo = v; return this; }
  createFolder(nome) { return new Pasta(nome); }
  createFile(a, b, c) { const f = typeof a === 'string' ? { nome: a, conteudo: b, mime: c } : { nome: a.nome, conteudo: a.dados, mime: a.mime }; this.arqs.push(f); return f; }
  getFolders() { const lista = pastas.filter(p => p !== this && !p.lixo && p.id !== 'P0'); let i = 0; return { hasNext: () => i < lista.length, next: () => lista[i++] }; }
}
const raiz = new Pasta('RAIZ');
class Folha {
  constructor(nome) { this.nome = nome; this.matriz = null; this.formato = null; }
  setName(x) { this.nome = x; return this; }
  getRange(l, c, nl, nc) { const f = this; return { setNumberFormat(x) { f.formato = x; return this; }, setValues(m) { f.matriz = m; return this; }, setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; }, setFontSize() { return this; } }; }
  setFrozenRows() {} setColumnWidth() {}
}
const SpreadsheetApp = { create(nome) { const id = 'S' + planilhas.length; const p = { nome, folhas: [new Folha('Plan1')], getSheets() { return this.folhas; }, insertSheet(x) { const f = new Folha(x); this.folhas.push(f); return f; }, getId() { return id; } }; planilhas.push(p); return p; }, flush() {} };
const DriveApp = {
  createFolder(nome) { raiz.nome = nome; return raiz; },
  getFolderById(id) { return raiz; },
  getFileById(id) { return { setTrashed(v) { planilhas.find(p => p.getId() === id).lixo = v; }, moveTo(p) { planilhas.find(x => x.getId() === id).movida = true; } }; }
};
const UrlFetchApp = {
  fetch(url, o) {
    if (url.startsWith('https://gstkfryfsfyglunvamkc.supabase.co/functions/v1/nf')) {
      assert.strictEqual(o.method, 'post'); assert.strictEqual(o.contentType, 'application/json');
      const corpo = JSON.parse(o.payload);
      const resp = vm.runInContext('0', ctx) ?? 0;  // (nada)
      return { getResponseCode: () => 200, getContentText: () => global.__respostaServidor(corpo) };
    }
    if (url.includes('/export?format=xlsx')) {
      assert.ok(o.headers.Authorization.startsWith('Bearer '));
      if (falharXlsx) return { getResponseCode: () => 500, getBlob: () => null };
      return { getResponseCode: () => 200, getBlob: () => ({ nome: 'x', dados: 'XLSX-FALSO', mime: 'xlsx', setName(x) { this.nome = x; return this; } }) };
    }
    throw new Error('url inesperada ' + url);
  }
};
const ctx = vm.createContext({
  console, Date, JSON, Math, String, Number, Object, Array, Error, RegExp,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, setProperties: o => Object.assign(props, o) }) },
  Utilities: { formatDate: (d, tz, f) => { const p = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds() % 60 ? 0 : 0); } },
  DriveApp, SpreadsheetApp, UrlFetchApp,
  ScriptApp: { getOAuthToken: () => 'tok', newTrigger: fn => ({ timeBased: () => ({ everyDays: () => ({ atHour: h => ({ create: () => gatilhos.push({ fn, h }) }) }) }) }), getProjectTriggers: () => gatilhos.map((g, i) => ({ getHandlerFunction: () => g.fn, i })), deleteTrigger: g => { gatilhos.splice(gatilhos.findIndex(x => x.fn === g.getHandlerFunction()), 1); } },
  MailApp: { sendEmail: (para, assunto, corpo) => emails.push({ para, assunto, corpo }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'dono@teste.com' }) },
  Logger: { log: () => {} }
});
// as chamadas ao servidor são assíncronas; o script do Google é síncrono. Para o teste, o servidor é chamado antes e a resposta fica pronta.
let pronta = null;
global.__respostaServidor = () => pronta;
vm.runInContext(fs.readFileSync('/home/claude/supabase/entrega/Backup.gs', 'utf8').replace(/^const BK =/m, 'var BK ='), ctx);
const exec = s => vm.runInContext(s, ctx);
const preparar = async c => { pronta = JSON.stringify(await run({ acao: 'backup.automatico', dados: { chave: c ?? chave } })); };

try {
  // 1) backup completo
  await preparar();
  exec('testarAgora()');
  const pasta = pastas.find(p => p.nome.startsWith('backup-notas-fiscais-'));
  assert.ok(pasta, 'pasta do backup'); const nomes = pasta.arqs.map(a => a.nome);
  assert.ok(nomes.some(x => x.endsWith('.json')) && nomes.some(x => x.endsWith('.xlsx'))); ok('pasta criada com .json e .xlsx: ' + nomes.join(', '));
  const json = JSON.parse(pasta.arqs.find(a => a.nome.endsWith('.json')).conteudo);
  assert.strictEqual(json.tabelas.length, 22); assert.ok(json.tabelas.every(t => t.linhas.every(l => l.length === t.colunas.length))); ok('JSON válido com 22 tabelas');
  assert.ok(!json.tabelas.find(t => t.nome === 'USUARIOS').colunas.includes('SENHA_HASH')); ok('sem senha no JSON');
  const pl = planilhas[0]; assert.strictEqual(pl.folhas.length, 23); assert.strictEqual(pl.folhas[0].nome, 'Resumo'); assert.ok(pl.folhas.every(f => f.nome.length <= 31)); ok('planilha com Resumo + 22 abas');
  const colab = pl.folhas.find(f => f.nome === 'COLABORADORES'); assert.strictEqual(colab.formato, '@'); assert.ok(colab.matriz.flat().includes('=HIPERLINK("x")')); ok('células em formato Texto: "=..." não vira fórmula');
  assert.strictEqual(pl.lixo, true); ok('planilha temporária foi para a lixeira');
  assert.ok(props.ULTIMO_BACKUP && props.ULTIMO_RESULTADO === 'ok'); ok('registrou o último backup');

  // 2) intervalo: logo depois, a rotina não faz nada
  const antes = pastas.length; exec('rodarSeNecessario()'); assert.strictEqual(pastas.length, antes); ok('rotina diária não repete antes de 6,5 dias');
  props.ULTIMO_BACKUP = new Date(Date.now() - 6 * 86400000).toISOString(); exec('rodarSeNecessario()'); assert.strictEqual(pastas.length, antes); ok('com 6 dias ainda espera');
  props.ULTIMO_BACKUP = new Date(Date.now() - 7 * 86400000).toISOString(); await preparar(); exec('rodarSeNecessario()'); assert.strictEqual(pastas.length, antes + 1); ok('com 7 dias faz backup novo');

  // 3) guarda só as 12 últimas
  for (let i = 0; i < 14; i++) { const p = new Pasta('backup-notas-fiscais-2020-01-' + String(i + 1).padStart(2, '0') + '-0000'); }
  await preparar(); exec('manterSoOsUltimos_(DriveApp.createFolder("x"))');
  const vivas = pastas.filter(p => p.nome.startsWith('backup-notas-fiscais-') && !p.lixo);
  assert.strictEqual(vivas.length, 12); assert.ok(vivas.every(p => !p.nome.includes('2020-01-0') || p.nome >= 'backup-notas-fiscais-2020-01-0')); ok('só as 12 pastas mais novas continuam; as antigas vão para a lixeira');
  assert.ok(pastas.filter(p => p.lixo).every(p => p.nome.startsWith('backup-notas-fiscais-2020'))); ok('as mais novas (de hoje) nunca são apagadas');

  // 4) falha do .xlsx: fica a planilha do Google
  falharXlsx = true; await preparar(); exec('testarAgora()');
  assert.ok(planilhas.at(-1).movida); assert.match(props.ULTIMO_RESULTADO, /sem \.xlsx/); falharXlsx = false; ok('se o .xlsx falhar, a planilha do Google fica na pasta e o resultado avisa');

  // 5) chave errada: erro, e-mail para o dono, sem vazar a chave
  props.ULTIMO_BACKUP = new Date(Date.now() - 9 * 86400000).toISOString(); props.CHAVE_BACKUP = 'nfb_errada'; await preparar('nfb_errada');
  let erro = null; try { exec('rodarSeNecessario()'); } catch (e) { erro = e; }
  assert.ok(erro); assert.strictEqual(emails.length, 1); assert.strictEqual(emails[0].para, 'dono@teste.com');
  assert.ok(!emails[0].corpo.includes('nfb_errada') && !emails[0].corpo.includes(chave)); assert.match(props.ULTIMO_RESULTADO, /^ERRO/); ok('chave errada: avisa o dono por e-mail, sem mostrar a chave');
  props.CHAVE_BACKUP = chave;
  delete props.CHAVE_BACKUP; erro = null; try { exec('fazerBackup_()'); } catch (e) { erro = e; } assert.match(erro.message, /CHAVE_BACKUP/); props.CHAVE_BACKUP = chave; ok('sem a propriedade CHAVE_BACKUP, o erro explica o que fazer');

  // 6) instalar rotina sem duplicar
  exec('instalarRotina()'); exec('instalarRotina()'); assert.strictEqual(gatilhos.length, 1); assert.strictEqual(gatilhos[0].fn, 'rodarSeNecessario'); assert.strictEqual(gatilhos[0].h, 3); ok('instalarRotina cria 1 gatilho diário (e não duplica)');
  exec('removerRotina()'); assert.strictEqual(gatilhos.length, 0); ok('removerRotina desliga');

  // 7) o sistema registrou os backups automáticos
  const res = await api('backup.resumo', {}); assert.ok(res.dados.ultimoAutomatico); ok('o sistema mostra a data do último backup automático');
  // nome de aba repetido
  const nomesAba = exec('(function(){var u={resumo:true};return [nomeDeAba_("A:B",u),nomeDeAba_("A:B",u),nomeDeAba_("x".repeat(40),u)];})()'); assert.deepStrictEqual(Array.from(nomesAba).slice(0, 2), ['A B', 'A B_2']); assert.ok(nomesAba[2].length <= 31); ok('nomes de aba: sem caracteres proibidos, até 31 letras, sem repetir');
} catch (e) { console.log('FALHOU: ' + (e.stack || e.message)); process.exitCode = 1; } finally { await S.parar(); }
