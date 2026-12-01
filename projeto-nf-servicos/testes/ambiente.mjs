import './env.mjs';
import postgres from 'postgres';
import { execSync } from 'node:child_process';
import assert from 'node:assert';
import { atender, instalar, limparMemoria } from '../fonte/atender.js';

export { atender, instalar, limparMemoria, assert };
const PSQL = 'psql -h /tmp -p 5544 -U postgres';

export function conectar(banco) {
  return postgres({ host: '/tmp', port: 5544, user: 'postgres', database: banco, prepare: false, max: 8, onnotice: () => {} });
}

export async function novoBanco(banco = 'nf_teste') {
  execSync(`${PSQL} -q -c "drop database if exists ${banco}" -c "create database ${banco}"`, { stdio: 'pipe' });
  execSync(`${PSQL} -d ${banco} -q -v ON_ERROR_STOP=1 -f ${new URL('../01_esquema.sql', import.meta.url).pathname}`, { stdio: 'pipe' });
  limparMemoria();
  return conectar(banco);
}

// Instala o sistema e devolve { sql, email, senha, token } já com a senha trocada.
export async function sistemaInstalado(banco = 'nf_teste', senhaFinal = 'Senha2026Forte') {
  const sql = await novoBanco(banco);
  const [{ valor }] = await sql`select valor from config where chave = 'chave_instalacao'`;
  const inst = await instalar(sql, valor, 'admin@igesdf.org.br');
  assert.ok(inst.ok, JSON.stringify(inst));
  const email = inst.dados.email, temp = inst.dados.senhaTemporaria;
  const e = await atender(sql, { acao: 'entrar', dados: { email, senha: temp } });
  assert.ok(e.ok, JSON.stringify(e));
  const t = await atender(sql, { acao: 'trocarSenha', dados: { senhaAtual: temp, novaSenha: senhaFinal }, token: e.dados.token });
  assert.ok(t.ok, JSON.stringify(t));
  return { sql, email, senha: senhaFinal, token: t.dados.token, temp };
}

let passou = 0, falhou = 0, fila = Promise.resolve();
export function teste(nome, fn) {
  fila = fila.then(async () => {
    try { await fn(); passou++; console.log('  ok   ' + nome); }
    catch (e) { falhou++; console.log('  FALHOU ' + nome + '\n    ' + String(e.stack || e).split('\n').slice(0, 6).join('\n    ')); process.exitCode = 1; }
  });
}
export async function fim() { await fila; console.log(`\n${passou} ok, ${falhou} falhou`); }
export const erro = (r, t) => { assert.strictEqual(r.ok, false, 'deveria falhar: ' + JSON.stringify(r).slice(0, 200)); assert.ok(r.erro.includes(t), 'erro: "' + r.erro + '" esperava "' + t + '"'); };
