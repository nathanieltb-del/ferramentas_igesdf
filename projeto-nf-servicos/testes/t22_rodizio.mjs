// Diário v2.6: distribuição em revezamento (rodízio). Recebe quem está há mais tempo sem receber,
// entre os marcados em "Quem recebe hoje". Quem volta de férias/recesso não acumula processos.
import './env.mjs';
import assert from 'node:assert';
import { sistemaInstalado, atender } from './ambiente.mjs';
let n = 0; const ok = m => console.log('  ok ' + (++n) + ' ' + m);
const S = await sistemaInstalado('nf_t22');
const { sql } = S;
const api = (acao, dados, token = S.token) => atender(sql, { acao, dados, token });
const bom = async (acao, dados) => { const r = await api(acao, dados); assert.ok(r.ok, acao + ': ' + JSON.stringify(r)); return r.dados; };
const srv = (await bom('cadastros.criar', { cadastro: 'servicos', dados: { CODIGO: '1', DESCRICAO: 'S' } })).registro;
const forn = (await bom('cadastros.criar', { cadastro: 'fornecedores', servicos: [srv.ID], dados: { CNPJ: '11222333000181', RAZAO_SOCIAL: 'EMPRESA TESTE LTDA' } })).registro;
const NOMES = ['Ana', 'Bruno', 'Carla', 'Davi', 'Eva', 'Fabio'];
const col = {};
for (const nome of NOMES) col[nome] = (await bom('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: nome } })).registro;
const nomeDe = Object.fromEntries(Object.entries(col).map(([k, c]) => [c.ID, k]));
const ids = lista => lista.map(x => col[x].ID);
let k = 0;
const seiUnico = () => { k++; return '04016-' + String(k).padStart(8, '0') + '/2026-11'; };
const distribuir = async (presentes, data = '2026-12-22', extra = {}) => {
  const d = await bom('diario.criar', { dados: { PROCESSO_SEI: seiUnico(), DATA: data, FORNECEDOR_ID: forn.ID, ...extra }, presentes: ids(presentes) });
  return nomeDe[d.registro.COLABORADOR_ID];
};
const varios = async (vezes, presentes, data) => { const s = []; for (let i = 0; i < vezes; i++) s.push(await distribuir(presentes, data)); return s; };

// 1) todos presentes: roda na ordem do cadastro (ninguém recebeu ainda)
assert.deepStrictEqual(await varios(7, NOMES), ['Ana', 'Bruno', 'Carla', 'Davi', 'Eva', 'Fabio', 'Ana']);
ok('todos presentes: Ana → Bruno → Carla → Davi → Eva → Fabio → Ana');

// 2) Natal: Ana, Bruno e Carla de recesso; 9 processos só entre Davi, Eva e Fabio
assert.deepStrictEqual(await varios(9, ['Davi', 'Eva', 'Fabio'], '2026-12-24'), ['Davi', 'Eva', 'Fabio', 'Davi', 'Eva', 'Fabio', 'Davi', 'Eva', 'Fabio']);
ok('Natal (3 de recesso): revezamento só entre Davi, Eva e Fabio');

// 3) Ano Novo: voltam Ana, Bruno e Carla; saem Davi, Eva e Fabio. Nada de enxurrada: revezam entre si.
assert.deepStrictEqual(await varios(6, ['Ana', 'Bruno', 'Carla'], '2026-12-31'), ['Bruno', 'Carla', 'Ana', 'Bruno', 'Carla', 'Ana']);
ok('Ano Novo (troca de grupo): Bruno → Carla → Ana (Ana tinha recebido por último antes do Natal) e revezam entre si');

// 4) todos de volta: primeiro quem está há mais tempo sem receber (Davi, Eva, Fabio), depois a roda com os 6
const volta = await varios(12, NOMES, '2027-01-04');
assert.deepStrictEqual(volta, ['Davi', 'Eva', 'Fabio', 'Bruno', 'Carla', 'Ana', 'Davi', 'Eva', 'Fabio', 'Bruno', 'Carla', 'Ana']);
const cont = {}; volta.forEach(x => { cont[x] = (cont[x] || 0) + 1; });
assert.ok(NOMES.every(x => cont[x] === 2), JSON.stringify(cont));
ok('todos de volta: 12 processos = 2 para cada um; ninguém recebe tudo para "alcançar" os outros');

// 5) a virada do mês não zera a roda (o passo 4 já foi em janeiro); a contagem do mês segue só como informação
const cargas = await bom('diario.cargas', { data: '2027-01-04', presentes: ids(NOMES) });
assert.ok(cargas.colaboradores.every(c => c.CARGA === 2), JSON.stringify(cargas.colaboradores));
assert.strictEqual(nomeDe[cargas.proximo], 'Davi');
ok('virada do mês não zera a roda; "diario.cargas" mostra a contagem do mês (2 cada) e o próximo (Davi)');

// 6) troca manual conta como a vez de quem recebeu: Davi era o próximo; dar um processo à mão para ele passa a vez
assert.strictEqual(await distribuir(NOMES, '2027-01-05', { COLABORADOR_ID: col.Davi.ID }), 'Davi');
assert.strictEqual(await distribuir(NOMES, '2027-01-05'), 'Eva');
ok('processo dado à mão conta como a vez da pessoa (Davi recebeu à mão; o automático segue para Eva)');

// 7) trocar o colaborador de uma linha já registrada também conta como a vez de quem recebeu
//    roda agora: Fabio, Bruno, Carla, Ana, Davi, Eva. Uma linha antiga do Fabio passa para a Carla.
const linhaFabio = (await sql`select id from diario where colaborador_id = ${col.Fabio.ID} order by id limit 1`)[0].id;
await bom('diario.atualizar', { ID: linhaFabio, dados: { COLABORADOR_ID: col.Carla.ID } });
assert.deepStrictEqual(await varios(3, NOMES, '2027-01-05'), ['Fabio', 'Bruno', 'Ana']);
ok('linha trocada para a Carla conta como a vez dela: a roda segue Fabio → Bruno → Ana (Carla fica para depois)');

// 8) colaborador novo entra na frente uma vez e depois segue a roda
col.Gil = (await bom('cadastros.criar', { cadastro: 'colaboradores', dados: { NOME: 'Gil' } })).registro;
nomeDe[col.Gil.ID] = 'Gil';
const comGil = [...NOMES, 'Gil'];
const s8 = await varios(3, comGil, '2027-01-06');
assert.strictEqual(s8[0], 'Gil'); assert.ok(!s8.slice(1).includes('Gil'), s8.join(','));
ok('colaborador novo recebe o próximo e depois entra na roda (' + s8.join(' → ') + ')');

// 9) quem está desmarcado nunca recebe; e sem ninguém marcado o sistema recusa
const s9 = await varios(4, ['Ana', 'Eva'], '2027-01-06');
assert.ok(s9.every(x => x === 'Ana' || x === 'Eva') && s9[0] !== s9[1], s9.join(','));
const r9 = await api('diario.criar', { dados: { PROCESSO_SEI: seiUnico(), DATA: '2027-01-06', FORNECEDOR_ID: forn.ID }, presentes: [] });
assert.strictEqual(r9.ok, false); assert.ok(r9.erro.includes('Quem recebe hoje'), r9.erro);
ok('só os marcados recebem, alternando; ninguém marcado: recusado');

// 10) processo excluído devolve a vez (foi engano): a pessoa volta a ser a próxima
const antes = (await bom('diario.cargas', { data: '2027-01-06', presentes: ids(['Ana', 'Eva']) })).proximo;
const quem = await distribuir(['Ana', 'Eva'], '2027-01-06');
assert.strictEqual(col[quem].ID, antes);
const ultima = (await sql`select id from diario order by atribuido_seq desc limit 1`)[0].id;
await bom('diario.inativar', { ID: ultima });
assert.strictEqual((await bom('diario.cargas', { data: '2027-01-06', presentes: ids(['Ana', 'Eva']) })).proximo, antes);
ok('processo excluído por engano devolve a vez a quem tinha recebido');

console.log(`\n${n} verificações ok`);
await sql.end();
process.exit(0);
