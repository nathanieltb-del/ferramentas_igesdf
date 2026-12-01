// Teste da migração: arquivo exportado do sistema antigo -> página migrar.html -> sistema novo (Deno + PostgreSQL).
import { subirServidor } from './servidor_deno.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = new URL('../build/', import.meta.url).pathname;
const ARQ = process.env.EXPORTACAO;
const exportacao = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);

const S = await subirServidor('nf_mig');
const { chamar, sql } = S;
// administrador "de instalação" (a conta que será substituída pela da planilha)
let r = await chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
r = await chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Instala2026Forte' }, token: r.dados.token });
assert.ok(r.ok, JSON.stringify(r));
// dados "sujos" que a migração precisa substituir
const tk = r.dados.token;
await chamar({ acao: 'cadastros.criar', dados: { cadastro: 'colaboradores', dados: { NOME: 'Lixo Que Deve Sumir' } }, token: tk });
ok('sistema novo instalado, com um registro de lixo para ser substituído');

async function comparar(rotulo) {
  const cols = await sql`select table_name, column_name, data_type from information_schema.columns where table_schema = 'public'`;
  let dif = 0;
  for (const [tab, linhas] of Object.entries(exportacao.tabelas)) {
    const meus = cols.filter(c => c.table_name === tab.toLowerCase());
    const lista = meus.map(c => c.data_type === 'date' ? `to_char("${c.column_name}",'YYYY-MM-DD') as "${c.column_name}"` : c.data_type === 'numeric' ? `"${c.column_name}"::float8 as "${c.column_name}"` : `"${c.column_name}"`).join(', ');
    const banco = await sql.unsafe(`select ${lista} from ${tab.toLowerCase()}`);
    const porId = new Map(banco.map(b => [b.id, b]));
    if (tab !== 'LOGS') assert.strictEqual(banco.length, linhas.length, `${rotulo}: ${tab} tem ${banco.length}, esperado ${linhas.length}`);
    else assert.ok(banco.length >= linhas.length, 'LOGS menor que o esperado');
    for (const l of linhas) {
      const b = porId.get(l.ID); assert.ok(b, `${rotulo}: ${tab} ${l.ID} não existe`);
      for (const [k, v] of Object.entries(l)) {
        if (k === '_linha') continue;
        if (tab === 'USUARIOS' && l.EMAIL === 'mig@x.com' && ['SENHA_HASH', 'SAL', 'ULTIMO_ACESSO'].includes(k)) continue;   // quem entrou para conferir teve a senha modernizada
        let x = b[k.toLowerCase()]; if (x === null || x === undefined) x = '';
        if (String(x) !== String(v)) { dif++; if (dif < 10) console.log('   DIF', tab, l.ID, k, JSON.stringify(v), '!=', JSON.stringify(x)); }
      }
    }
  }
  assert.strictEqual(dif, 0, `${rotulo}: ${dif} campos diferentes`);
}

const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1000, height: 900 } })).newPage();
const erros = []; p.on('pageerror', e => erros.push(String(e))); p.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
try {
  await p.goto('file://' + D + 'migrar_teste.html');
  await p.fill('#email', S.email); await p.fill('#senha', 'errada'); await p.click('#entrar');
  await p.locator('#msg1 .erro').waitFor(); ok('senha errada na página de migração: mensagem clara');
  await p.fill('#senha', 'Instala2026Forte'); await p.click('#entrar');
  await p.locator('#msg1 .ok').waitFor(); ok('entrou como administrador');
  await p.setInputFiles('#arquivo', ARQ);
  await p.locator('#msg2 .ok').waitFor(); await p.locator('#passo3:not(.oculto)').waitFor(); ok('arquivo lido, tabela de contagens exibida');
  assert.ok(await p.locator('#importar').isDisabled()); ok('botão Importar começa desligado');
  await p.check('#entendi'); await p.click('#importar');
  await p.locator('#passo4:not(.oculto)').waitFor({ timeout: 60000 }); ok('importação terminou');
  await p.fill('#email2', 'mig@x.com'); await p.fill('#senha2', 'Migrada2026Ok'); await p.click('#conferir');
  await p.locator('#msg4 .ok').waitFor({ timeout: 15000 });
  const tabela = await p.locator('#msg4 table').innerText();
  assert.ok(!tabela.includes('DIFERENTE')); ok('conferência da página: tudo confere (login com a senha antiga da planilha)');
  assert.deepStrictEqual(erros, []); ok('sem erros no console da página');

  await comparar('1ª importação'); ok('todas as tabelas iguais ao arquivo, campo a campo');
  const lixo = await sql`select count(*)::int n from colaboradores where nome = 'Lixo Que Deve Sumir'`; assert.strictEqual(lixo[0].n, 0); ok('o registro de lixo foi substituído');

  // segunda rodada (repetir não pode duplicar nem quebrar)
  await p.reload();
  await p.fill('#email', 'mig@x.com'); await p.fill('#senha', 'Migrada2026Ok'); await p.click('#entrar'); await p.locator('#msg1 .ok').waitFor();
  await p.setInputFiles('#arquivo', ARQ); await p.locator('#passo3:not(.oculto)').waitFor();
  await p.check('#entendi'); await p.click('#importar'); await p.locator('#passo4:not(.oculto)').waitFor({ timeout: 60000 });
  await comparar('2ª importação'); ok('importar de novo dá o mesmo resultado (sem duplicar)');
} finally { await b.close(); }

// O sistema funciona com os dados migrados?
const logar = async (email, senha) => (await chamar({ acao: 'entrar', dados: { email, senha } }));
let e = await logar('co@x.com', 'Senha2026Boa'); assert.ok(e.ok, JSON.stringify(e)); ok('usuário migrado entra com a senha que já usava');
const [{ senha_hash }] = await sql`select senha_hash from usuarios where lower(email) = 'co@x.com'`;
assert.ok(senha_hash.startsWith('3$'), 'a senha deveria ter sido modernizada: ' + senha_hash.slice(0, 4)); ok('a senha antiga foi trocada para o formato novo no primeiro login');
const tkm = (await logar('mig@x.com', 'Migrada2026Ok')).dados.token;
const lista = await chamar({ acao: 'notas.listar', dados: {}, token: tkm });
assert.ok(lista.ok && lista.dados.registros.length >= 1, JSON.stringify(lista).slice(0, 200)); ok('notas migradas aparecem na lista (' + lista.dados.registros.length + ')');
const maxNF = Math.max(...exportacao.tabelas.NOTAS_FISCAIS.map(x => Number(x.ID.slice(3))));
const nova = await chamar({ acao: 'notas.criar', token: tkm, dados: { dados: { NUMERO_NF: '777', FORNECEDOR_ID: 'FOR-00001', SERVICO_ID: 'SRV-00001', CENTRO_CUSTO_ID: 'CCU-00001', COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-03', VALOR_BRUTO: '1.000,00', PROCESSO_SEI: '04016-10009999/2026-55' } } });
assert.ok(nova.ok, JSON.stringify(nova)); const idNovo = nova.dados.registro.ID;
assert.strictEqual(idNovo, 'NF-' + String(maxNF + 1).padStart(5, '0')); ok('a próxima nota continua a numeração: ' + idNovo);
const h = await sql`select max(id) m from historico where id like 'HIS-%'`; const maxH = Math.max(...exportacao.tabelas.HISTORICO.map(x => Number(x.ID.slice(4))));
assert.ok(Number(h[0].m.slice(4)) > maxH, 'sequência do histórico não avançou: ' + h[0].m); ok('o histórico novo continua depois do importado (' + h[0].m + ')');
const det = await chamar({ acao: 'notas.obter', dados: { ID: 'NF-00001' }, token: tkm });
assert.ok(det.ok && Array.isArray(det.dados.historico) && det.dados.historico.length >= exportacao.tabelas.HISTORICO.filter(x => x.REGISTRO_ID === 'NF-00001').length && det.dados.historico.length > 0, 'histórico da nota 1 não veio: ' + JSON.stringify(det).slice(0, 300)); ok('histórico da nota migrada é exibido');
console.log(`\n${n} verificações ok`);
await S.parar();
