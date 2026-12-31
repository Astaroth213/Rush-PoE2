# Rush PoE 2

Criado por **Astaroth213**. Copyright (c) 2026. Uso pessoal gratuito; veja [LICENCA.txt](LICENCA.txt).

Assistente da campanha do **Path of Exile 2** (versão 1.0: Atos 1 a 6, sem Interlúdios).

- Rota de cada ato com passo a passo por área, avançando sozinha pela leitura do log do jogo (Client.txt, somente leitura)
- Overlay por cima do jogo com a área atual, os passos e o que falta pegar no ato
- Recompensas permanentes (Espírito, pontos de passiva, resistências, vida) com aviso quando você sai de um ato sem elas
- Ascendência: os 8 pontos, onde ficam a Provação dos Sekhemas e a Provação do Caos e que chave usar
- Gemas e build: importar do Path of Building do PoE 2 (0.25 ou mais novo) e ver quantos encaixes cada habilidade precisa
- Perfis por personagem (troca sozinho pelo nome no log)

## Atalhos

| Atalho | O que faz |
|---|---|
| Ctrl+Shift+O | Abre e fecha o overlay |
| Ctrl+Shift+→ / ← | Próximo / anterior passo |
| Ctrl+Shift+T | Liga e desliga o clique atravessando o overlay |

## Como funciona por dentro

| Arquivo | Para que serve |
|---|---|
| `Rush_PoE2.src.html` | A página (sem os dados) |
| `dados/*.json` | Rota dos atos, recompensas, provações e gemas |
| `ferramentas/montar.js` | Junta os dados na página e gera `Rush_PoE2.html` (raiz e `projeto/`) |
| `Rush_PoE2.html` | A página pronta (é o que a atualização automática baixa) |
| `versao.json` | Versão mais nova e o que mudou |
| `projeto/` | Programa (Electron) e instalador |
| `testes/verificar.js` | Verificação automática usada pelo GitHub |

Depois de mudar a página ou os dados: `node ferramentas/montar.js`, aumente a versão na página e no `versao.json` e envie para o `main`. O GitHub verifica e libera para o ramo `liberado`, de onde o programa se atualiza.

Os textos da rota foram escritos para este projeto, usando guias da comunidade só como referência.

O programa não envia teclas para o jogo, não lê a memória do jogo e não altera arquivos do jogo.
Path of Exile é marca da Grinding Gear Games. Este projeto não é oficial nem aprovado pela Grinding Gear Games.
