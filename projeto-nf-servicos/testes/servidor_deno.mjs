// Sobe a função do Supabase (build/index.ts) de verdade, no Deno, ligada a um banco PostgreSQL local novo.
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import postgres from 'postgres';

const ESC = '/tmp/claude-0/-home-claude/8b4a09cc-cfa1-5340-a0d1-ec5bb81d9963/scratchpad/';
const DENO = ESC + 'denoenv/node_modules/.bin/deno';
const PSQL = 'psql -h /tmp -p 5544 -U postgres';

export async function subirServidor(banco, porta = 8000, voltas = '2000') {
  try { execSync(`${PSQL} -q -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${banco}'"`, { stdio: 'pipe' }); } catch (x) {}
  execSync(`${PSQL} -q -c "drop database if exists ${banco}" -c "create database ${banco}"`, { stdio: 'pipe' });
  execSync(`${PSQL} -d ${banco} -q -v ON_ERROR_STOP=1 -f ${new URL('../01_esquema.sql', import.meta.url).pathname}`, { stdio: 'pipe' });
  fs.mkdirSync(ESC + 'denotest', { recursive: true });
  fs.copyFileSync(process.env.NF_INDEX || new URL('../build/index.ts', import.meta.url).pathname, ESC + 'denotest/index.ts');
  const filho = spawn(DENO, ['run', '-A', 'index.ts'], {
    cwd: ESC + 'denotest',
    env: { ...process.env, SUPABASE_DB_URL: `postgres://postgres@127.0.0.1:5544/${banco}`, NF_PBKDF2_VOLTAS: voltas }
  });
  let log = '';
  filho.stdout.on('data', d => { log += d; }); filho.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100 && !/Listening/.test(log); i++) await new Promise(r => setTimeout(r, 100));
  if (!/Listening/.test(log)) throw new Error('o servidor não subiu: ' + log);
  const url = `http://127.0.0.1:${porta}/`;
  const sql = postgres({ host: '/tmp', port: 5544, user: 'postgres', database: banco, prepare: false, max: 3 });
  const chamar = async (corpo) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(corpo) })).json();
  const [{ valor }] = await sql`select valor from config where chave = 'chave_instalacao'`;
  const inst = await (await fetch(`${url}?instalar=${valor}&email=admin@igesdf.org.br`)).json();
  if (!inst.ok) throw new Error('instalação falhou: ' + JSON.stringify(inst));
  return { url, sql, chamar, email: inst.dados.email, senhaTemporaria: inst.dados.senhaTemporaria, log: () => log, parar: async () => { const fim = new Promise(r => filho.once('exit', r)); filho.kill('SIGKILL'); await Promise.race([fim, new Promise(r => setTimeout(r, 3000))]); await sql.end({ timeout: 2 }); } };
}
