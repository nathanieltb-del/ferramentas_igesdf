// Junta motor.mjs + atender.js + servidor.js num arquivo só (build/index.ts), pronto para colar no Supabase.
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const ler = f => fs.readFileSync(path.join(raiz, f), 'utf8');
const partes = [ler('build/motor.mjs'), ler('fonte/push.js'), ler('fonte/atender.js'), ler('fonte/servidor.js')];
const imports = new Set(["import postgres from 'npm:postgres@3.4.5';"]);
function limpar(txt) {
  // tira os "import ... from ..." (inclusive os de várias linhas) e os "export"
  txt = txt.replace(/^import [\s\S]*?from ['"][^'"]+['"];?\n/gm, m => { if (m.indexOf('node:') >= 0) imports.add(m.trim()); return ''; });
  txt = txt.replace(/^export \{[\s\S]*?\};?\n/gm, '');
  txt = txt.replace(/^export (async function|function|const|let)/gm, '$1');
  return txt;
}
let corpo = partes.map(limpar).join('\n');
const nodes = [...imports].filter(l => l.includes('node:'));
const cab = `// @ts-nocheck
// =====================================================================
// Sistema de Notas Fiscais de Serviços — IGESDF
// Função do Supabase (Edge Function). ARQUIVO GERADO: não edite à mão.
// Cole este arquivo inteiro no editor da função (nome sugerido: nf).
// =====================================================================
${nodes.join('\n')}
import postgres from 'npm:postgres@3.4.5';

`;
const saida = cab + corpo;
fs.writeFileSync(path.join(raiz, 'build', 'index.ts'), saida);
console.log('index.ts gerado:', Math.round(saida.length / 1024) + ' KB');
