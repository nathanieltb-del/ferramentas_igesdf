import './env.mjs';
import { readFileSync } from 'node:fs';
import { sistemaInstalado, atender } from './ambiente.mjs';
const abas = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const S = await sistemaInstalado('nf_conf_real');
const call = (acao, dados) => atender(S.sql, { acao, dados, token: S.token });
const c = await call('importacao.conferir', { abas });
console.log(JSON.stringify(c.ok ? { ok: true, dados: { resumo: c.dados.resumo, erros: (c.dados.erros || []).slice(0, 15), totalErros: c.dados.totalErros, avisos: (c.dados.avisos || []).slice(0, 8) } } : c, null, 1).slice(0, 4000));
if (process.argv[3] === 'gravar' && c.ok && !c.dados.totalErros) {
  const g = await call('importacao.gravar', { abas });
  console.log('GRAVAR:', g.ok, JSON.stringify(g.dados && g.dados.gravado));
  const f = await call('fornecedores.listar', {}); const t = await S.sql`select count(*)::int n from fornecedor_impostos`;
  console.log('fornecedores no banco:', f.ok && (f.dados.itens || f.dados).length, '| tributações:', t[0].n);
}
await S.sql.end();
