// Aplica um relatório do Rush PoE 2 (aberto como Issue no GitHub pela conta dona) aos dados da rota.
// Uso: node ferramentas/aplicar_relatorio.js arquivo-com-o-texto-do-pedido.txt
// Travas: só mexe em áreas que já existem na rota, e só em nível (1 a 99), nome em português (até 60 letras,
// sem símbolos de código, só quando o jogo estava em português), código interno e a marca "conferir".
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const texto = fs.readFileSync(process.argv[2], 'utf8');
const sair = (msg) => { fs.writeFileSync(path.join(raiz, 'resumo_relatorio.txt'), msg); console.log('MUDOU=nao'); process.exit(0); };
const m = texto.match(/```json\s*([\s\S]*?)```/);
if (!m) sair('Não achei o relatório (bloco json) no pedido.');
let rel;
try { rel = JSON.parse(m[1]); } catch (e) { sair('Relatório com JSON inválido.'); }
if (!rel || typeof rel.obs !== 'object' || Array.isArray(rel.obs)) sair('Relatório sem "obs".');
const sa = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]+/g, ' ').trim();
const ARQ = ['atos_1_3.json', 'atos_4_6.json'].map((n) => ({ p: path.join(raiz, 'dados', n) }));
ARQ.forEach((a) => { a.d = JSON.parse(fs.readFileSync(a.p, 'utf8')); });
const todas = [];
ARQ.forEach((a) => a.d.atos.forEach((ato) => ato.areas.forEach((ar) => todas.push({ ar, ato: ato.n }))));
const mud = [], novas = [];
for (const [id, v] of Object.entries(rel.obs).slice(0, 400)) {
  if (!/^[A-Za-z0-9_]{2,40}$/.test(id) || !Array.isArray(v)) continue;
  const nivel = Number.isInteger(v[0]) && v[0] > 0 && v[0] < 100 ? v[0] : null;
  const nome = typeof v[1] === 'string' && /^[\p{L}\p{N} '’.,-]{1,60}$/u.test(v[1].trim()) ? v[1].trim() : '';
  const k = id.toLowerCase();
  let alvo = todas.find((x) => (x.ar.id || '').toLowerCase() === k || (x.ar.ids_extra || []).some((e) => e.toLowerCase() === k));
  if (!alvo && nome) alvo = todas.find((x) => !x.ar.id && (sa(x.ar.en) === sa(nome) || sa(x.ar.pt) === sa(nome)));
  if (!alvo) { novas.push(id + (nome ? ' (' + nome + (nivel ? ', nível ' + nivel : '') + ')' : '')); continue; }
  const ar = alvo.ar, antes = JSON.stringify(ar);
  if (!ar.id) ar.id = id;
  const principal = ar.id.toLowerCase() === k;
  if (nivel && principal && ar.nivel !== nivel) ar.nivel = nivel;
  if (rel.idioma === 'pt' && nome && sa(nome) !== sa(ar.en)) ar.pt = nome;
  if (principal) delete ar.conferir;
  if (JSON.stringify(ar) !== antes) mud.push('Ato ' + alvo.ato + ': ' + ar.en + ' → ' + (ar.pt || '') + ' (nível ' + ar.nivel + ', ' + ar.id + ')');
}
ARQ.forEach((a) => fs.writeFileSync(a.p, JSON.stringify(a.d, null, 1)));
const linhas = [mud.length ? mud.length + ' área(s) corrigida(s):' : 'Nenhuma área precisou de correção.'];
mud.slice(0, 60).forEach((x) => linhas.push('- ' + x));
if (novas.length) { linhas.push('', 'Áreas que a rota ainda não tem (ficam para revisão, não entram sozinhas): ' + novas.length); novas.slice(0, 30).forEach((x) => linhas.push('- ' + x)); }
fs.writeFileSync(path.join(raiz, 'resumo_relatorio.txt'), linhas.join('\n'));
console.log('MUDOU=' + (mud.length ? 'sim' : 'nao'));
