// Assistente de trade do Rush PoE 2: olha TODOS os itens da Casa de Câmbio e monta o ranking do que vale comprar agora
// e do que está caro (bom para vender). Não é previsão garantida: é leitura de tendência com regras simples e explicadas.
const fs = require('fs'), path = require('path');
const EX = 'Metadata/Items/Currency/CurrencyAddModToRare', DIV = 'Metadata/Items/Currency/CurrencyModValues';

function categoria(id) {
  const x = id.toLowerCase();
  if (/omen/.test(x)) return 'Presságios';
  if (/essence/.test(x)) return 'Essências';
  if (/soulcore|rune|talisman/.test(x)) return 'Runas e núcleos';
  if (/gems\//.test(x)) return 'Gemas';
  if (/breach|delirium|ritual|expedition|abyss|verisium|forgemark|ultimatum|sanctum|pinnacle|key|fragment|splinter|tablet/.test(x)) return 'Fragmentos e liga';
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
const mediana = (xs) => { const o = xs.slice().sort((a, b) => a - b); const n = o.length; return n ? (n % 2 ? o[(n - 1) / 2] : (o[n / 2 - 1] + o[n / 2]) / 2) : 0; };
const vwap = (pts) => mediana(pts.map((p) => p[1]));
const r2 = (x) => Math.round(x * 100) / 100;
const sig = (x) => +Number(x).toPrecision(4);

module.exports = (PASTA) => {
  const hist = JSON.parse(fs.readFileSync(path.join(PASTA, 'historico.json'), 'utf8'));
  let nomes = {}; try { nomes = JSON.parse(fs.readFileSync(path.join(PASTA, 'nomes.json'), 'utf8')).n || {}; } catch {}
  const agora = Math.max(0, ...Object.values(hist.h).map((a) => (a.length ? a[a.length - 1][0] : 0)));
  const divEx = hist.divEx || 0;
  const itens = [];
  Object.entries(hist.h).forEach(([id, a]) => {
    if (id === EX) return;
    const ult = a.filter((p) => p[0] > agora - 168);               // 7 dias
    if (ult.length < 12) return;                                    // pouco histórico
    const d24 = ult.filter((p) => p[0] > agora - 24), d6 = ult.filter((p) => p[0] > agora - 6), d72 = ult.filter((p) => p[0] > agora - 72);
    if (!d6.length) return;                                         // não negociou nas últimas horas
    const preco = vwap(d6.length >= 2 ? d6 : d24), media7 = vwap(ult), media24 = vwap(d24.length ? d24 : ult);
    const volDia = mediana((d24.length ? d24 : ult).map((p) => p[2] || 0));   // o volume da GGG já é um total móvel: a mediana dele é o volume recente em Exaltados
    const unid = mediana((d24.length ? d24 : ult).map((p) => p[3] || 0));
    const horasComTroca = d24.length;
    // volatilidade: desvio padrão das variações de hora em hora
    const ret = []; for (let i = 1; i < ult.length; i++) ret.push(Math.max(-0.7, Math.min(0.7, Math.log(ult[i][1] / ult[i - 1][1]))));
    const m = ret.reduce((s, r) => s + r, 0) / Math.max(1, ret.length);
    const volat = Math.sqrt(ret.reduce((s, r) => s + (r - m) ** 2, 0) / Math.max(1, ret.length)) * 100;
    const t6 = tendencia(d6.length >= 3 ? d6 : d24.slice(-6)), t24 = tendencia(d24), t72 = tendencia(d72);
    const desconto = (media7 - preco) / media7 * 100;             // quanto está abaixo da média de 7 dias
    // diferença entre menor e maior cotação (custo de comprar e vender)
    const spread = Math.min(15, Math.max(2, volat * 0.8));
    const dias = ((agora - ult[0][0]) / 24);
    const serie = []; for (let h = agora - 167; h <= agora; h += 12) { const j = ult.filter((p) => p[0] > h - 12 && p[0] <= h); if (j.length) serie.push(sig(vwap(j))); }
    // tendência calculada sobre a mediana de blocos de 3 horas (tira os picos)
    itens.push({ id, n: nomes[id] || nomeDoId(id), c: categoria(id), preco, media7, media24, volDia, unid, horasComTroca, volat, t6, t24, t72, desconto, spread, dias, serie });
  });

  // ---- Regras do assistente ----
  // liquidez mínima: precisa ter troca em boa parte das horas e um volume diário razoável (senão você compra e não consegue vender)
  const liquido = (i) => i.horasComTroca >= 16 && i.volDia >= 200 && i.unid >= 20 && i.volat < 25;
  const compras = [], vendas = [];
  itens.forEach((i) => {
    if (!liquido(i)) return;
    // COMPRA: abaixo da média, parou de cair (últimas horas estáveis ou subindo) e não está em queda forte de vários dias
    const alvo = Math.max(i.media24, i.media7 * 0.97);
    const ganho = (alvo / i.preco - 1) * 100 - i.spread;
    const faca = i.t72 < -8;                                       // "faca caindo": cai mais de 8% ao dia há 3 dias
    if (i.desconto >= 6 && i.desconto <= 45 && ganho >= 4 && i.t6 > -3 && !faca) {   // desconto grande demais costuma ser erro de dado ou colapso do item
      let nota = ganho * 1.2 + Math.min(20, Math.log10(i.volDia + 1) * 6) + (i.t6 > 0 ? 6 : 0) - Math.max(0, i.volat - 6) * 1.5 - (i.dias < 3 ? 8 : 0);
      const conf = i.dias >= 4 && i.volDia >= 5000 && i.volat < 8 ? 'alta' : i.dias >= 2 && i.volDia >= 1000 && i.volat < 15 ? 'média' : 'baixa';
      const motivo = [`${r2(i.desconto)}% abaixo da média de 7 dias`, i.t6 > 0 ? 'voltou a subir nas últimas horas' : 'parou de cair', `volume recente ~${Math.round(i.volDia)} Ex`];
      if (i.t72 < -2) motivo.push('atenção: tendência de alguns dias ainda é de queda');
      compras.push({ id: i.id, n: i.n, c: i.c, p: sig(i.preco), m7: sig(i.media7), alvo: sig(alvo), ganho: r2(ganho), stop: sig(i.preco * (1 - Math.max(6, i.volat * 1.5) / 100)), conf, nota: r2(nota), motivo, serie: i.serie });
    }
    // VENDA: bem acima da média e perdendo força
    const premio = -i.desconto;
    if (premio >= 10 && premio <= 150 && i.t6 <= 1) vendas.push({ id: i.id, n: i.n, c: i.c, p: sig(i.preco), m7: sig(i.media7), premio: r2(premio), motivo: [`${r2(premio)}% acima da média de 7 dias`, i.t6 < 0 ? 'começou a cair' : 'parou de subir'], serie: i.serie, nota: r2(premio + Math.log10(i.volDia + 1) * 4) });
  });
  compras.sort((a, b) => b.nota - a.nota); vendas.sort((a, b) => b.nota - a.nota);
  const todos = {}; itens.forEach((i) => { todos[i.id] = [i.n, i.c, sig(i.preco), sig(i.media7), r2(i.t24), Math.round(i.volDia), liquido(i) ? 1 : 0]; });
  const horasHist = Math.max(0, ...itens.map((i) => i.dias * 24));
  const out = {
    gerado: Date.now(), horaDados: agora * 3600 * 1000, liga: hist.liga, divinoEx: sig(divEx), horasHistorico: Math.round(horasHist),
    regras: 'Compra: pelo menos 6% abaixo da média de 7 dias, parou de cair, sem queda forte nos últimos 3 dias, com volume para revender. Venda: 10% ou mais acima da média e perdendo força. Custos de compra/venda já descontados do ganho.',
    compras: compras.slice(0, 25), vendas: vendas.slice(0, 20), todos
  };
  fs.writeFileSync(path.join(PASTA, 'analise.json'), JSON.stringify(out));
  console.log('análise:', itens.length, 'itens analisados,', compras.length, 'compras,', vendas.length, 'vendas, divino =', sig(divEx), 'Ex');
};
