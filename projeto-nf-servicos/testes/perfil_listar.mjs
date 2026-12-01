import './env.mjs';
import postgres from 'postgres';
import { atender } from '../fonte/atender.js';
const sql = postgres({ host: '/tmp', port: 5544, user: 'postgres', database: 'nf_vol', prepare: false, max: 4 });
const [u] = await sql`select 1`;
// token do admin: troca a senha de novo para poder entrar
const e = await atender(sql, { acao: 'entrar', dados: { email: 'admin@igesdf.org.br', senha: 'Volume2026Forte' } });
const token = e.dados.token;
await atender(sql, { acao: 'notas.listar', dados: {}, token });
const N = 30; const t0 = performance.now();
let tam = 0;
for (let i = 0; i < N; i++) { const r = await atender(sql, { acao: 'notas.listar', dados: {}, token }); tam = JSON.stringify(r).length; }
console.log('notas.listar: ' + Math.round((performance.now() - t0) / N) + ' ms por pedido; resposta de ' + Math.round(tam / 1024) + ' KB');
await sql.end();
