// Análise provisória (será ajustada depois de ver os dados reais)
const fs = require('fs'), path = require('path');
module.exports = (PASTA) => {
  const atual = JSON.parse(fs.readFileSync(path.join(PASTA, 'atual.json'), 'utf8'));
  const amostra = Object.entries(atual.itens).slice(0, 5);
  fs.writeFileSync(path.join(PASTA, 'analise.json'), JSON.stringify({ gerado: atual.gerado, liga: atual.liga, core: atual.core, amostra }));
};
