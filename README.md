# Radar de Colapso

Um jogo interativo em JavaScript que explora a estabilidade de sistemas discretos através do plano complexo. Os jogadores movem polos em um radar para equilibrar a função de transferência H(z), evitando que o sistema entre em colapso ou atingindo zonas de ressonância.

## Visão Geral

- O projeto simula um ambiente de controle de polos e conjugados no plano complexo.
- O jogador usa arrastar e soltar ou teclas de direção para posicionar os polos.
- Existem três fases com objetivos distintos de estabilidade e ressonância.
- O visual faz renderização no `canvas` e exibe informações em tempo real sobre o estado do sistema.
- O áudio opcional mostra o comportamento do sistema usando a Web Audio API.

## Funcionalidades

- Renderização de radar com grades e sweep em tempo real.
- Polos interativos e polos conjugados exibidos no gráfico.
- Feedback visual de estabilidade, ressonância e colapso.
- Painel com função `H(z)`, estado do sistema e lista de polos.
- Controles por mouse, touch e teclado.
- Três fases com metas específicas e progressão ao completar cada fase.
- Mensagens de sucesso e falha com overlay.

## Como usar

1. Abra `index.html` em um navegador compatível.
2. Clique em **INICIAR MISSÃO**.
3. Arraste o polo `×` no radar para ajustar sua posição.
4. Caso queira precisão extra, use as teclas:
   - `←` / `→` — ajusta a parte real de `p`.
   - `↑` / `↓` — ajusta a parte imaginária de `p`.
   - `Tab` — alterna entre polos quando houver mais de um.
5. Ative o áudio com `▶ ATIVAR ÁUDIO` para ouvir o filtro em operação.
6. Caso queira reiniciar a fase atual, clique em `↺ RESETAR`.

## Estrutura do Projeto

- `index.html` - Estrutura da interface do jogo.
- `style.css` - Estilização visual do radar, painel e overlay.
- `game.js` - Lógica principal do jogo, fases, renderização e controles.
- `engine.js` - Motor matemático para cálculo de números complexos e função de transferência.
- `audio.js` - Motor de áudio usando Web Audio API para feedback sonoro.

## Requisitos

- Navegador moderno com suporte a:
  - HTML5 `canvas`
  - `class` e ES6
  - `requestAnimationFrame`
  - Web Audio API (para áudio)

## Desenvolvimento

Para testar localmente:

1. Abra `index.html` diretamente no navegador.
2. Ou use um servidor local simples (por exemplo, com VS Code Live Server ou `python -m http.server` no diretório do projeto).

## Controles do Jogo

- Mouse / touch:
  - Arraste o polo para mover.
  - Solte para posicionar.
- Teclado:
  - `ArrowLeft` / `ArrowRight` — mover `Re(p)`.
  - `ArrowUp` / `ArrowDown` — mover `Im(p)`.
  - `Tab` — alternar entre polos.

## Notes

- Polos fora do círculo unitário (`|z| ≥ 1`) tornam o sistema instável e podem causar colapso.
- Na Fase 2, a meta é manter o polo na zona de ressonância sem cruzar o círculo.
- Na Fase 3, há dois polos conjugados e ambos devem permanecer abaixo de `|z| < 0.90`.

## Licença

Sem licença específica definida. Sinta-se à vontade para adaptar e estudar o código.
