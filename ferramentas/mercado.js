// Robô do Mercado do Rush PoE 2 — roda no GitHub, 1 vez por hora. Nunca no PC de quem usa o programa.
// Fonte: API pública oficial da GGG com o histórico da Casa de Câmbio (web.poecdn.com/api/currency-exchange/poe2/<hora>).
// Cada resposta é o resumo de 1 hora de negociações: volume e menor/maior cotação de cada par de moedas, por liga.
// Uso: node ferramentas/mercado.js <pasta-dos-dados>
const fs = require('fs'), path = require('path');
const PASTA = process.argv[2] || 'mercado-dados';
fs.mkdirSync(PASTA, { recursive: true });
const UA = 'Rush-PoE2-mercado/0.2 (+https://github.com/Astaroth213/Rush-PoE2; contato: issues do repositório)';
const EX = 'Metadata/Items/Currency/CurrencyAddModToRare';      // Orbe Exaltado (moeda base das contas)
const DIV = 'Metadata/Items/Currency/CurrencyModValues';        // Orbe Divino
const CAOS = 'Metadata/Items/Currency/CurrencyRerollRare';      // Orbe do Caos
const MAX_POR_RODADA = 40, HORAS_HIST = 14 * 24, BACKFILL = 96;
const ler = (n, p) => { try { return JSON.parse(fs.readFileSync(path.join(PASTA, n), 'utf8')); } catch { return p; } };
const gravar = (n, d) => fs.writeFileSync(path.join(PASTA, n), JSON.stringify(d));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function pegar(url) {
  for (let t = 0; t < 3; t++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (r.ok) return r.json();
    if (r.status === 429) { await esperar(((+r.headers.get('retry-after')) || 60) * 1000); continue; }
    throw new Error(url + ' -> HTTP ' + r.status);
  }
  throw new Error(url + ' -> sem resposta');
}
const ligaBoa = (l) => l && !/standard|early access|^hc |hardcore|ssf|\(PL\d+\)/i.test(l);

(async () => {
  const est = ler('estado.json', {});
  let hist = ler('historico.json', { liga: null, h: {} });
  if (hist.v !== 2) { hist = { v: 2, liga: null, h: {} }; delete est.proximo; }   // formato novo: preço = volume em Ex ÷ volume do item
  const agoraH = Math.floor(Date.now() / 3600000) * 3600;
  let id = est.proximo || (agoraH - BACKFILL * 3600);
  if (id < agoraH - HORAS_HIST * 3600) id = agoraH - BACKFILL * 3600;
  let feitas = 0;
  while (feitas < MAX_POR_RODADA) {
    const j = await pegar('https://web.poecdn.com/api/currency-exchange/poe2/' + id);
    feitas++;
    const mk = j.markets || [];
    // liga: a de desafio (não Standard/HC/privada) com mais pares negociados
    const cont = {}; mk.forEach((m) => { if (ligaBoa(m.league)) cont[m.league] = (cont[m.league] || 0) + 1; });
    const liga = Object.keys(cont).sort((a, b) => cont[b] - cont[a])[0] || hist.liga;
    if (liga && hist.liga && liga !== hist.liga && cont[liga] > 3 * (cont[hist.liga] || 0)) { hist.liga = liga; hist.h = {}; }   // liga nova começou
    if (!hist.liga) hist.liga = liga;
    const doLiga = mk.filter((m) => m.league === hist.liga);
    // preço de cada item em Exaltados nesta hora (média ponderada pelo volume dos pares com Exaltado, Divino e Caos)
    const par = (a, b) => doLiga.find((m) => m.market_pair && m.market_pair.includes(a) && m.market_pair.includes(b));
    const cot = (m, x, base) => { const lo = m.lowest_ratio || {}, hi = m.highest_ratio || {}; const v1 = lo[x] ? lo[base] / lo[x] : 0, v2 = hi[x] ? hi[base] / hi[x] : 0; const vs = [v1, v2].filter((v) => v > 0 && isFinite(v)); return vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0; };
    const md = par(DIV, EX), mc = par(CAOS, EX);
    const porVol = (m, x) => { const v = m && m.volume_traded || {}; return v[x] > 0 && v[EX] > 0 ? v[EX] / v[x] : 0; };
    const divEx = porVol(md, DIV) || (md ? cot(md, DIV, EX) : 0) || hist.divEx || 0, caosEx = porVol(mc, CAOS) || (mc ? cot(mc, CAOS, EX) : 0) || hist.caosEx || 0;
    if (divEx) hist.divEx = divEx; if (caosEx) hist.caosEx = caosEx;
    const soma = {};
    doLiga.forEach((m) => {
      const [a, b] = m.market_pair || [];
      [[a, b], [b, a]].forEach(([x, base]) => {
        const f = base === EX ? 1 : base === DIV ? divEx : base === CAOS ? caosEx : 0;
        if (!f || x === EX) return;
        // o volume da GGG é um total móvel das últimas horas; a divisão volume da moeda ÷ volume do item é o preço médio negociado
        const vb = ((m.volume_traded || {})[base] || 0) * f, vx = (m.volume_traded || {})[x] || 0;
        if (!(vb > 0) || !(vx > 0)) return;
        const s = soma[x] || (soma[x] = { v: 0, n: 0 });
        s.v += vb; s.n += vx;
      });
    });
    const hora = Math.floor(id / 3600);
    Object.entries(soma).forEach(([x, s]) => { const a = hist.h[x] || (hist.h[x] = []); if (!a.length || a[a.length - 1][0] < hora) a.push([hora, +(s.v / s.n).toPrecision(5), +s.v.toPrecision(4), s.n]); });
    const prox = j.next_change_id;
    if (!prox || prox <= id) { id = id; break; }        // chegou ao fim: a próxima hora ainda não existe
    id = prox;
    await esperar(1500);
  }
  Object.values(hist.h).forEach((a) => { while (a.length && a[0][0] < Math.floor(agoraH / 3600) - HORAS_HIST) a.shift(); });
  est.proximo = id; est.rodadas = (est.rodadas || 0) + 1; est.ultimaRodada = Date.now(); est.pedidos = feitas;
  // nomes dos itens (dados do jogo do RePoE, atualizados 1 vez por dia)
  let nomes = ler('nomes.json', null);
  if (!nomes || !nomes.quando || Date.now() - nomes.quando > 86400000) {
    try { const b = await pegar('https://repoe-fork.github.io/poe2/base_items.json'); const n = {}; Object.entries(b).forEach(([k, v]) => { if (v && v.name) n[k] = v.name; }); nomes = { quando: Date.now(), n }; } catch (e) { console.log('aviso nomes', e.message); nomes = nomes || { quando: 0, n: {} }; }
    gravar('nomes.json', nomes);
  }
  gravar('historico.json', hist);
  gravar('estado.json', est);
  require('./mercado_analise.js')(PASTA);
  console.log('ok', hist.liga, Object.keys(hist.h).length, 'itens,', feitas, 'pedidos, próximo', id);
})().catch((e) => { console.error(e); process.exit(1); });
