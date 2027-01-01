// Sonda: baixa 2 horas do histórico oficial da Casa de Câmbio (GGG) e guarda uma amostra do formato.
const fs = require('fs');
const UA = 'Rush-PoE2-mercado/0.1 (+https://github.com/Astaroth213/Rush-PoE2; contato: issues do repositório)';
(async () => {
  const out = { tentativas: [] };
  const h = Math.floor(Date.now() / 3600000) * 3600;
  for (const id of [h - 3 * 3600, h - 2 * 3600]) {
    const url = 'https://web.poecdn.com/api/currency-exchange/poe2/' + id;
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    const t = await r.text();
    const reg = { url, status: r.status, headers: Object.fromEntries([...r.headers].filter(([k]) => /rate|limit|retry|cache|etag|age|content-type/i.test(k))), tamanho: t.length };
    try { const j = JSON.parse(t); reg.chaves = Object.keys(j); const arr = j.markets || j.data || []; reg.qtd = arr.length; reg.amostra = arr.slice(0, 4); reg.ligas = [...new Set(arr.map((m) => m.league))].slice(0, 20); reg.next = j.next_change_id; } catch { reg.texto = t.slice(0, 400); }
    out.tentativas.push(reg);
    await new Promise((x) => setTimeout(x, 2000));
  }
  console.log('SONDA ' + JSON.stringify(out));
})();
