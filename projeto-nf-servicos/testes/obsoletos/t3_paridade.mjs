// Teste de paridade: o MESMO roteiro de pedidos roda no motor antigo (Code.gs simulado, planilha) e no novo (PostgreSQL).
// As respostas precisam sair iguais (tirando datas/horas, tokens e senhas sorteadas).
import { novoBanco, atender, instalar, assert } from './ambiente.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { novoAmbiente } = require('/tmp/claude-0/-home-claude/8b4a09cc-cfa1-5340-a0d1-ec5bb81d9963/scratchpad/mock_gas.js');

// ---------- as duas pontas ----------
const antigo = novoAmbiente();
const textoInst = antigo.instalar();
const adminAntigo = { email: /Usuário: (\S+)/.exec(textoInst)[1], senha: /Senha temporária: (\S+)/.exec(textoInst)[1] };
const sql = await novoBanco('nf_t3');
const [{ valor }] = await sql`select valor from config where chave = 'chave_instalacao'`;
const instNovo = await instalar(sql, valor, adminAntigo.email);
const adminNovo = { email: instNovo.dados.email, senha: instNovo.dados.senhaTemporaria };

const J = o => JSON.parse(JSON.stringify(o));
const motores = {
  antigo: { senhas: { [adminAntigo.email]: adminAntigo.senha }, tokens: {}, run: p => J(antigo.processar_(p)) },
  novo: { senhas: { [adminNovo.email]: adminNovo.senha }, tokens: {}, run: p => atender(sql, p) }
};

// ---------- normalização ----------
function normaliza(r) {
  let s = JSON.stringify(r);
  s = s.replace(/"ms":\d+,?/g, '').replace(/,\}/g, '}').replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g, 'TS')
    .replace(/"versao":"[^"]+"/g, '"versao":"V"').replace(/"token":"[^"]+"/g, '"token":"T"').replace(/"expiraEm":\d+/g, '"expiraEm":0').replace(/"senhaTemporaria":"[^"]+"/g, '"senhaTemporaria":"S"');
  return s;
}

// ---------- roteiro ----------
function cnpj(base) {   // gera CNPJ válido a partir de 12 dígitos
  const d = String(base).padStart(12, '0').split('').map(Number);
  const dv = (arr, pesos) => { const r = arr.reduce((a, x, i) => a + x * pesos[i], 0) % 11; return r < 2 ? 0 : 11 - r; };
  const d1 = dv(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]); const d2 = dv([...d, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...d, d1, d2].join('');
}
const SEI = n => '04016-' + String(10000000 + n).padStart(8, '0') + '/2026-' + String(10 + (n % 80)).padStart(2, '0');
const passos = [];
const P = (como, acao, dados, extra) => passos.push({ como, acao, dados, extra });

// entrada e senha
P(null, 'ping'); P(null, 'entrar', { email: 'admin', senha: 'x' });
P('login', 'entrar', { email: '@admin' }); P('admin', 'eu'); P('admin', 'cadastros.listar', { cadastro: 'impostos' });
P('admin', 'trocarSenha', { senhaAtual: '@senha', novaSenha: 'curta' }); P('admin', 'trocarSenha', { senhaAtual: '@senha', novaSenha: 'semnumeros' });
P('admin', 'trocarSenha', { senhaAtual: 'errada', novaSenha: 'Admin2026Forte' });
P('troca', 'trocarSenha', { email: '@admin', nova: 'Admin2026Forte' }); P('admin', 'eu');
// usuários
P('admin', 'usuarios.criar', { NOME: 'Operador', EMAIL: 'op@x.com', PERFIL: 'OPERADOR' });
P('admin', 'usuarios.criar', { NOME: 'Consulta', EMAIL: 'co@x.com', PERFIL: 'CONSULTA' });
P('admin', 'usuarios.criar', { NOME: 'Gestor', EMAIL: 'ge@x.com', PERFIL: 'GESTOR' });
P('admin', 'usuarios.criar', { NOME: 'Repetido', EMAIL: 'op@x.com', PERFIL: 'OPERADOR' }); P('admin', 'usuarios.criar', { NOME: 'Ruim', EMAIL: 'semarroba', PERFIL: 'OPERADOR' });
P('admin', 'usuarios.criar', { NOME: 'Perfil', EMAIL: 'pf@x.com', PERFIL: 'REI' });
for (const e of ['op@x.com', 'co@x.com', 'ge@x.com']) { P('login', 'entrar', { email: e }); P('troca', 'trocarSenha', { email: e, nova: 'Senha2026Boa' }); }
P('admin', 'usuarios.listar'); P('op', 'usuarios.listar'); P('co', 'cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'X' } });
P('admin', 'usuarios.atualizar', { ID: 'USR-00002', NOME: 'Operador Um' }); P('admin', 'usuarios.atualizar', { ID: 'USR-00001', PERFIL: 'CONSULTA' });
P('admin', 'usuarios.inativar', { ID: 'USR-00001' }); P('admin', 'usuarios.inativar', { ID: 'USR-00004' }); P('co', 'eu'); P('admin', 'usuarios.reativar', { ID: 'USR-00004' });
P('admin', 'usuarios.redefinirSenha', { ID: 'USR-00001' }); P('admin', 'usuarios.redefinirSenha', { ID: 'USR-00004' });
// cadastros
const cad = (c, dados, pai) => P('admin', 'cadastros.criar', { cadastro: c, dados, pai });
['Ana', 'Bruno', 'Carla'].forEach(n => cad('colaboradores', { NOME: n })); cad('colaboradores', { NOME: 'ana' }); cad('colaboradores', {});
cad('oficinas', { CODIGO: '1', NOME: 'Elétrica' }); cad('oficinas', { CODIGO: '1', NOME: 'Repetida' }); cad('oficinas', { CODIGO: '2', NOME: 'Hidráulica', DESCRICAO: 'água' });
cad('centros', { CODIGO: '878', DESCRICAO: 'UPA A' }); cad('centros', { CODIGO: '879', DESCRICAO: 'UPA B', CENTRO_PAI_ID: 'CCU-00001' }); cad('centros', { CODIGO: '880', DESCRICAO: 'Órfão', CENTRO_PAI_ID: 'CCU-99999' });
cad('servicos', { CODIGO: '100', DESCRICAO: 'MANUTENÇÃO PREDIAL', ALIQUOTA_ISS: '0,05' }); cad('servicos', { CODIGO: '200', DESCRICAO: 'LIMPEZA' }); cad('servicos', { DESCRICAO: 'sem código' });
for (let i = 1; i <= 6; i++) cad('fornecedores', { CNPJ: cnpj(i * 1111), RAZAO_SOCIAL: 'FORNECEDOR ' + i, COD_MV: String(400 + i), CPRB: i === 3 ? 'SIM' : 'NAO', SIMPLES: i === 4 ? 'SIM' : 'NAO' });
cad('fornecedores', { CNPJ: '11.111.111/1111-11', RAZAO_SOCIAL: 'CNPJ ruim' }); cad('fornecedores', { CNPJ: cnpj(1111), RAZAO_SOCIAL: 'DUPLICADO' }); cad('fornecedores', { CNPJ: cnpj(9999), RAZAO_SOCIAL: 'X', FOO: 1 });
cad('impostos', { NOME: 'Teste', SIGLA: 'INSS' }); cad('impostos', { NOME: 'Novo imposto', SIGLA: 'XYZ', TIPO_CALCULO: 'PERCENTUAL', BASE_PADRAO: 'BRUTO', RETIDO: 'SIM' });
cad('contratos', { NUMERO: '161/2021', FORNECEDOR_ID: 'FOR-00001', OBJETO: 'Manutenção', VIGENCIA_INICIO: '2021-01-01', VIGENCIA_FIM: '2026-12-31', VALOR: '1.000.000,50' });
cad('contratos', { NUMERO: '9', FORNECEDOR_ID: 'FOR-00001', VIGENCIA_INICIO: '2021-13-01' });
// tributação dos fornecedores
const trib = (f, sigla, aliq, extra) => P('admin', 'cadastros.criar', { cadastro: 'fornecedor_impostos', pai: f, dados: Object.assign({ IMPOSTO_ID: { INSS: 'IMP-00001', ISS: 'IMP-00002', IRRF: 'IMP-00003', CSRF: 'IMP-00004' }[sigla], ALIQUOTA: aliq, TIPO_BASE: 'BRUTO' }, extra || {}) });
['FOR-00001', 'FOR-00002', 'FOR-00003', 'FOR-00004'].forEach((f, k) => { trib(f, 'CSRF', '0,0465'); trib(f, 'INSS', k === 2 ? '0,045' : '0,11'); trib(f, 'IRRF', '0,015', { VALOR_MINIMO_RETENCAO: '10' }); trib(f, 'ISS', '0,05'); });
trib('FOR-00001', 'ISS', '0,03'); trib('FOR-00005', 'INSS', '1,5'); trib('FOR-00005', 'INSS', '0,11', { TIPO_BASE: 'CALCULADA', PERCENTUAL_BASE: '0,5' });
trib('FOR-00005', 'ISS', '0,05', { TIPO_BASE: 'MANUAL', VALOR_BASE_FIXA: '3.000,00' }); trib('FOR-00005', 'IRRF', '0,015', { TIPO_BASE: 'MANUAL' });
P('admin', 'tributacao.listar', { fornecedorId: 'FOR-00001' }); P('admin', 'tributacao.listar', { fornecedorId: 'FOR-00003' }); P('admin', 'tributacao.listar', { fornecedorId: 'FOR-99999' }); P('co', 'tributacao.resumo', {});
P('admin', 'cadastros.atualizar', { cadastro: 'fornecedores', ID: 'FOR-00006', dados: { SIMPLES: 'SIM', BANCO: '001' } }); P('admin', 'cadastros.inativar', { cadastro: 'fornecedores', ID: 'FOR-00006' });
P('admin', 'cadastros.reativar', { cadastro: 'fornecedores', ID: 'FOR-00006' }); P('admin', 'cadastros.atualizar', { cadastro: 'servicos', ID: 'SRV-99999', dados: {} });
['impostos', 'servicos', 'oficinas', 'centros', 'colaboradores', 'fornecedores', 'contratos'].forEach(c => P('co', 'cadastros.listar', { cadastro: c }));
P('co', 'cadastros.listar', { cadastro: 'nao_existe' });
// notas
const nota = (n, f, extra, sei) => ({ dados: Object.assign({ NUMERO_NF: String(n), FORNECEDOR_ID: f, SERVICO_ID: 'SRV-00001', CENTRO_CUSTO_ID: 'CCU-00001', COMPETENCIA: '2026-10', DATA_EMISSAO: '2026-11-03', VALOR_BRUTO: '10.000,00', PROCESSO_SEI: sei || SEI(n) }, extra || {}) });
P('op', 'notas.calcular', nota(1, 'FOR-00001')); P('op', 'notas.calcular', nota(1, 'FOR-00001', { VALOR_BRUTO: '' }));
P('op', 'notas.criar', nota(1, 'FOR-00001')); P('op', 'notas.criar', nota(2, 'FOR-00002', { DEDUCOES_INSS: '2.000,00' }));
P('op', 'notas.criar', nota(3, 'FOR-00003')); P('op', 'notas.criar', nota(4, 'FOR-00004')); P('op', 'notas.criar', Object.assign(nota(4, 'FOR-00004'), { aliquotaIss: '2,5' }));
P('op', 'notas.criar', Object.assign(nota(5, 'FOR-00004'), { aliquotaIss: '2,5' })); P('op', 'notas.criar', nota(6, 'FOR-00005', {}, SEI(6)));
P('op', 'notas.criar', Object.assign(nota(7, 'FOR-00005'), { bases: { 'IMP-00002': '4.000,00', 'IMP-00003': '2.500,00' } }));
P('op', 'notas.criar', nota(8, 'FOR-00001', { PROCESSO_SEI: '123' })); P('op', 'notas.criar', nota(9, 'FOR-99999')); P('op', 'notas.criar', nota(10, 'FOR-00001', { VALOR_BRUTO: 'abc' }));
P('op', 'notas.criar', nota(11, 'FOR-00001', { COMPETENCIA: '2026-13' })); P('op', 'notas.criar', nota(1, 'FOR-00001', {}, SEI(1)));
P('op', 'notas.criar', nota(12, 'FOR-00001', { VALOR_BRUTO: '50' })); P('co', 'notas.criar', nota(13, 'FOR-00001'));
P('co', 'notas.listar', {}); P('co', 'notas.obter', { ID: 'NF-00001' }); P('co', 'notas.obter', { ID: 'NF-00002' }); P('co', 'notas.obter', { ID: 'NF-99999' }); P('co', 'notas.mv', { ID: 'NF-00001' });
P('op', 'notas.atualizar', { ID: 'NF-00001', dados: { VALOR_BRUTO: '20.000,00', OBSERVACOES: 'revisada' } }); P('op', 'notas.atualizar', { ID: 'NF-00001', dados: { FORNECEDOR_ID: 'FOR-00002' } });
P('op', 'notas.atualizar', { ID: 'NF-00001', dados: { NUMERO_NF: '' } }); P('op', 'notas.situacao', { ID: 'NF-00001', situacao: 'lançada' }); P('op', 'notas.situacao', { ID: 'NF-00001', situacao: 'LANCADA' });
P('op', 'notas.situacao', { ID: 'NF-00001', situacao: 'XX' }); P('op', 'notas.inativar', { ID: 'NF-00002' }); P('op', 'notas.atualizar', { ID: 'NF-00002', dados: { OBSERVACOES: 'x' } });
P('op', 'notas.reativar', { ID: 'NF-00002' }); P('co', 'notas.obter', { ID: 'NF-00001' }); P('co', 'notas.listar', {});
// diário
const dia = (extra) => ({ dados: Object.assign({ PROCESSO_SEI: SEI(1), DATA: '2026-11-04', FORNECEDOR_ID: 'FOR-00001' }, extra || {}) });
P('op', 'diario.criar', dia()); P('op', 'diario.criar', dia({ PROCESSO_SEI: SEI(30) })); P('op', 'diario.criar', dia({ PROCESSO_SEI: SEI(31), COLABORADOR_ID: 'COL-00002' }));
P('op', 'diario.criar', Object.assign(dia({ PROCESSO_SEI: SEI(32) }), { presentes: ['COL-00001', 'COL-00003'] })); P('op', 'diario.criar', dia({ PROCESSO_SEI: SEI(33), COLABORADOR_ID: 'COL-99999' }));
P('op', 'diario.criar', dia({ PROCESSO_SEI: 'xx' })); P('op', 'diario.criar', dia({ DATA: '2026-02-30' })); P('co', 'diario.listar', {}); P('co', 'diario.cargas', { data: '2026-11-04' }); P('co', 'diario.cargas', { data: '2026-11-04', presentes: ['COL-00001'] });
P('op', 'diario.atualizar', { ID: 'DIA-00002', dados: { COLABORADOR_ID: 'COL-00003' } }); P('op', 'diario.situacao', { ID: 'DIA-00002', situacao: 'LANCADA' }); P('op', 'diario.inativar', { ID: 'DIA-00003' });
P('op', 'diario.atualizar', { ID: 'DIA-00003', dados: { DATA: '2026-11-05' } }); P('op', 'diario.reativar', { ID: 'DIA-00003' }); P('co', 'diario.listar', {});
// lote e depois
P('co', 'lote', { pedidos: [{ acao: 'eu' }, { acao: 'notas.listar', dados: {} }, { acao: 'diario.cargas', dados: { data: '2026-11-04' } }, { acao: 'cadastros.criar', dados: { cadastro: 'colaboradores', dados: { NOME: 'Z' } } }, { acao: 'nada' }] });
P('op', 'diario.criar', Object.assign(dia({ PROCESSO_SEI: SEI(40) }), { depois: undefined }), { depois: [{ acao: 'diario.listar', dados: {} }, { acao: 'diario.cargas', dados: { data: '2026-11-04' } }] });
P('op', 'notas.situacao', { ID: 'NF-00003', situacao: 'LANCADA' }, { depois: [{ acao: 'notas.obter', dados: { ID: 'NF-00003' } }, { acao: 'notas.listar', dados: {} }] });
P('op', 'notas.situacao', { ID: 'NF-99999', situacao: 'LANCADA' }, { depois: [{ acao: 'notas.listar', dados: {} }] });
P('admin', 'sair'); P('admin', 'eu'); P('op', 'sair'); P('op', 'eu');

// ---------- execução ----------
const sub = (v, m, quem) => {
  if (typeof v === 'string') {
    if (v === '@admin') return quem;
    if (v === '@senha') return m.senhas[quem];
  }
  return v;
};
const emailDe = { admin: adminAntigo.email, op: 'op@x.com', co: 'co@x.com', ge: 'ge@x.com' };
async function executa(m) {
  const saidas = [];
  for (const p of passos) {
    let pedido;
    const quemEmail = p.como === 'admin' ? adminAntigo.email : emailDe[p.como];
    if (p.como === 'login') {
      const email = p.dados.email === '@admin' ? adminAntigo.email : p.dados.email;
      pedido = { acao: 'entrar', dados: { email, senha: m.senhas[email] } };
    } else if (p.como === 'troca') {
      const email = p.dados.email === '@admin' ? adminAntigo.email : p.dados.email;
      const quem = Object.keys(emailDe).find(k => emailDe[k] === email);
      pedido = { acao: 'trocarSenha', dados: { senhaAtual: m.senhas[email], novaSenha: p.dados.nova }, token: m.tokens[email] };
      p.__email = email;
    } else {
      const dados = JSON.parse(JSON.stringify(p.dados || {}, (k, v) => (v === '@senha' ? m.senhas[adminAntigo.email] : v)));
      const depoisLocal = dados.depois; delete dados.depois;
      pedido = { acao: p.acao, dados, token: p.como ? m.tokens[quemEmail] : undefined };
      if (p.extra && p.extra.depois) pedido.depois = p.extra.depois;
    }
    const r = await m.run(pedido);
    saidas.push(r);
    if (r && r.ok && r.dados) {
      if (r.dados.senhaTemporaria && r.dados.usuario) m.senhas[r.dados.usuario.EMAIL] = r.dados.senhaTemporaria;
      if (r.dados.token) { const em = pedido.dados && pedido.dados.email ? pedido.dados.email : p.__email; if (em) { m.tokens[em] = r.dados.token; if (p.como === 'troca') m.senhas[em] = p.dados.nova; } }
    }
  }
  return saidas;
}
const sa = await executa(motores.antigo);
const sn = await executa(motores.novo);
let difs = 0;
passos.forEach((p, i) => {
  const a = normaliza(sa[i]), n = normaliza(sn[i]);
  if (a !== n) {
    difs++;
    if (difs <= 12) {
      let k = 0; while (a[k] === n[k]) k++;
      console.log(`DIFERENÇA no passo ${i} (${p.como || '-'} ${p.acao}):\n   antigo: ...${a.slice(Math.max(0, k - 60), k + 140)}\n   novo:   ...${n.slice(Math.max(0, k - 60), k + 140)}`);
    }
  }
});
const oks = sa.filter(r => r.ok).length;
if (process.env.VER_ERROS) passos.forEach((p, i) => { if (!sa[i].ok) console.log("  [" + i + "] " + (p.como||"-") + " " + p.acao + " -> " + sa[i].erro); });
console.log(`${passos.length} pedidos comparados (${oks} com sucesso, ${passos.length - oks} com erro esperado). Diferenças: ${difs}`);
// estado final das tabelas principais também precisa bater
const tabelas = ['USUARIOS', 'FORNECEDORES', 'FORNECEDOR_IMPOSTOS', 'NOTAS_FISCAIS', 'NOTA_IMPOSTOS', 'DIARIO', 'COLABORADORES', 'CENTROS_CUSTO', 'SERVICOS', 'OFICINAS', 'CONTRATOS', 'IMPOSTOS'];
const campoTS = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g;
for (const t of tabelas) {
  const antes = antigo.run(`ler_("${t}")`).map(r => { delete r._linha; return r; });
  const [novo] = [await atender(sql, { acao: 'ping' })];   // (só para garantir conexão)
  const dep = await sql.unsafe(`select * from ${t.toLowerCase()} order by length(id), id`);
  const def = antigo.run('TABELAS')[t];
  const dnovo = dep.map(l => { const o = {}; def.colunas.forEach(c => { let v = l[c.n.toLowerCase()]; if (v === null || v === undefined) v = ''; if (v instanceof Date) v = v.toISOString().slice(0, 10); if (['numero', 'moeda', 'pct'].includes(c.t) && v !== '') v = Number(v); o[c.n] = v; }); return o; });
  const ja = JSON.stringify(antes).replace(campoTS, 'TS').replace(/"SENHA_HASH":"[^"]*"/g, '"SENHA_HASH":"H"').replace(/"SAL":"[^"]*"/g, '"SAL":"S"');
  const jn = JSON.stringify(dnovo).replace(campoTS, 'TS').replace(/"SENHA_HASH":"[^"]*"/g, '"SENHA_HASH":"H"').replace(/"SAL":"[^"]*"/g, '"SAL":"S"');
  if (ja !== jn) { let k = 0; while (ja[k] === jn[k]) k++; console.log('TABELA DIFERENTE', t, antes.length, dnovo.length, '\n   antigo:', ja.slice(Math.max(0, k - 80), k + 160), '\n   novo:  ', jn.slice(Math.max(0, k - 80), k + 160)); difs++; }
  else console.log('  tabela', t, 'idêntica (' + antes.length + ' registros)');
}
// Se pedido, grava a exportação (o que o Exportar.gs geraria) para o teste de migração.
if (process.env.DUMP_EXPORT) {
  antigo.run(`(function(){ var sal = novoSal_(); inserir_('USUARIOS', { NOME: 'Admin Migrado', EMAIL: 'mig@x.com', PERFIL: 'ADMIN', SENHA_HASH: hashSenha_('Migrada2026Ok', sal), SAL: sal, TROCAR_SENHA: 'NAO' }, 'teste'); })()`);
  const fsx = await import('node:fs');
  let conteudo = null;
  antigo.DriveApp = { createFile: (nome, c) => { conteudo = c; return { getUrl: () => 'x' }; } };
  const vmx = await import('node:vm');
  vmx.runInContext(fsx.readFileSync('/home/claude/supabase/Exportar.gs', 'utf8') + '\nexportarParaSupabase();', antigo);
  fsx.writeFileSync(process.env.DUMP_EXPORT, conteudo);
  console.log('exportação gravada em', process.env.DUMP_EXPORT, conteudo.length, 'caracteres');
}
await sql.end();
process.exitCode = difs ? 1 : 0;
