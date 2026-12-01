// Monta o motor do Supabase a partir do Code.gs (mesmas regras) + fonte/nucleo.js (a parte do banco).
// Uso:  node fonte/montar.js [caminho/do/Code.gs]
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const origem = process.argv[2] || path.join(__dirname, 'Code_base.gs');
const codigo = fs.readFileSync(origem, 'utf8').replace(/\r\n/g, '\n');

// 1) separa em seções pelos títulos "/* ===... * N. TITULO"
const reBanner = /\/\* =+\n \* (\d+)\. [^\n]*/g;
const marcas = [];
let m;
while ((m = reBanner.exec(codigo))) marcas.push({ n: Number(m[1]), ini: m.index });
const secoes = {};
marcas.forEach((mk, i) => { secoes[mk.n] = codigo.substring(mk.ini, i + 1 < marcas.length ? marcas[i + 1].ini : codigo.length); });

function exigir(cond, msg) { if (!cond) { console.error('ERRO na montagem: ' + msg); process.exit(1); } }

function removerFuncao(texto, nome) {
  const re = new RegExp('^function ' + nome + '\\(', 'm');
  const mm = re.exec(texto);
  exigir(mm, 'função não encontrada: ' + nome);
  let ini = mm.index;
  const fim0 = texto.indexOf('\n}\n', ini);
  exigir(fim0 > 0, 'fim da função não encontrado: ' + nome);
  const fim = fim0 + 3;
  // leva junto os comentários "//" logo acima
  const antes = texto.substring(0, ini).split('\n');
  antes.pop();
  while (antes.length && /^\/\//.test(antes[antes.length - 1])) antes.pop();
  const novoIni = antes.join('\n').length + (antes.length ? 1 : 0);
  return texto.substring(0, novoIni) + texto.substring(fim);
}
function removerTrecho(texto, trecho) {
  exigir(texto.indexOf(trecho) >= 0, 'trecho não encontrado: ' + trecho.substring(0, 50));
  return texto.replace(trecho, '');
}

// 2) seção 1 (CFG): ajustes
let s1 = secoes[1];
const versaoSistema = JSON.parse(fs.readFileSync(path.join(__dirname, 'versao.json'), 'utf8'));   // número da versão: um lugar só (fonte/versao.json)
s1 = s1.replace(/VERSAO: '[^']*'/, "VERSAO: '" + versaoSistema.numero + "'");
exigir(s1.indexOf("VERSAO: '" + versaoSistema.numero + "'") > 0, 'versão não trocada');
s1 = s1.replace("  HASH_VOLTAS: 150,", "  PBKDF2_VOLTAS: Number((typeof process !== 'undefined' && process.env && process.env.NF_PBKDF2_VOLTAS) || 600000),     // senhas novas (PBKDF2-SHA256). Mais voltas = mais seguro e um pouco mais lento\n  HASH_VOLTAS: 150,");
exigir(s1.indexOf('PBKDF2_VOLTAS') > 0, 'PBKDF2 não incluído');

// 3) seção 3: tira o que depende do Google
let s3 = secoes[3];
['props_', 'propriedade_', 'gravarPropriedade_', 'agora_', 'comTrava_', 'descarregarFilas_', 'avisar_', 'formatarData_'].forEach(n => { s3 = removerFuncao(s3, n); });
s3 = removerTrecho(s3, '// As propriedades do script são lidas uma vez só por pedido (cada leitura isolada custa uns 50 a 100 ms).\nlet _props = null;\n');

// 4) seção 4
let s4 = secoes[4];
['novoSal_', 'embaralhar_', 'hashSenha_', 'hashAntigo_', 'conferirSenha_', 'gerarSenhaTemporaria_'].forEach(n => { s4 = removerFuncao(s4, n); });

// 9) sessão
let s9 = secoes[9];
['segredo_', 'assinar_', 'agoraSegundos_', 'criarToken_', 'revogarToken_', 'autenticar_', 'chaveTentativas_', 'tentativas_', 'registrarFalha_', 'limparTentativas_', 'exigirSemBloqueio_', 'registrarAcesso_', 'modernizarSenha_'].forEach(n => { s9 = removerFuncao(s9, n); });

// 10) porta de entrada
let s10 = secoes[10];
['processar_', 'processarUm_', 'registrarUso_', 'acaoUsoResumo_', 'saidaJson_', 'doGet', 'doPost'].forEach(n => { s10 = removerFuncao(s10, n); });
s10 = s10.replace(/const USO_DIAS = 31;\n/, '');

// 14) notas: o histórico agora vem do banco
let s14 = removerFuncao(secoes[14], 'historicoDoRegistro_');

// 16) importação por planilha: o motor roda na memória e só grava no fim, então a "simulação" vira desfazer na memória
exigir(secoes[16], 'seção 16 (importação) não encontrada');
let s16 = secoes[16];
['impRodar_', 'acaoImportacaoGravar_', 'desativarNotasImportadas_'].forEach(n => { s16 = removerFuncao(s16, n); });
const importacao = fs.readFileSync(path.join(__dirname, 'importacao.js'), 'utf8');

const partes = [
  s1, secoes[2], s3, s4, s9, s10, secoes[11], secoes[12], secoes[13], s14, secoes[15], s16, importacao
].join('\n');

const nucleo = fs.readFileSync(path.join(__dirname, 'nucleo.js'), 'utf8');
const migracao = fs.readFileSync(path.join(__dirname, 'migracao.js'), 'utf8');
const backup = fs.readFileSync(path.join(__dirname, 'backup.js'), 'utf8');
const pushMotor = fs.readFileSync(path.join(__dirname, 'push_motor.js'), 'utf8');
const mapa = fs.readFileSync(path.join(__dirname, 'mapa.js'), 'utf8');
const painel = fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8');
const presenca = fs.readFileSync(path.join(__dirname, 'presenca.js'), 'utf8');

const cabecalho = `// =====================================================================
// MOTOR DO SISTEMA DE NOTAS FISCAIS (IGESDF) — versão Supabase
// Arquivo gerado por fonte/montar.js a partir do Code.gs. Não edite à mão.
// =====================================================================
import { createHash, createHmac, pbkdf2Sync, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';

`;
const exportacao = `
export {
  CFG, TABELAS, ACOES, SO_CONSULTA, rodar_, classificar_, leitorDoToken_, def_, hashSenha_, gerarSenhaTemporaria_,
  novoSal_, uuid_, agora_, sha256Hex_, chaveTentativas_, ORDEM_IMPORTACAO, pushEndpointValido_, pushListaDe_,
  PRESENCA_JANELA_SEG, PRESENCA_GRAVAR_SEG, presencaHora_
};
`;
const saida = cabecalho + partes + '\n' + nucleo + '\n' + migracao + '\n' + backup + '\n' + pushMotor + '\n' + mapa + '\n' + painel + '\n' + presenca + exportacao;
fs.mkdirSync(path.join(raiz, 'build'), { recursive: true });
fs.writeFileSync(path.join(raiz, 'build', 'motor.mjs'), saida);
console.log('motor.mjs gerado:', Math.round(saida.length / 1024) + ' KB,', saida.split('\n').length, 'linhas');
