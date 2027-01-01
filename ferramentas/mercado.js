// Robô do Mercado do Rush PoE 2: roda no GitHub (1 vez por hora) e nunca no PC de quem usa o programa.
// Regras do poe.ninja: passar por um servidor próprio (este robô), respeitar o cache (ETag), User-Agent com contato, pouco volume.
// Uso: node ferramentas/mercado.js <pasta-dos-dados>
const fs = require('fs'), path = require('path');
const PASTA = process.argv[2] || 'mercado-dados';
fs.mkdirSync(PASTA, { recursive: true });
const UA = 'Rush-PoE2-mercado/0.1 (+https://github.com/Astaroth213/Rush-PoE2; contato: issues do repositório)';
const BASE = 'https://poe.ninja/poe2/api/economy';
const TIPOS_EXCHANGE = ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks'];
const TIPOS_STASH = ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueJewels', 'UniqueCharms', 'UniqueFlasks', 'UniqueTablets'];
const ler = (n, p) => { try { return JSON.parse(fs.readFileSync(path.join(PASTA, n), 'utf8')); } catch { return p; } };
const gravar = (n, d) => fs.writeFileSync(path.join(PASTA, n), JSON.stringify(d));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const estado = ler('estado.json', { etags: {}, cache: {} });

async function pegar(url) {
  const h = { 'User-Agent': UA, Accept: 'application/json' };
  if (estado.etags[url] && estado.cache[url]) h['If-None-Match'] = estado.etags[url];
  const r = await fetch(url, { headers: h });
  if (r.status === 304) return estado.cache[url];
  if (!r.ok) throw new Error(url + ' -> HTTP ' + r.status);
  const j = await r.json();
  if (r.headers.get('etag')) estado.etags[url] = r.headers.get('etag');
  estado.cache[url] = j;
  return j;
}

(async () => {
  const ligas = await pegar(BASE + '/leagues');
  const lista = Array.isArray(ligas) ? ligas : (ligas.leagues || ligas.items || []);
  const liga = lista[0] || {};
  const ligaId = liga.id || liga.name || liga.value || liga;
  const itens = {};
  let core = null;
  for (const t of TIPOS_EXCHANGE) {
    try {
      const j = await pegar(`${BASE}/exchange/current/overview?league=${encodeURIComponent(ligaId)}&type=${t}`);
      if (t === 'Currency') core = j.core || null;
      const nomes = {}; ((j.core && j.core.items) || j.items || []).forEach((it) => { if (it && it.id) nomes[it.id] = it.name || it.id; });
      (j.lines || []).forEach((l) => { if (!l || l.primaryValue == null) return; itens['x:' + l.id] = { n: nomes[l.id] || l.name || l.id, c: t, p: +l.primaryValue, v: +(l.volumePrimaryValue || 0), sp: l.sparkline || null }; });
    } catch (e) { console.log('aviso', t, e.message); }
    await esperar(1500);
  }
  for (const t of TIPOS_STASH) {
    try {
      const j = await pegar(`${BASE}/stash/current/item/overview?league=${encodeURIComponent(ligaId)}&type=${t}`);
      (j.lines || []).forEach((l) => { if (!l || l.primaryValue == null || l.corrupted) return; const k = 's:' + (l.detailsId || l.id); itens[k] = { n: l.name + (l.variant ? ' (' + l.variant + ')' : ''), b: l.baseType || '', c: t, p: +l.primaryValue, v: +(l.listingCount || 0), sp: l.sparkLine || null }; });
    } catch (e) { console.log('aviso', t, e.message); }
    await esperar(1500);
  }
  const agora = Date.now(), hora = Math.floor(agora / 3600000);
  // histórico: 1 ponto por hora por item, últimos 14 dias
  const hist = ler('historico.json', { liga: ligaId, h: {} });
  if (hist.liga !== ligaId) { hist.liga = ligaId; hist.h = {}; }
  Object.entries(itens).forEach(([k, it]) => {
    const a = hist.h[k] || (hist.h[k] = []);
    if (!a.length || a[a.length - 1][0] !== hora) a.push([hora, +it.p.toPrecision(5), Math.round(it.v)]);
    while (a.length && a[0][0] < hora - 336) a.shift();
  });
  Object.keys(hist.h).forEach((k) => { if (!itens[k] && hist.h[k].length && hist.h[k][hist.h[k].length - 1][0] < hora - 72) delete hist.h[k]; });
  gravar('historico.json', hist);
  gravar('atual.json', { gerado: agora, liga: ligaId, core: core ? { primary: core.primary, secondary: core.secondary, rates: core.rates } : null, itens });
  // o cache completo das respostas não vai para o repositório (só as ETags e o necessário para o 304)
  gravar('estado.json', estado);
  require('./mercado_analise.js')(PASTA);
  console.log('ok', ligaId, Object.keys(itens).length, 'itens');
})().catch((e) => { console.error(e); process.exit(1); });
