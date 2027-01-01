// Assistente de trade do Rush PoE 2: olha TODOS os itens da Casa de Câmbio e monta o ranking do que vale comprar agora
// e do que está caro (bom para vender). Não é previsão garantida: é leitura de tendência com regras simples e explicadas.
// Também testa as próprias regras no histórico (placar) e calcula padrões de horário.
const fs = require('fs'), path = require('path');
const EX = 'Metadata/Items/Currency/CurrencyAddModToRare', DIV = 'Metadata/Items/Currency/CurrencyModValues';

// categoria pelo caminho do item nos dados do jogo (Gem/ e Gems/ são as duas pastas de gemas)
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
const nomeDoId = (id) => id.split('/').pop().replace(/^Currency/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
// regressão linear do log do preço: inclinação em % por dia
function tendencia(pts) {
  if (pts.length < 3) return 0;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => Math.log(p[1]));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0; xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  return den ? (Math.exp((num / den) * 24) - 1) * 100 : 0;
}
// mediana: resiste a horas com preço maluco (poucas trocas a cotações absurdas)
const mediana = (xs) => { const o = xs.filter((v) => v != null && isFinite(v)).sort((a, b) => a - b); const n = o.length; return n ? (n % 2 ? o[(n - 1) / 2] : (o[n / 2 - 1] + o[n / 2]) / 2) : 0; };
const medP = (pts) => mediana(pts.map((p) => p[1]));
const r2 = (x) => Math.round(x * 100) / 100;
const sig = (x) => +Number(x).toPrecision(4);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// preço do Divino em Ex em cada hora (para medir tudo também em Divinos)
function mapaDiv(hist) {
  const m = new Map(); (hist.h[DIV] || []).forEach((p) => m.set(p[0], p[1]));
  const horas = [...m.keys()].sort((a, b) => a - b);
  return (h) => { if (m.has(h)) return m.get(h); let lo = 0, hi = horas.length - 1, r = null; while (lo <= hi) { const k = (lo + hi) >> 1; if (horas[k] <= h) { r = horas[k]; lo = k + 1; } else hi = k - 1; } return r != null ? m.get(r) : (hist.divEx || 0); };
}

// análise de todos os itens "como se fosse" a hora agora (usado ao vivo e no teste do passado)
function analisarEm(hist, agora, nomes, divEm) {
  const itens = [];
  Object.entries(hist.h).forEach(([id, a]) => {
    if (id === EX) return;
    // pontos até agora, últimos 7 dias
    let fim = a.length; while (fim > 0 && a[fim - 1][0] > agora) fim--;
    let ini = fim; while (ini > 0 && a[ini - 1][0] > agora - 168) ini--;
    const ult = a.slice(ini, fim);
    if (ult.length < 12) return;                                    // pouco histórico
    const d24 = ult.filter((p) => p[0] > agora - 24), d6 = ult.filter((p) => p[0] > agora - 6), d72 = ult.filter((p) => p[0] > agora - 72);
    if (!d6.length) return;                                         // não negociou nas últimas horas
    const preco = medP(d6.length >= 2 ? d6 : d24), media7 = medP(ult), media24 = medP(d24.length ? d24 : ult);
    const base = d24.length ? d24 : ult;
    const volDia = mediana(base.map((p) => p[2] || 0));             // o volume da GGG já é um total móvel
    const unid = mediana(base.map((p) => p[3] || 0));
    const horasComTroca = d24.length;
    const ret = []; for (let i = 1; i < ult.length; i++) ret.push(clamp(Math.log(ult[i][1] / ult[i - 1][1]), -0.7, 0.7));
    const m = ret.reduce((s, r) => s + r, 0) / Math.max(1, ret.length);
    const volat = Math.sqrt(ret.reduce((s, r) => s + (r - m) ** 2, 0) / Math.max(1, ret.length)) * 100;
    const t6 = tendencia(d6.length >= 3 ? d6 : d24.slice(-6)), t24 = tendencia(d24), t72 = tendencia(d72);
    const desconto = (media7 - preco) / media7 * 100;
    // custo de comprar e vender: metade da faixa entre a menor e a maior cotação da hora (dado real da GGG);
    // sem esse dado (histórico antigo), usa a oscilação do preço como estimativa
    const fx = base.map((p) => p[4]).filter((v) => v != null);
    // a menor e a maior cotação da hora incluem trocas extremas, então a faixa só serve como teto do custo
    const proxy = clamp(volat * 0.8, 2, 15);
    const spread = fx.length >= 3 ? clamp(Math.min(mediana(fx) * 0.5, proxy + 1), 1, 15) : proxy;
    const spreadReal = fx.length >= 3;
    // o mesmo desconto medido em Divinos (tira o efeito do Exaltado perder valor)
    let dDiv = null;
    if (divEm) { const pv = (ps) => mediana(ps.map((p) => { const d = divEm(p[0]); return d ? p[1] / d : null; })); const a7 = pv(ult), ag = pv(d6.length >= 2 ? d6 : d24); if (a7 && ag) dDiv = (a7 - ag) / a7 * 100; }
    const dias = (agora - ult[0][0]) / 24;
    itens.push({ id, a, ult, n: nomes[id] || nomeDoId(id), c: categoria(id), preco, media7, media24, volDia, unid, horasComTroca, volat, t6, t24, t72, desconto, dDiv, spread, spreadReal, dias });
  });
  const liquido = (i) => i.horasComTroca >= 16 && i.volDia >= 200 && i.unid >= 20 && i.volat < 25;
  const compras = [], vendas = [];
  itens.forEach((i) => {
    i.liq = liquido(i);
    if (!i.liq) { i.porque = i.horasComTroca < 16 ? 'negocia em poucas horas do dia' : i.volat >= 25 ? 'preço instável demais' : 'volume baixo para revender'; return; }
    const alvo = Math.max(i.media24, i.media7 * 0.97);
    const ganho = (alvo / i.preco - 1) * 100 - i.spread;   // custo de ida e volta (comprar e depois vender)
    const faca = i.t72 < -8;                                       // "faca caindo": cai mais de 8% ao dia há 3 dias
    const divOk = i.dDiv == null || i.dDiv >= 3;                   // também barato medido em Divinos
    if (i.desconto >= 6 && i.desconto <= 45 && ganho >= 4 && i.t6 > -3 && !faca && divOk) {
      const nota = ganho * 1.2 + Math.min(20, Math.log10(i.volDia + 1) * 6) + (i.t6 > 0 ? 6 : 0) - Math.max(0, i.volat - 6) * 1.5 - (i.dias < 3 ? 8 : 0);
      const conf = i.dias >= 4 && i.volDia >= 5000 && i.volat < 8 ? 'alta' : i.dias >= 2 && i.volDia >= 1000 && i.volat < 15 ? 'média' : 'baixa';
      const motivo = [`${r2(i.desconto)}% abaixo da média de 7 dias`, i.t6 > 0 ? 'voltou a subir nas últimas horas' : 'parou de cair', `volume recente ~${Math.round(i.volDia)} Ex`];
      if (i.t72 < -2) motivo.push('atenção: tendência de alguns dias ainda é de queda');
      i.sinal = 'c';
      compras.push({ i, id: i.id, n: i.n, c: i.c, p: sig(i.preco), m7: sig(i.media7), alvo: sig(alvo), ganho: r2(ganho), spread: r2(i.spread), stop: sig(i.preco * (1 - Math.max(6, i.volat * 1.5) / 100)), conf, nota: r2(nota), motivo, dDiv: i.dDiv == null ? null : r2(i.dDiv), volDia: Math.round(i.volDia), unid: Math.round(i.unid), qtd: Math.max(1, Math.floor(i.unid * 0.02)) });
    } else i.porque = i.desconto < 6 && i.desconto > -10 ? 'preço perto da média' : faca ? 'ainda em queda forte' : i.t6 <= -3 ? 'ainda caindo nas últimas horas' : !divOk ? 'barato só em Exaltados (o Exaltado mudou de valor)' : i.desconto > 45 ? 'queda grande demais (pode ser erro de dado ou colapso)' : i.desconto <= -10 ? 'acima da média' : 'ganho pequeno depois dos custos';
    const premio = -i.desconto;
    if (premio >= 10 && premio <= 150 && i.t6 <= 1) { i.sinal = i.sinal || 'v'; vendas.push({ i, id: i.id, n: i.n, c: i.c, p: sig(i.preco), m7: sig(i.media7), premio: r2(premio), motivo: [`${r2(premio)}% acima da média de 7 dias`, i.t6 < 0 ? 'começou a cair' : 'parou de subir'], nota: r2(premio + Math.log10(i.volDia + 1) * 4), volDia: Math.round(i.volDia) }); }
  });
  compras.sort((a, b) => b.nota - a.nota); vendas.sort((a, b) => b.nota - a.nota);
  return { itens, compras, vendas };
}

// grupo de itens parecidos (oscilação × volume): o placar de cada grupo calibra a confiança das sugestões novas
const grupo = (i) => (i.volat < 8 ? 'calmo' : i.volat < 15 ? 'medio' : 'agitado') + '|' + (i.volDia < 1000 ? 'pouco' : i.volDia < 5000 ? 'bom' : 'muito');
// PLACAR: roda as regras em horas do passado e confere o que aconteceu depois com cada compra sugerida
function testarPassado(hist, agora, nomes, divEm) {
  const todas = Object.values(hist.h).map((a) => (a.length ? a[0][0] : Infinity));
  const primeira = Math.min(...todas);
  const recs = [], ultimaRec = {};
  for (let h = primeira + 24; h <= agora - 2; h += 2) {
    const { compras } = analisarEm(hist, h, nomes, divEm);
    compras.slice(0, 25).forEach((c) => {
      if (ultimaRec[c.id] != null && h - ultimaRec[c.id] < 24) return;   // a mesma sugestão repetida conta 1 vez por dia
      ultimaRec[c.id] = h;
      const a = c.i.a, p = c.p, custo = c.spread;
      let res = 'aberto', v = 0, fimH = h + 72;
      for (const q of a) {
        if (q[0] <= h) continue;
        if (q[0] > fimH) break;
        if (q[1] > p * 3 || q[1] < p / 3) continue;             // ponto maluco (erro de dado)
        if (q[1] >= c.alvo) { res = 'alvo'; v = (c.alvo / p - 1) * 100 - custo; break; }
        if (q[1] <= c.stop) { res = 'limite'; v = (c.stop / p - 1) * 100 - custo; break; }
        v = (q[1] / p - 1) * 100 - custo;
      }
      if (res === 'aberto' && agora >= fimH) res = 'expirou';
      recs.push({ n: c.n, h: h * 3600000, p, alvo: c.alvo, stop: c.stop, conf: c.conf, res, var: r2(v), g: grupo(c.i) });
    });
  }
  const fechados = recs.filter((r) => r.res !== 'aberto');
  const conta = (lista) => { const f = lista.filter((r) => r.res !== 'aberto'), ac = f.filter((r) => r.res === 'alvo').length; return { total: lista.length, acertos: ac, taxa: f.length ? Math.round(ac / f.length * 100) : null }; };
  const grupos = {}; fechados.forEach((r) => { const g = grupos[r.g] || (grupos[r.g] = { n: 0, ac: 0, soma: 0 }); g.n++; if (r.res === 'alvo') g.ac++; g.soma += r.var; });
  const porConf = {}; ['alta', 'média', 'baixa'].forEach((k) => { porConf[k] = conta(recs.filter((r) => r.conf === k)); });
  return {
    horas: Math.max(0, agora - primeira - 24), total: recs.length,
    acertos: fechados.filter((r) => r.res === 'alvo').length, erros: fechados.filter((r) => r.res === 'limite').length,
    expirados: fechados.filter((r) => r.res === 'expirou').length, abertos: recs.length - fechados.length,
    taxa: fechados.length ? Math.round(fechados.filter((r) => r.res === 'alvo').length / fechados.length * 100) : null,
    ganhoMedio: fechados.length ? r2(fechados.reduce((s, r) => s + r.var, 0) / fechados.length) : null,
    aviso: fechados.length >= 30 && (fechados.filter((r) => r.res === 'alvo').length / fechados.length < 0.5 || fechados.reduce((s, r) => s + r.var, 0) / fechados.length < 0) ? 'No teste do passado as regras não estão dando lucro: use só como informação, não como sinal de compra.' : null,
    porConf, grupos, recentes: recs.slice(-20).reverse().map(({ g, ...r }) => r)
  };
}

// padrão de horário: em que hora do dia (UTC) o item costuma estar mais barato ou mais caro (só com 7 dias ou mais)
function padraoHora(a, agora) {
  const pts = a.filter((p) => p[0] > agora - 14 * 24);
  if (pts.length < 150 || (agora - pts[0][0]) < 7 * 24) return null;
  const grupos = Array.from({ length: 24 }, () => []);
  pts.forEach((p, k) => {
    const viz = pts.filter((q) => Math.abs(q[0] - p[0]) <= 12).map((q) => q[1]);
    const m = mediana(viz); if (m) grupos[p[0] % 24].push(p[1] / m);
  });
  if (grupos.some((g) => g.length < 4)) return null;
  const med = grupos.map(mediana);
  const mn = Math.min(...med), mx = Math.max(...med), amp = (mx - mn) * 100;
  if (amp < 3) return null;
  return { barata: med.indexOf(mn), cara: med.indexOf(mx), amp: r2(amp) };
}

module.exports = (PASTA, robo = {}) => {
  const hist = JSON.parse(fs.readFileSync(path.join(PASTA, 'historico.json'), 'utf8'));
  let nomes = {}; try { nomes = JSON.parse(fs.readFileSync(path.join(PASTA, 'nomes.json'), 'utf8')).n || {}; } catch {}
  const agora = Math.max(0, ...Object.values(hist.h).map((a) => (a.length ? a[a.length - 1][0] : 0)));
  const divEx = hist.divEx || 0;
  const divEm = (hist.h[DIV] || []).length >= 6 ? mapaDiv(hist) : null;
  const { itens, compras, vendas } = analisarEm(hist, agora, nomes, divEm);

  // quanto o Exaltado ganha ou perde de valor por dia, medido em Divinos (3 dias)
  const dv = (hist.h[DIV] || []).filter((p) => p[0] > agora - 72).map((p) => [p[0], 1 / p[1]]);
  const exPorDia = dv.length >= 6 ? r2(tendencia(dv)) : null;
  // série de 7 dias para o gráfico pequeno (12 em 12 h)
  const serie = (i) => { const s = []; for (let h = agora - 167; h <= agora; h += 12) { const j = i.ult.filter((p) => p[0] > h - 12 && p[0] <= h); if (j.length) s.push(sig(medP(j))); } return s; };
  const pDiv = (p) => (divEx ? sig(p / divEx) : null);
  const limpa = (x) => { const { i, ...r } = x; return { ...r, pDiv: pDiv(x.p), serie: serie(i) }; };
  const placar = testarPassado(hist, agora, nomes, divEm);
  // confiança pelo que aconteceu com sugestões parecidas no passado (quando há 15 ou mais casos fechados no grupo)
  compras.forEach((c) => {
    const g = placar.grupos[grupo(c.i)];
    if (!g || g.n < 15) return;
    const taxa = g.ac / g.n * 100, media = g.soma / g.n;
    c.conf = taxa >= 70 && media > 0 ? 'alta' : taxa >= 55 && media > 0 ? 'média' : 'baixa';
    c.motivo.push(`em ${g.n} sugestões parecidas no passado, ${Math.round(taxa)}% bateram o alvo (média ${r2(media)}%)`);
  });
  const gruposPub = {}; Object.entries(placar.grupos).forEach(([k, g]) => { gruposPub[k] = { n: g.n, taxa: Math.round(g.ac / g.n * 100), media: r2(g.soma / g.n) }; }); placar.grupos = gruposPub;
  if (placar.aviso) compras.forEach((c) => { c.conf = 'baixa'; c.motivo.push('placar do passado fraco: confiança rebaixada'); });

  const todos = {}; itens.forEach((i) => { todos[i.id] = [i.n, i.c, sig(i.preco), sig(i.media7), r2(i.t24), Math.round(i.volDia), i.liq ? 1 : 0, r2(i.spread), i.sinal || '', i.porque || '']; });
  const horasHist = Math.max(0, ...itens.map((i) => i.dias * 24));
  const gerado = Date.now();
  const out = {
    v: 3, gerado, horaDados: agora * 3600 * 1000, atrasoH: Math.max(0, Math.round(gerado / 3600000 - agora - 1)),
    robo, liga: hist.liga, divinoEx: sig(divEx), exPorDia, horasHistorico: Math.round(horasHist),
    regras: 'Compra: pelo menos 6% abaixo da média de 7 dias (também barato medido em Divinos), parou de cair, sem queda forte nos últimos 3 dias, com volume para revender. Venda: 10% ou mais acima da média e perdendo força. O custo de comprar e vender (faixa real de preço da Casa de Câmbio) já sai do ganho. O placar testa essas regras nas horas passadas.',
    compras: compras.slice(0, 25).map(limpa), vendas: vendas.slice(0, 20).map(limpa), placar, todos
  };
  fs.writeFileSync(path.join(PASTA, 'analise.json'), JSON.stringify(out));

  // detalhe.json: 14 dias de 6 em 6 horas, em Ex e em Div, e o padrão de horário — o app só baixa quando abrir um item
  const passo = 6, hIni = Math.floor((agora - 14 * 24) / passo) * passo + passo;
  const det = { hIni, passo, it: {} };
  itens.forEach((i) => {
    const p = [], d = [];
    const pts = i.a.filter((q) => q[0] >= hIni - passo && q[0] <= agora);
    for (let h = hIni; h <= agora; h += passo) {
      const j = pts.filter((q) => q[0] > h - passo && q[0] <= h);
      p.push(j.length ? sig(medP(j)) : null);
      d.push(j.length && divEm ? sig(mediana(j.map((q) => { const x = divEm(q[0]); return x ? q[1] / x : null; }))) : null);
    }
    det.it[i.id] = { p, dv: d, padrao: padraoHora(i.a, agora) };
  });
  fs.writeFileSync(path.join(PASTA, 'detalhe.json'), JSON.stringify(det));
  const comPadrao = Object.values(det.it).filter((x) => x.padrao).length;
  console.log('análise:', itens.length, 'itens,', compras.length, 'compras,', vendas.length, 'vendas, divino =', sig(divEx), 'Ex, Ex/dia em Div =', exPorDia, '%, placar:', placar.total, 'sugestões testadas, taxa', placar.taxa, '%, ganho médio', placar.ganhoMedio, '%,', comPadrao, 'com padrão de horário');
};
module.exports.categoria = categoria;
