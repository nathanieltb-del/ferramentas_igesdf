// Garante que nenhuma função do atender.js repete nome do motor (no arquivo único do Supabase os dois ficam juntos).
const fs = require('fs');
const m = fs.readFileSync(__dirname + '/../build/motor.mjs', 'utf8');
const a = fs.readFileSync(__dirname + '/atender.js', 'utf8');
const nomes = s => [...s.matchAll(/^(?:export )?(?:async )?(?:function|const|let) ([A-Za-z0-9_$]+)/gm)].map(x => x[1]);
const nm = new Set(nomes(m)); const rep = nomes(a).filter(n => nm.has(n));
if (rep.length) { console.error('NOMES REPETIDOS:', rep); process.exit(1); } console.log('sem nomes repetidos');
