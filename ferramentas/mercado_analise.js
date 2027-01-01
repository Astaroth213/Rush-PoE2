// Assistente de trade do Rush PoE 2 (v4): olha TODOS os itens da Casa de Câmbio e monta o ranking do que vale comprar agora
// e do que está caro. Não é previsão garantida: é leitura de tendência com regras simples, testadas no passado de forma realista.
//  - preços suavizados (mediana de 3 horas, só com horas passadas) para o ruído de hora em hora não virar "desconto"
//  - o robô testa algumas versões da regra e usa a que ganhou no começo do período E também no final (fora da amostra)
//  - placar realista: compra pelo preço das 2 horas seguintes, alvo e limite contados da entrada, saída pelo preço suavizado
//  - confiança de cada sugestão calculada só com sugestões que já tinham terminado antes dela
//  - placar ao vivo: as sugestões publicadas de verdade são guardadas e conferidas depois
//  - pausa automática quando o mercado muda de uma vez (patch, evento)
const fs = require('fs'), path = require('path');
const EX = 'Metadata/Items/Currency/CurrencyAddModToRare', DIV = 'Metadata/Items/Currency/CurrencyModValues';
const curto = (id) => id.replace(/^Metadata\/Items\//, '');

const CATS = ['Moedas', 'Essências', 'Presságios', 'Runas e núcleos', 'Ídolos', 'Gemas', 'Fragmentos e liga'];
function categoria(id) {
  const x = id.toLowerCase();
  if (/\/gems?\//.test(x)) return 'Gemas';
  if (/\/currency\/omen/.test(x)) return 'Presságios';
  if (/essence/.test(x)) return 'Essências';
  if (/\/soulcores\/(talisman|idol)/.test(x)) return 'Ídolos';
  if (/\/soulcores\//.test(x)) return 'Runas e núcleos';
  if (/\/(mapfragments|pinnacle|expedition|ultimatum|breach|delirium|ritual|sanctum)\/|\/currency\/(breach|ritual|abyss|expedition|conquerors\/|distilled|endgamedistilled|currencyverisium|currencyincursion|abyssalbench|currencyarcaneflux|currencybreach|currencyaffliction|strongbox)|splinter|fragment/.test(x)) return 'Fragmentos e liga';
  return 'Moedas';
}
const PORQUES = ['negocia em poucas horas do dia', 'preço instável demais', 'volume baixo para revender', 'dados com ruído (o preço salta de uma hora para outra)',
  'preço perto da média', 'ainda em queda forte', 'ainda caindo nas últimas horas', 'barato só em Exaltados (o Exaltado mudou de valor)',
  'queda grande demais (pode ser erro de dado ou colapso)', 'acima da média', 'ganho pequeno perto do custo e do ruído'];
const nomeDoId = (id) => id.split('/').pop().replace(/^Currency/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
function tendencia(pts) {   // regressão do log do preço: % por dia
  if (pts.length < 3) return 0;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => Math.log(p[1]));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0; xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  return den ? (Math.exp((num / den) * 24) - 1) * 100 : 0;
}
const mediana = (xs) => { const o = xs.filter((v) => v != null && isFinite(v)).sort((a, b) => a - b); const n = o.length; return n ? (n % 2 ? o[(n - 1) / 2] : (o[n / 2 - 1] + o[n / 2]) / 2) : 0; };
const quantil = (xs, q) => { const o = xs.slice().sort((a, b) => a - b); return o.length ? o[Math.min(o.length - 1, Math.floor(q * o.length))] : null; };
const medP = (pts) => mediana(pts.map((p) => p[1]));
const r2 = (x) => Math.round(x * 100) / 100;
const sig = (x) => +Number(x).toPrecision(4);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function mapaDiv(hist) {
  const m = new Map(); (hist.h[DIV] || []).forEach((p) => m.set(p[0], p[1]));
  const horas = [...m.keys()].sort((a, b) => a - b);
  return (h) => { if (m.has(h)) return m.get(h); let lo = 0, hi = horas.length - 1, r = null; while (lo <= hi) { const k = (lo + hi) >> 1; if (horas[k] <= h) { r = horas[k]; lo = k + 1; } else hi = k - 1; } return r != null ? m.get(r) : (hist.divEx || 0); };
}
// série suavizada: mediana do ponto e dos 2 anteriores (só passado, sem espiar o futuro)
function suavizar(a) { return a.map((p, k) => [p[0], mediana(a.slice(Math.max(0, k - 2), k + 1).map((q) => q[1]))]); }

// ---------- características de cada item "como se fosse" a hora agora ----------
function caracteristicas(base, agora, divEm) {
  const itens = [];
  base.forEach((b) => {
    const { id, a, sm } = b;
    let fim = a.length; while (fim > 0 && a[fim - 1][0] > agora) fim--;
    let ini = fim; while (ini > 0 && a[ini - 1][0] > agora - 168) ini--;
    if (fim - ini < 12) return;
    const ult = a.slice(ini, fim), us = sm.slice(ini, fim);
    if (ult[ult.length - 1][0] <= agora - 6) return;               // não negociou nas últimas horas
    const d3 = ult.filter((p) => p[0] > agora - 3), d24 = ult.filter((p) => p[0] > agora - 24);
    const preco = d3.length >= 2 ? medP(d3) : us[us.length - 1][1];   // preço de agora: últimas 1 a 3 horas
    const media7 = medP(ult), media24 = medP(d24.length ? d24 : ult);
    const bv = d24.length ? d24 : ult;
    const volDia = mediana(bv.map((p) => p[2] || 0)), unid = mediana(bv.map((p) => p[3] || 0));
    const ruido = mediana(ult.map((p, k) => Math.abs(p[1] / us[k][1] - 1) * 100));
    const ret = []; for (let i = 1; i < us.length; i++) ret.push(clamp(Math.log(us[i][1] / us[i - 1][1]), -0.7, 0.7));
    const m = ret.reduce((s, r) => s + r, 0) / Math.max(1, ret.length);
    const volat = Math.sqrt(ret.reduce((s, r) => s + (r - m) ** 2, 0) / Math.max(1, ret.length)) * 100;
    const s6 = us.filter((p) => p[0] > agora - 6), s24 = us.filter((p) => p[0] > agora - 24), s72 = us.filter((p) => p[0] > agora - 72);
    const t6 = tendencia(s6.length >= 3 ? s6 : us.slice(-4)), t24 = tendencia(s24), t72 = tendencia(s72);
    const desconto = (media7 - preco) / media7 * 100;
    const fx = bv.map((p) => p[4]).filter((v) => v != null);
    const proxy = clamp(volat * 0.8, 2, 15);
    const spread = fx.length >= 3 ? clamp(Math.min(mediana(fx) * 0.5, proxy + 1), 1, 15) : proxy;
    let dDiv = null;
    if (divEm) { const pv = (ps) => mediana(ps.map((p) => { const d = divEm(p[0]); return d ? p[1] / d : null; })); const a7 = pv(ult), ag = pv(d3.length >= 2 ? d3 : us.slice(-1)); if (a7 && ag) dDiv = (a7 - ag) / a7 * 100; }
    itens.push({ id, a, n: b.n, c: b.c, ult, preco, media7, media24, volDia, unid, horasComTroca: d24.length, ruido, volat, t6, t24, t72, desconto, dDiv, spread, dias: (agora - ult[0][0]) / 24 });
  });
  return itens;
}

// ---------- regras (parametrizadas para o teste escolher a melhor versão) ----------
const COMBOS = []; [6, 8, 10].forEach((d) => [0.6, 1].forEach((k) => [1.5, 2.5].forEach((s) => COMBOS.push({ desconto: d, alvoK: k, stopK: s }))));
const RUIDO_MAX = 8;
const grupo = (i) => (i.volat < 8 ? 'calmo' : i.volat < 15 ? 'medio' : 'agitado') + '|' + (i.volDia < 1000 ? 'pouco' : i.volDia < 5000 ? 'bom' : 'muito');
function aplicarRegras(itens, P, marcar) {
  const compras = [], vendas = [];
  itens.forEach((i) => {
    const liq = i.horasComTroca >= 16 && i.volDia >= 200 && i.unid >= 20 && i.volat < 25;
    const ruidoso = i.ruido > RUIDO_MAX;
    let pq = -1, sinal = '';
    if (!liq) pq = i.horasComTroca < 16 ? 0 : i.volat >= 25 ? 1 : 2;
    else if (ruidoso) pq = 3;
    else {
      const ref = Math.max(i.media24, i.media7 * 0.97);
      const alvo = i.preco + (ref - i.preco) * P.alvoK;
      const alvoPct = (alvo / i.preco - 1) * 100, ganho = alvoPct - i.spread;
      const minimo = Math.max(4, 1.5 * i.spread, i.ruido);          // ganho precisa passar do custo e do ruído normal do item
      const faca = i.t72 < -8, divOk = i.dDiv == null || i.dDiv >= 3;
      if (i.desconto >= P.desconto && i.desconto <= 45 && ganho >= minimo && i.t6 > -3 && !faca && divOk) {
        const stopPct = Math.max(5, i.volat * P.stopK);
        const nota = ganho * 1.2 + Math.min(20, Math.log10(i.volDia + 1) * 6) + (i.t6 > 0 ? 6 : 0) - Math.max(0, i.volat - 6) * 1.5 - (i.dias < 3 ? 8 : 0) - i.ruido;
        const conf = i.dias >= 4 && i.volDia >= 5000 && i.volat < 8 ? 'alta' : i.dias >= 2 && i.volDia >= 1000 && i.volat < 15 ? 'média' : 'baixa';
        sinal = 'c';
        compras.push({ i, alvoPct, stopPct, ganho, nota, conf, alvo, stop: i.preco * (1 - stopPct / 100) });
      } else pq = i.desconto < P.desconto && i.desconto > -10 ? 4 : faca ? 5 : i.t6 <= -3 ? 6 : !divOk ? 7 : i.desconto > 45 ? 8 : i.desconto <= -10 ? 9 : 10;
      const premio = -i.desconto;
      if (premio >= 15 && premio <= 150 && i.t6 <= 0) { sinal = sinal || 'v'; vendas.push({ i, premio, nota: premio + Math.log10(i.volDia + 1) * 4 - i.ruido }); }
    }
    if (marcar) { i.liq = liq; i.pq = pq; i.sinal = sinal; i.ruidoso = ruidoso; }
  });
  compras.sort((a, b) => b.nota - a.nota); vendas.sort((a, b) => b.nota - a.nota);
  return { compras, vendas };
}

// ---------- conferência realista do que aconteceu depois ----------
function conferirCompra(a, h, alvoPct, stopPct, custo, agora) {
  const k0 = a.findIndex((q) => q[0] > h); if (k0 < 0) return null;
  const fut = []; for (let k = k0; k < a.length && a[k][0] <= h + 75; k++) fut.push(a[k]);
  if (fut.length < 2) return null;
  const p = mediana(fut.slice(0, 2).map((q) => q[1]));               // compra nas 2 horas seguintes
  const alvoR = p * (1 + alvoPct / 100), stopR = p * (1 - stopPct / 100);
  let res = 'aberto', v = 0, hFim = null;
  for (let k = 2; k < fut.length; k++) {
    if (fut[k][0] > h + 72) break;
    const m3 = mediana(fut.slice(k - 2, k + 1).map((q) => q[1]));    // saída pelo preço suavizado de 3 horas
    v = (m3 / p - 1) * 100 - custo;
    if (m3 >= alvoR) { res = 'alvo'; hFim = fut[k][0]; break; }
    if (m3 <= stopR) { res = 'limite'; hFim = fut[k][0]; break; }
  }
  if (res === 'aberto' && agora >= h + 72) { res = 'expirou'; hFim = h + 72; }
  return { p, res, v: r2(v), hFim };
}
function conferirVenda(a, h, agora) {
  if (agora < h + 48) return null;
  const fut = a.filter((q) => q[0] > h && q[0] <= h + 48); if (fut.length < 4) return null;
  const p = mediana(fut.slice(0, 2).map((q) => q[1])), fim = mediana(fut.filter((q) => q[0] > h + 36).map((q) => q[1]));
  if (!p || !fim) return null;
  return (p / fim - 1) * 100;                                        // positivo = o preço caiu depois (vender foi bom)
}
const resumo = (lista) => {
  const f = lista.filter((r) => r.res !== 'aberto'), v = f.map((r) => r.var);
  return { total: lista.length, acertos: f.filter((r) => r.res === 'alvo').length, erros: f.filter((r) => r.res === 'limite').length, expirados: f.filter((r) => r.res === 'expirou').length, abertos: lista.length - f.length,
    taxa: f.length ? Math.round(f.filter((r) => r.res === 'alvo').length / f.length * 100) : null, ganhoMedio: f.length ? r2(v.reduce((s, x) => s + x, 0) / f.length) : null,
    mediana: f.length ? r2(mediana(v)) : null, p10: f.length ? r2(quantil(v, 0.1)) : null, p90: f.length ? r2(quantil(v, 0.9)) : null };
};
function confPorGrupo(g) {
  if (!g || g.n < 15) return null;
  const taxa = g.ac / g.n * 100, media = g.soma / g.n;
  return taxa >= 65 && media > 1 ? 'alta' : taxa >= 50 && media > 0 ? 'média' : 'baixa';
}

// ---------- teste no passado de todas as versões da regra ----------
function testarPassado(base, agora, divEm) {
  const primeira = Math.min(...base.map((b) => (b.a.length ? b.a[0][0] : Infinity)));
  const porCombo = COMBOS.map(() => []), ultima = COMBOS.map(() => ({})), vendas = [], ultV = {};
  for (let h = primeira + 24; h <= agora - 2; h += 2) {
    const itens = caracteristicas(base, h, divEm);
    COMBOS.forEach((P, ci) => {
      const { compras, vendas: vs } = aplicarRegras(itens, P, false);
      compras.slice(0, 25).forEach((c) => {
        const id = c.i.id; if (ultima[ci][id] != null && h - ultima[ci][id] < 24) return; ultima[ci][id] = h;
        const r = conferirCompra(c.i.a, h, c.alvoPct, c.stopPct, c.i.spread, agora); if (!r) return;
        porCombo[ci].push({ n: c.i.n, h, hFim: r.hFim, p: sig(r.p), alvo: sig(r.p * (1 + c.alvoPct / 100)), stop: sig(r.p * (1 - c.stopPct / 100)), confRegra: c.conf, g: grupo(c.i), res: r.res, var: r.v });
      });
      if (ci === 0) vs.slice(0, 20).forEach((x) => { const id = x.i.id; if (ultV[id] != null && h - ultV[id] < 24) return; ultV[id] = h; const v = conferirVenda(x.i.a, h, agora); if (v != null) vendas.push(v); });
    });
  }
  // escolhe a versão da regra: melhor ganho nos 2/3 mais antigos E positiva no 1/3 mais recente (fora da amostra)
  const corte = primeira + 24 + (agora - primeira - 24) * 2 / 3;
  const av = (lista) => { const f = lista.filter((r) => r.res !== 'aberto'); return { n: f.length, g: f.length ? f.reduce((s, r) => s + r.var, 0) / f.length : -Infinity, t: f.length ? f.filter((r) => r.res === 'alvo').length / f.length * 100 : 0 }; };
  let escolha = -1, melhor = -Infinity, reserva = 0, melhorTr = -Infinity;
  COMBOS.forEach((P, ci) => {
    const tr = av(porCombo[ci].filter((r) => r.h < corte)), te = av(porCombo[ci].filter((r) => r.h >= corte));
    if (tr.n >= 20 && tr.g > melhorTr) { melhorTr = tr.g; reserva = ci; }
    if (tr.n >= 20 && te.n >= 8 && te.g > 0 && tr.g > melhor) { melhor = tr.g; escolha = ci; }
  });
  const aprovada = escolha >= 0;                    // nenhuma versão ganhou também no período recente: usa a melhor do começo, mas avisa
  if (!aprovada) escolha = reserva;
  const recs = porCombo[escolha];
  const teste = av(recs.filter((r) => r.h >= corte));
  // confiança "fora da amostra": cada sugestão usa só o placar das que terminaram antes dela
  const acum = {};
  const fins = recs.filter((r) => r.hFim != null).sort((x, y) => x.hFim - y.hFim);
  let j = 0;
  recs.forEach((r) => {
    while (j < fins.length && fins[j].hFim < r.h) { const f = fins[j++]; const g = acum[f.g] || (acum[f.g] = { n: 0, ac: 0, soma: 0 }); g.n++; if (f.res === 'alvo') g.ac++; g.soma += f.var; }
    r.conf = confPorGrupo(acum[r.g]) || r.confRegra;
  });
  const grupos = {}; recs.filter((r) => r.res !== 'aberto').forEach((r) => { const g = grupos[r.g] || (grupos[r.g] = { n: 0, ac: 0, soma: 0 }); g.n++; if (r.res === 'alvo') g.ac++; g.soma += r.var; });
  const porConf = {}; ['alta', 'média', 'baixa'].forEach((k) => { const s = resumo(recs.filter((r) => r.conf === k)); porConf[k] = { total: s.total, acertos: s.acertos, taxa: s.taxa, ganhoMedio: s.ganhoMedio }; });
  const geral = resumo(recs);
  const vPos = vendas.filter((v) => v > 0).length;
  return {
    P: COMBOS[escolha], aprovada, teste: { ganho: isFinite(teste.g) ? r2(teste.g) : null, taxa: Math.round(teste.t), n: teste.n }, grupos,
    placar: { horas: Math.max(0, agora - primeira - 24), ...geral, porConf,
      grupos: Object.fromEntries(Object.entries(grupos).map(([k, g]) => [k, { n: g.n, taxa: Math.round(g.ac / g.n * 100), media: r2(g.soma / g.n) }])),
      aviso: geral.total - geral.abertos >= 30 && (geral.ganhoMedio < 0 || geral.mediana < 0) ? 'No teste realista do passado as regras não estão dando lucro: use a lista só como informação, não como sinal de compra.' : null,
      vendas: { total: vendas.length, certas: vPos, taxa: vendas.length ? Math.round(vPos / vendas.length * 100) : null, media: vendas.length ? r2(vendas.reduce((s, v) => s + v, 0) / vendas.length) : null },
      recentes: recs.slice(-20).reverse().map((r) => ({ n: r.n, h: r.h * 3600000, p: r.p, alvo: r.alvo, stop: r.stop, conf: r.conf, res: r.res, var: r.var })) }
  };
}

// ---------- mercado mudou de uma vez? (patch, evento, moeda nova) ----------
function choque(itens, agora) {
  const liq = itens.filter((i) => i.liq && !i.ruidoso);
  if (liq.length < 40) return null;
  const mov = liq.map((i) => { const antes = i.ult.filter((p) => p[0] > agora - 30 && p[0] <= agora - 6); return antes.length >= 6 ? Math.abs(Math.log(i.preco / medP(antes))) * 100 : null; }).filter((v) => v != null);
  const fortes = mov.filter((v) => v > 15).length / Math.max(1, mov.length);
  const vol = (de, ate) => liq.reduce((s, i) => s + mediana(i.ult.filter((p) => p[0] > agora - de && p[0] <= agora - ate).map((p) => p[2] || 0)), 0);
  const vAgora = vol(3, 0), vAntes = vol(96, 24), razao = vAntes ? vAgora / vAntes : 1;
  if (fortes > 0.35) return `${Math.round(fortes * 100)}% dos itens mudaram mais de 15% em poucas horas`;
  if (razao > 3) return `o volume negociado subiu ${r2(razao)}x de repente`;
  if (razao < 0.3) return 'o volume negociado despencou de repente';
  return null;
}

// perfil do dia: para cada hora (UTC), quanto o preço costuma ficar acima ou abaixo da mediana das 24 h em volta
function perfilHora(pts) {
  const g = Array.from({ length: 24 }, () => []);
  let lo = 0, hi = 0;
  pts.forEach((p) => {
    while (lo < pts.length && pts[lo][0] < p[0] - 12) lo++;
    while (hi < pts.length && pts[hi][0] <= p[0] + 12) hi++;
    const m = mediana(pts.slice(lo, hi).map((q) => q[1])); if (m) g[p[0] % 24].push(p[1] / m);
  });
  return g.some((x) => x.length < 2) ? null : g.map(mediana);
}
// padrão de horário, conferido fora da amostra: as horas barata/cara achadas na 1ª metade dos dias têm que continuar valendo na 2ª metade
function padraoHora(a, agora) {
  const pts = a.filter((p) => p[0] > agora - 14 * 24);
  if (pts.length < 150 || (agora - pts[0][0]) < 7 * 24 - 2) return null;
  const todo = perfilHora(pts); if (!todo) return null;
  const meio = pts[0][0] + (agora - pts[0][0]) / 2;
  const A = perfilHora(pts.filter((p) => p[0] < meio)), B = perfilHora(pts.filter((p) => p[0] >= meio));
  const mn = Math.min(...todo), mx = Math.max(...todo), amp = (mx - mn) * 100;
  let teste = null;
  if (A && B) { const hb = A.indexOf(Math.min(...A)), hc = A.indexOf(Math.max(...A)); teste = (B[hc] / B[hb] - 1) * 100; }
  const validado = teste != null && teste >= 2 && amp >= 3;
  return { barata: todo.indexOf(mn), cara: todo.indexOf(mx), amp: r2(amp), teste: teste == null ? null : r2(teste), validado };
}

// o mercado todo está subindo ou caindo em Exaltados? (mediana dos itens com bom volume)
function indiceMercado(itens, agora, divEm) {
  const liq = itens.filter((i) => i.liq && !i.ruidoso);
  if (liq.length < 30) return null;
  const mud = (horas) => {
    const xs = liq.map((i) => { const antes = i.ult.filter((p) => p[0] > agora - horas - 3 && p[0] <= agora - horas + 3); return antes.length >= 2 ? i.preco / medP(antes) - 1 : null; }).filter((v) => v != null);
    return xs.length >= 20 ? mediana(xs) * 100 : null;
  };
  const d24 = mud(24), d72 = mud(72);
  const emDiv = (d, horas) => { if (d == null || !divEm) return null; const a = divEm(agora - horas), b = divEm(agora); return a && b ? ((1 + d / 100) / (b / a) - 1) * 100 : null; };
  const base = d72 != null ? d72 : d24;
  const conselho = base == null ? null : base <= -5 ? 'Os itens estão perdendo valor em Exaltados: venda seus drops logo e guarde o lucro em moeda.'
    : base >= 5 ? 'Os itens estão ganhando valor: não tenha pressa para vender os drops.' : 'Mercado estável: venda quando for melhor para você, de preferência no horário mais caro do item.';
  return { d24: d24 == null ? null : r2(d24), d72: d72 == null ? null : r2(d72), d24Div: emDiv(d24, 24) == null ? null : r2(emDiv(d24, 24)), d72Div: emDiv(d72, 72) == null ? null : r2(emDiv(d72, 72)), itens: liq.length, conselho };
}

module.exports = (PASTA, robo = {}) => {
  const ler = (n, p) => { try { return JSON.parse(fs.readFileSync(path.join(PASTA, n), 'utf8')); } catch { return p; } };
  const hist = ler('historico.json', { h: {} });
  const nomes = (ler('nomes.json', {}) || {}).n || {};
  const agora = Math.max(0, ...Object.values(hist.h).map((a) => (a.length ? a[a.length - 1][0] : 0)));
  const divEx = hist.divEx || 0;
  const divEm = (hist.h[DIV] || []).length >= 6 ? mapaDiv(hist) : null;
  const base = Object.entries(hist.h).filter(([id, a]) => id !== EX && a.length).map(([id, a]) => ({ id, a, sm: suavizar(a), n: nomes[id] || nomeDoId(id), c: categoria(id) }));

  const bt = testarPassado(base, agora, divEm);
  const P = bt.P;
  const itens = caracteristicas(base, agora, divEm);
  const { compras, vendas } = aplicarRegras(itens, P, true);
  // confiança ao vivo: placar do grupo (todas as sugestões passadas já terminaram antes de agora)
  compras.forEach((c) => { const g = bt.grupos[grupo(c.i)]; const k = confPorGrupo(g); if (k) { c.conf = k; c.motivoG = `em ${g.n} sugestões parecidas no passado, ${Math.round(g.ac / g.n * 100)}% bateram o alvo (média ${r2(g.soma / g.n)}%)`; } });
  if (bt.placar.aviso) compras.forEach((c) => { c.conf = 'baixa'; });

  // pausa automática
  const pub = ler('publicadas.json', null) || { recs: [], pausa: null, desde: Date.now() };
  const motivoChoque = choque(itens, agora);
  if (motivoChoque) pub.pausa = { desde: agora * 3600000, ate: (agora + 24) * 3600000, motivo: motivoChoque };
  const pausa = pub.pausa && pub.pausa.ate > agora * 3600000 ? pub.pausa : null;
  if (!pausa) pub.pausa = null;

  const serie = (i) => { const s = []; for (let h = agora - 167; h <= agora; h += 12) { const j = i.ult.filter((p) => p[0] > h - 12 && p[0] <= h); if (j.length) s.push(sig(medP(j))); } return s; };
  const pDiv = (p) => (divEx ? sig(p / divEx) : null);
  const saidaCompra = (c) => {
    const i = c.i, motivo = [`${r2(i.desconto)}% abaixo da média de 7 dias`, i.t6 > 0 ? 'voltou a subir nas últimas horas' : 'parou de cair', `volume recente ~${Math.round(i.volDia)} Ex`];
    if (i.t72 < -2) motivo.push('atenção: tendência de alguns dias ainda é de queda');
    if (c.motivoG) motivo.push(c.motivoG);
    if (bt.placar.aviso) motivo.push('placar do passado fraco: confiança rebaixada');
    return { id: curto(i.id), n: i.n, c: i.c, p: sig(i.preco), pDiv: pDiv(i.preco), m7: sig(i.media7), alvo: sig(c.alvo), alvoPct: r2(c.alvoPct), ganho: r2(c.ganho), spread: r2(i.spread), stop: sig(c.stop), conf: c.conf, nota: r2(c.nota), motivo, dDiv: i.dDiv == null ? null : r2(i.dDiv), ruido: r2(i.ruido), volDia: Math.round(i.volDia), unid: Math.round(i.unid), qtd: Math.max(1, Math.floor(i.unid * 0.02)), serie: serie(i) };
  };
  const listaCompras = pausa ? [] : compras.slice(0, 25).map(saidaCompra);

  // placar ao vivo: guarda o que foi publicado e confere depois
  const atrasado = Date.now() / 3600000 - agora > 7;
  if (!pausa && !atrasado) compras.slice(0, 25).forEach((c) => {
    if (pub.recs.find((r) => r.id === c.i.id && agora - r.hh < 24)) return;
    pub.recs.push({ id: c.i.id, n: c.i.n, hh: agora, alvoPct: r2(c.alvoPct), stopPct: r2(c.stopPct), custo: r2(c.i.spread), conf: c.conf, res: 'aberto' });
  });
  pub.recs = pub.recs.filter((r) => r.hh > agora - 30 * 24);
  const porId = Object.fromEntries(base.map((b) => [b.id, b.a]));
  pub.recs.forEach((r) => { if (r.res !== 'aberto' || !porId[r.id]) return; const x = conferirCompra(porId[r.id], r.hh, r.alvoPct, r.stopPct, r.custo, agora); if (x) { r.p = sig(x.p); r.res = x.res; r.var = x.v; } });
  fs.writeFileSync(path.join(PASTA, 'publicadas.json'), JSON.stringify(pub));
  const vivo = pub.recs.map((r) => ({ ...r, var: r.var || 0 }));
  const sv = resumo(vivo);
  const aoVivo = { desde: pub.desde, ...sv, recentes: vivo.slice(-20).reverse().map((r) => ({ n: r.n, h: r.hh * 3600000, p: r.p || null, alvo: r.p ? sig(r.p * (1 + r.alvoPct / 100)) : null, stop: r.p ? sig(r.p * (1 - r.stopPct / 100)) : null, conf: r.conf, res: r.res, var: r.var })) };

  const dv = (hist.h[DIV] || []).filter((p) => p[0] > agora - 72).map((p) => [p[0], 1 / p[1]]);
  const exPorDia = dv.length >= 6 ? r2(tendencia(suavizar(dv))) : null;
  const padroes = {}; itens.forEach((i) => { padroes[i.id] = padraoHora(i.a, agora); });
  // ordem conservadora: o menor entre o padrão dos 14 dias e o resultado no teste, com peso para volume (evita sorte de poucas horas)
  const nh = (i) => Math.min(padroes[i.id].teste, padroes[i.id].amp) * Math.log10(i.volDia + 10);
  const valid = itens.filter((i) => i.liq && !i.ruidoso && padroes[i.id] && padroes[i.id].validado);
  const testes = itens.map((i) => padroes[i.id] && padroes[i.id].teste).filter((v) => v != null);
  const horarios = { itens: valid.length, testados: testes.length, medianaTeste: testes.length ? r2(mediana(testes)) : null,
    lista: valid.sort((x, y) => nh(y) - nh(x)).slice(0, 40).map((i) => ({ id: curto(i.id), n: i.n, c: i.c, p: sig(i.preco), cara: padroes[i.id].cara, barata: padroes[i.id].barata, teste: padroes[i.id].teste, volDia: Math.round(i.volDia) })) };
  const mercado = indiceMercado(itens, agora, divEm);
  const gerado = Date.now();
  const descricao = `comprar a partir de ${P.desconto}% abaixo da média de 7 dias, vender ${P.alvoK === 1 ? 'na volta à média' : 'no caminho de volta à média (' + Math.round(P.alvoK * 100) + '% da distância)'}, limite de ${P.stopK}x a oscilação do item`;
  const out = {
    v: 4, gerado, horaDados: agora * 3600 * 1000, atrasoH: Math.max(0, Math.round(gerado / 3600000 - agora - 1)),
    robo, liga: hist.liga, divinoEx: sig(divEx), exPorDia, horasHistorico: Math.round(Math.max(0, ...itens.map((i) => i.dias * 24))),
    regras: 'Compra: abaixo da média de 7 dias (também em Divinos), parou de cair, sem queda forte nos últimos dias, com volume para revender e ganho maior que o custo e o ruído normal do item. Venda: 15% ou mais acima da média e começando a cair. Preços suavizados (3 horas). O placar confere de forma realista o que aconteceu depois: compra pelo preço das horas seguintes.',
    regra: { ...P, aprovada: bt.aprovada, descricao: (bt.aprovada ? '' : 'nenhuma versão da regra deu lucro no período recente; usando a melhor do começo do período: ') + descricao, teste: bt.teste }, pausa,
    compras: listaCompras,
    vendas: vendas.slice(0, 20).map((x) => ({ id: curto(x.i.id), n: x.i.n, c: x.i.c, p: sig(x.i.preco), pDiv: pDiv(x.i.preco), m7: sig(x.i.media7), premio: r2(x.premio), motivo: [`${r2(x.premio)}% acima da média de 7 dias`, x.i.t6 < 0 ? 'começou a cair' : 'parou de subir'], nota: r2(x.nota), volDia: Math.round(x.i.volDia), serie: serie(x.i) })),
    placar: bt.placar, aoVivo, mercado, horarios,
    cats: CATS, porques: PORQUES,
    todos: itens.map((i) => [curto(i.id), i.n, CATS.indexOf(i.c), sig(i.preco), sig(i.media7), r2(i.t24), Math.round(i.volDia), i.liq ? 1 : 0, r2(i.spread), i.sinal || '', i.pq, i.ruidoso ? 1 : 0])
  };
  fs.writeFileSync(path.join(PASTA, 'analise.json'), JSON.stringify(out));

  const passo = 6, hIni = Math.floor((agora - 14 * 24) / passo) * passo + passo;
  const det = { v: 4, hIni, passo, it: {} };
  itens.forEach((i) => {
    const p = [], d = [], pts = i.a.filter((q) => q[0] >= hIni - passo && q[0] <= agora);
    for (let h = hIni; h <= agora; h += passo) {
      const j = pts.filter((q) => q[0] > h - passo && q[0] <= h);
      p.push(j.length ? sig(medP(j)) : null);
      d.push(j.length && divEm ? sig(mediana(j.map((q) => { const x = divEm(q[0]); return x ? q[1] / x : null; }))) : null);
    }
    det.it[curto(i.id)] = { p, dv: d, padrao: padroes[i.id], ruido: r2(i.ruido) };
  });
  fs.writeFileSync(path.join(PASTA, 'detalhe.json'), JSON.stringify(det));
  console.log('análise v4:', itens.length, 'itens,', compras.length, 'compras,', vendas.length, 'vendas | regra', JSON.stringify(P), 'teste fora da amostra', JSON.stringify(bt.teste),
    '| placar', bt.placar.total, 'taxa', bt.placar.taxa, '% média', bt.placar.ganhoMedio, '% mediana', bt.placar.mediana, '% | vendas certas', bt.placar.vendas.taxa, '% | ao vivo', sv.total, '| pausa', pausa ? pausa.motivo : 'não', '| mercado', JSON.stringify(mercado), '| horários validados', horarios.itens, 'de', horarios.testados, 'mediana', horarios.medianaTeste, '%');
};
module.exports.categoria = categoria;
