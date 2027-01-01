// Robô do Mercado do Rush PoE 2 — roda no GitHub, 1 vez por hora. Nunca no PC de quem usa o programa.
// Fonte: API pública oficial da GGG com o histórico da Casa de Câmbio (web.poecdn.com/api/currency-exchange/poe2/<hora>).
// Cada resposta é o resumo de 1 hora de negociações: volume e menor/maior cotação de cada par de moedas, por liga.
// Uso: node ferramentas/mercado.js <pasta-dos-dados>
const fs = require('fs'), path = require('path');
const PASTA = process.argv[2] || 'mercado-dados';
fs.mkdirSync(PASTA, { recursive: true });
const UA = 'Rush-PoE2-mercado/0.3 (+https://github.com/Astaroth213/Rush-PoE2; contato: issues do repositório)';
const EX = 'Metadata/Items/Currency/CurrencyAddModToRare';      // Orbe Exaltado (moeda base das contas)
const DIV = 'Metadata/Items/Currency/CurrencyModValues';        // Orbe Divino
const CAOS = 'Metadata/Items/Currency/CurrencyRerollRare';      // Orbe do Caos
const HORAS_HIST = 14 * 24;          // guarda 14 dias
const ALVO_PASSADO = 7 * 24;         // quer pelo menos 7 dias para a análise ficar boa
const NORMAL = 30, ATRASADO = 150;   // pedidos por rodada: normal / quando está atrasado ou completando o passado
const PAUSA = 1200;                  // ms entre pedidos (educado com o servidor da GGG)
const ler = (n, p) => { try { return JSON.parse(fs.readFileSync(path.join(PASTA, n), 'utf8')); } catch { return p; } };
const gravar = (n, d) => fs.writeFileSync(path.join(PASTA, n), JSON.stringify(d));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function pegar(url) {
  for (let t = 0; t < 3; t++) {
    let r;
    try { r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } }); } catch (e) { await esperar(5000); continue; }
    if (r.ok) return r.json();
    if (r.status === 404) return null;
    if (r.status === 429) { await esperar(((+r.headers.get('retry-after')) || 60) * 1000); continue; }
    if (r.status >= 500) { await esperar(5000); continue; }
    throw new Error(url + ' -> HTTP ' + r.status);
  }
  throw new Error(url + ' -> sem resposta');
}
const ligaBoa = (l) => l && !/standard|early access|^hc |hardcore|ssf|\(PL\d+\)/i.test(l);
const sig = (x, n = 5) => +Number(x).toPrecision(n);

// lê uma resposta de 1 hora e devolve { liga, pontos: { id: [preçoEx, volumeEx, unidades, faixa%] }, divEx, caosEx }
function lerHora(j, ligaAtual, divAnt, caosAnt) {
  const mk = j.markets || [];
  const cont = {}; mk.forEach((m) => { if (ligaBoa(m.league)) cont[m.league] = (cont[m.league] || 0) + 1; });
  const liga = Object.keys(cont).sort((a, b) => cont[b] - cont[a])[0] || ligaAtual;
  const doLiga = mk.filter((m) => m.league === (ligaAtual && cont[ligaAtual] ? ligaAtual : liga));
  const par = (a, b) => doLiga.find((m) => m.market_pair && m.market_pair.includes(a) && m.market_pair.includes(b));
  // cotação pelo menor e pelo maior preço da hora (preço de x na moeda base)
  const faixa = (m, x, base) => { const lo = m.lowest_ratio || {}, hi = m.highest_ratio || {}; const v1 = lo[x] ? lo[base] / lo[x] : 0, v2 = hi[x] ? hi[base] / hi[x] : 0; return [v1, v2].filter((v) => v > 0 && isFinite(v)); };
  const porVol = (m, x) => { const v = (m && m.volume_traded) || {}; return v[x] > 0 && v[EX] > 0 ? v[EX] / v[x] : 0; };
  const md = par(DIV, EX), mc = par(CAOS, EX);
  const med = (vs) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0);
  const divEx = porVol(md, DIV) || (md ? med(faixa(md, DIV, EX)) : 0) || divAnt || 0;
  const caosEx = porVol(mc, CAOS) || (mc ? med(faixa(mc, CAOS, EX)) : 0) || caosAnt || 0;
  const soma = {};
  doLiga.forEach((m) => {
    const [a, b] = m.market_pair || [];
    [[a, b], [b, a]].forEach(([x, base]) => {
      const f = base === EX ? 1 : base === DIV ? divEx : base === CAOS ? caosEx : 0;
      if (!f || x === EX) return;
      // o volume da GGG é um total móvel: volume da moeda ÷ volume do item = preço médio realmente negociado
      const vb = ((m.volume_traded || {})[base] || 0) * f, vx = (m.volume_traded || {})[x] || 0;
      if (!(vb > 0) || !(vx > 0)) return;
      const s = soma[x] || (soma[x] = { v: 0, n: 0, fx: [], pv: 0 });
      s.v += vb; s.n += vx;
      // faixa entre a menor e a maior cotação da hora, do par com mais volume (vira o custo de comprar e vender)
      const fs2 = faixa(m, x, base);
      if (fs2.length === 2 && vb > s.pv) { const lo = Math.min(...fs2), hi = Math.max(...fs2); s.fx = [(hi - lo) / ((hi + lo) / 2) * 100]; s.pv = vb; }
    });
  });
  const pontos = {};
  Object.entries(soma).forEach(([x, s]) => { pontos[x] = [sig(s.v / s.n), sig(s.v, 4), s.n, s.fx.length ? Math.round(Math.min(200, s.fx[0]) * 10) / 10 : null]; });
  if (divEx && !pontos[DIV]) pontos[DIV] = [sig(divEx), 0, 0, null];
  return { liga, cont, pontos, divEx, caosEx };
}

// coloca o ponto da hora no lugar certo (a busca do passado chega fora de ordem)
function inserir(a, p) {
  if (!a.length || a[a.length - 1][0] < p[0]) { a.push(p); return; }
  let i = a.length - 1; while (i >= 0 && a[i][0] > p[0]) i--;
  if (i >= 0 && a[i][0] === p[0]) return;
  a.splice(i + 1, 0, p);
}
// mais de 7 dias atrás: guarda 1 ponto a cada 3 horas (o histórico não cresce à toa)
function compactar(a, limite) {
  const out = []; let ultB = null;
  a.forEach((p) => { if (p[0] >= limite) { out.push(p); return; } const b = Math.floor(p[0] / 3); if (b !== ultB) { out.push(p); ultB = b; } });
  return out;
}

(async () => {
  const inicio = Date.now();
  const est = ler('estado.json', {});
  let hist = ler('historico.json', { liga: null, h: {} });
  if (hist.v !== 2 && hist.v !== 3) { hist = { v: 3, liga: null, h: {} }; delete est.proximo; delete est.passado; }
  hist.v = 3;
  const agoraH = Math.floor(Date.now() / 3600000) * 3600;
  let id = est.proximo || (agoraH - 48 * 3600);
  if (id < agoraH - HORAS_HIST * 3600) id = agoraH - 48 * 3600;
  const atrasado = agoraH - id > 3 * 3600;
  let limite = atrasado ? ATRASADO : NORMAL, feitas = 0, novas = 0, passado = 0;
  const gravarHora = (hora, r) => {
    Object.entries(r.pontos).forEach(([x, v]) => inserir(hist.h[x] || (hist.h[x] = []), [hora, ...v]));
  };
  // 1) para a frente, até a hora mais nova que a GGG já publicou
  while (feitas < limite) {
    const j = await pegar('https://web.poecdn.com/api/currency-exchange/poe2/' + id);
    feitas++;
    if (!j) break;
    const r = lerHora(j, hist.liga, hist.divEx, hist.caosEx);
    if (r.liga && hist.liga && r.liga !== hist.liga && r.cont[r.liga] > 3 * (r.cont[hist.liga] || 0)) { hist.liga = r.liga; hist.h = {}; est.passado = null; }   // liga nova começou
    if (!hist.liga) hist.liga = r.liga;
    if (r.divEx) hist.divEx = r.divEx; if (r.caosEx) hist.caosEx = r.caosEx;
    gravarHora(Math.floor(id / 3600), r); novas++;
    const prox = j.next_change_id;
    if (!prox || prox <= id) break;        // chegou ao fim: a próxima hora ainda não existe
    id = prox;
    await esperar(PAUSA);
  }
  const alcancando = agoraH - id > 3 * 3600;
  // 2) com o presente em dia e pedidos sobrando, completa o passado até ter 7 dias
  if (!alcancando) {
    const primeira = Math.min(...Object.values(hist.h).map((a) => (a.length ? a[0][0] : Infinity)));
    let h = Math.min(est.passado || Infinity, isFinite(primeira) ? primeira : Math.floor(agoraH / 3600)) - 1;
    const meta = Math.floor(agoraH / 3600) - ALVO_PASSADO;
    limite = Math.max(limite, ATRASADO);
    while (h >= meta && feitas < limite) {
      const j = await pegar('https://web.poecdn.com/api/currency-exchange/poe2/' + h * 3600);
      feitas++;
      if (j) { const r = lerHora(j, hist.liga, hist.divEx, hist.caosEx); if (hist.liga && r.cont[hist.liga]) { gravarHora(h, r); passado++; } }
      est.passado = h; h--;
      await esperar(PAUSA);
    }
  }
  // nada novo e publicado há pouco: não publica de novo (o robô roda várias vezes por hora porque o GitHub às vezes pula horários)
  if (!novas && !passado && est.ultimaPublicacao && Date.now() - est.ultimaPublicacao < 50 * 60000) {
    fs.writeFileSync(path.join(PASTA, '.pular'), '1');
    console.log('sem hora nova da GGG; última publicação há', Math.round((Date.now() - est.ultimaPublicacao) / 60000), 'min — nada a publicar');
    return;
  }
  est.ultimaPublicacao = Date.now();
  const hAgora = Math.floor(agoraH / 3600);
  Object.keys(hist.h).forEach((k) => { let a = hist.h[k].filter((p) => p[0] >= hAgora - HORAS_HIST); a = compactar(a, hAgora - ALVO_PASSADO); if (a.length) hist.h[k] = a; else delete hist.h[k]; });
  est.proximo = id; est.rodadas = (est.rodadas || 0) + 1; est.ultimaRodada = Date.now(); est.pedidos = feitas; est.alcancando = alcancando;
  // nomes dos itens (dados do jogo do RePoE, atualizados 1 vez por dia)
  let nomes = ler('nomes.json', null);
  if (!nomes || !nomes.quando || Date.now() - nomes.quando > 86400000) {
    try { const b = await pegar('https://repoe-fork.github.io/poe2/base_items.json'); const n = {}; Object.entries(b || {}).forEach(([k, v]) => { if (v && v.name) n[k] = v.name; }); if (Object.keys(n).length) nomes = { quando: Date.now(), n }; } catch (e) { console.log('aviso nomes', e.message); }
    nomes = nomes || { quando: 0, n: {} };
    gravar('nomes.json', nomes);
  }
  gravar('historico.json', hist);
  gravar('estado.json', est);
  require('./mercado_analise.js')(PASTA, { ultimaRodada: est.ultimaRodada, rodadas: est.rodadas, pedidos: feitas, alcancando });
  console.log('ok', hist.liga, Object.keys(hist.h).length, 'itens,', feitas, 'pedidos (', novas, 'novas,', passado, 'do passado ), próximo', id, alcancando ? '(ainda alcançando)' : '', Math.round((Date.now() - inicio) / 1000) + 's');
})().catch((e) => { console.error(e); process.exit(1); });
