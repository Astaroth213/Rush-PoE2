// Verificação automática antes de cada atualização chegar ao programa.
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
let erros = 0;
const falha = (m) => { erros++; console.log('ERRO: ' + m); };
const ok = (m) => console.log('ok: ' + m);
const html = fs.readFileSync(path.join(raiz, 'Rush_PoE2.html'), 'utf8');
if (!/<title>Rush PoE 2<\/title>/.test(html)) falha('título da página mudou');
const mv = (html.match(/<meta name="rush-version" content="([\d.]+)">/) || [])[1];
if (!mv) falha('página sem a versão');
[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m, i) => { try { new Function(m[1]); } catch (e) { falha('script ' + (i + 1) + ': ' + e.message); } });
const info = JSON.parse(fs.readFileSync(path.join(raiz, 'versao.json'), 'utf8'));
if (info.version !== mv) falha(`versao.json diz ${info.version}, a página diz ${mv}`); else ok('versão ' + mv);
const cp = fs.readFileSync(path.join(raiz, 'projeto', 'Rush_PoE2.html'), 'utf8');
if (cp !== html) falha('projeto/Rush_PoE2.html diferente da raiz (rode node ferramentas/montar.js)');
const d = JSON.parse((html.match(/\/\*DADOS\*\/([\s\S]*?)\/\*FIM\*\//) || [])[1] || 'null');
if (!d) falha('página sem dados');
else {
  const ns = d.atos.map((a) => a.n).join(',');
  if (ns !== '1,2,3,4,5,6') falha('atos na página: ' + ns + ' (esperado 1 a 6)'); else ok('6 atos');
  d.atos.forEach((a) => { if (!(a.areas || []).length) falha('ato ' + a.n + ' sem áreas'); (a.areas || []).forEach((ar) => { if (!ar.en && !ar.pt) falha('área sem nome no ato ' + a.n); }); });
  const ids = new Set(); d.recompensas.forEach((r) => { if (!r.id || ids.has(r.id)) falha('recompensa sem id ou repetida: ' + r.id); ids.add(r.id); });
  ok(d.recompensas.length + ' recompensas');
}
if (erros) { console.log(erros + ' erro(s)'); process.exit(1); }
console.log('Tudo certo.');
