// A função de verdade (Deno + PostgreSQL): limites de tamanho do pedido e importação grande pelo caminho completo.
import { subirServidor } from './servidor_deno.mjs';
import assert from 'node:assert';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await subirServidor('nf_imp_http');
try {
  let r = await S.chamar({ acao: 'entrar', dados: { email: S.email, senha: S.senhaTemporaria } });
  r = await S.chamar({ acao: 'trocarSenha', dados: { senhaAtual: S.senhaTemporaria, novaSenha: 'Instala2026Forte' }, token: r.dados.token });
  assert.ok(r.ok, JSON.stringify(r));
  const token = r.dados.token;
  const grande = await S.chamar({ acao: 'cadastros.listar', token, dados: { x: 'a'.repeat(250000) } });
  assert.strictEqual(grande.ok, false); assert.strictEqual(grande.erro, 'Pedido grande demais.');
  ok('pedido grande em ação comum: recusado');
  const sv = await S.chamar({ acao: 'cadastros.criar', token, dados: { cadastro: 'servicos', dados: { CODIGO: 'S1', DESCRICAO: 'Serviço de teste' } } }); assert.ok(sv.ok, JSON.stringify(sv));
  const m = await S.chamar({ acao: 'importacao.modelo', token, dados: {} });
  const cab = m.dados.abas.find(a => a.chave === 'oficinas').colunas.map(c => c.rotulo);
  const linhas = [cab]; for (let i = 0; i < 5000; i++) linhas.push(cab.map((t, k) => k === 0 ? String(i + 1) : k === 1 ? 'Oficina ' + (i + 1) : k === 2 ? 'S1' : 'x'.repeat(100)));
  const corpo = { acao: 'importacao.conferir', token, dados: { abas: { 'Oficinas': linhas } } };
  assert.ok(JSON.stringify(corpo).length > 400000);
  let t0 = Date.now(); r = await S.chamar(corpo); const tc = Date.now() - t0;
  assert.ok(r.ok, JSON.stringify(r).slice(0, 300)); assert.strictEqual(r.dados.totalErros, 0); assert.strictEqual(r.dados.gravado, false);
  corpo.acao = 'importacao.gravar'; t0 = Date.now(); r = await S.chamar(corpo); const tg = Date.now() - t0;
  assert.ok(r.ok && r.dados.gravado, JSON.stringify(r).slice(0, 300));
  const [{ c }] = await S.sql`select count(*)::int as c from oficinas`; assert.strictEqual(c, 5000);
  ok('importação grande (' + Math.round(JSON.stringify(corpo).length / 1000) + ' mil caracteres, 5.000 linhas): conferir ' + tc + ' ms, gravar ' + tg + ' ms; 5.000 oficinas no banco');
  const enorme = { acao: 'importacao.conferir', token, dados: { abas: { 'Oficinas': [cab, ['1', 'x', 'S1', 'y'.repeat(4100000)]] } } };
  r = await S.chamar(enorme); assert.strictEqual(r.ok, false); assert.strictEqual(r.erro, 'Pedido grande demais.');
  ok('pedido de importação acima do limite (4 milhões de caracteres): recusado');
  console.log('Servidor sem erros inesperados:', /Erro no servidor/.test(S.log()) ? 'HÁ ERROS\n' + S.log() : 'ok');
  console.log(n + ' testes ok.');
} finally { await S.parar(); }
