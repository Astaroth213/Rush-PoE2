// Junta os dados (dados/*.json) dentro da página e gera Rush_PoE2.html (raiz e projeto/).
// Uso: node ferramentas/montar.js
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const ler = (n, padrao) => { const p = path.join(raiz, 'dados', n); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : padrao; };
const atos = [...(ler('atos_1_3.json', { atos: [] }).atos || []), ...(ler('atos_4_6.json', { atos: [] }).atos || [])].sort((a, b) => a.n - b.n);
const dados = { fonte: '1.0', atos, recompensas: ler('recompensas.json', []), provacoes: ler('provacoes.json', {}), gemas: ler('gemas.json', {}), extra: ler('extra.json', {}), craft: ler('craft_mods.json', null), craftInfo: ler('craft.json', null) };
if (!Array.isArray(dados.recompensas)) dados.recompensas = dados.recompensas.recompensas || [];
const src = fs.readFileSync(path.join(raiz, 'Rush_PoE2.src.html'), 'utf8');
const json = JSON.stringify(dados).replace(/</g, '\\u003c');
const html = src.replace('/*DADOS*/null/*FIM*/', '/*DADOS*/' + json + '/*FIM*/');
if (html === src) throw new Error('marcador /*DADOS*/ não encontrado');
fs.writeFileSync(path.join(raiz, 'Rush_PoE2.html'), html);
fs.writeFileSync(path.join(raiz, 'projeto', 'Rush_PoE2.html'), html);
console.log('Rush_PoE2.html montado:', atos.length, 'atos,', atos.reduce((s, a) => s + (a.areas || []).length, 0), 'áreas,', dados.recompensas.length, 'recompensas');
