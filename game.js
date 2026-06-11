/**
 * game.js — Lógica principal do Radar de Colapso
 *
 * Responsabilidades:
 *   - Renderização do plano complexo no canvas (radar)
 *   - Drag & drop dos polos (singularidades)
 *   - Loop de jogo: avalia posição dos polos → atualiza áudio → verifica condição
 *   - Gerenciamento das três fases
 */

// ─── Constantes de tela ────────────────────────────────────────────────────────
const CANVAS_SIZE  = 500;
const CENTER       = CANVAS_SIZE / 2;
const UNIT_RADIUS  = 180;          // px que representa |z| = 1
const POLE_RADIUS  = 10;           // raio visual do polo
const SWEEP_SPEED  = 0.4;          // rad/frame (velocidade base da varredura)

// ─── Estado global ─────────────────────────────────────────────────────────────
const state = {
  phase:        0,
  poles:        [],
  dragging:     null,   // índice do polo sendo arrastado
  sweepAngle:   0,
  audioEngine:  new AudioEngine(),
  audioActive:  false,
  tf:           null,
  gameOver:     false,
  phaseSolved:  false,
  animFrameId:  null,
};

// ─── Definição das fases ───────────────────────────────────────────────────────
const PHASES = [
  {
    title:   'FASE 01 — SINTONIA BÁSICA',
    mission: 'O sistema precisa de estabilidade. Posicione o polo conjugado ' +
             'bem dentro do círculo unitário (|z| < 0.78) para que o sinal ' +
             'de fundo fique contínuo e estável.',
    // polo inicial: próximo da borda, quase instável
    initialPole: new Complex(0.85, 0.35),
    targetCheck: (poles) => poles[0].modulus() < 0.78,
    targetHold:  90,   // frames que precisa manter a condição
    intro: 'Sistema de comunicação detectado em estado crítico. ' +
           'Reduza a ressonância movendo o polo para dentro do círculo.',
  },
  {
    title:   'FASE 02 — ZONA DE RESSONÂNCIA',
    mission: 'Agora o sistema precisa de um pico de ressonância específico. ' +
             'Posicione o polo na zona de ressonância (0.93 ≤ |z| < 1.0) ' +
             'e mantenha-o ali por 3 segundos sem cruzar a borda.',
    initialPole: new Complex(0.3, 0.2),
    targetCheck: (poles) => {
      const m = poles[0].modulus();
      return m >= 0.93 && m < 1.0;
    },
    targetHold: 180,
    intro: 'Frequência-alvo localizada. Empurre o polo até a zona âmbar ' +
           'para amplificar o sinal — mas não ultrapasse o círculo.',
  },
  {
    title:   'FASE 03 — ESTABILIDADE CRÍTICA',
    mission: 'O sistema colapsa se qualquer polo atingir |z| ≥ 1. ' +
             'Mantenha ambos os polos conjugados dentro do círculo (|z| < 0.90) ' +
             'simultaneamente por 5 segundos.',
    initialPole: new Complex(0.7, 0.6),
    initialPole2: new Complex(0.5, -0.5),
    targetCheck: (poles) => poles.every(p => p.modulus() < 0.90),
    targetHold: 300,
    intro: 'Dois polos ativos. Singularidades conjugadas. ' +
           'Mantenha ambas dentro da região de convergência.',
  },
];

// ─── Utilitários canvas ↔ plano complexo ───────────────────────────────────────

/** Converte posição canvas (px) para número complexo */
function canvasToComplex(cx, cy) {
  return new Complex(
    (cx - CENTER) / UNIT_RADIUS,
    -(cy - CENTER) / UNIT_RADIUS   // eixo y invertido
  );
}

/** Converte número complexo para posição canvas (px) */
function complexToCanvas(z) {
  return {
    x: CENTER + z.re * UNIT_RADIUS,
    y: CENTER - z.im * UNIT_RADIUS,
  };
}

/** Distância euclidiana entre dois pontos canvas */
function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

// ─── Renderização ──────────────────────────────────────────────────────────────

const canvas = document.getElementById('radar-canvas');
const ctx    = canvas.getContext('2d');

function drawRadar(instability) {
  ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

  // Fundo
  const bg = ctx.createRadialGradient(CENTER, CENTER, 0, CENTER, CENTER, CENTER);
  bg.addColorStop(0,   'rgba(0, 20, 10, 0.95)');
  bg.addColorStop(0.7, 'rgba(0, 12, 6, 0.98)');
  bg.addColorStop(1,   'rgba(0, 5, 3, 1)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(CENTER, CENTER, CENTER, 0, Math.PI * 2);
  ctx.fill();

  // Grid concêntrico
  [0.25, 0.5, 0.75, 1.0, 1.25].forEach(r => {
    const px = r * UNIT_RADIUS;
    const isUnit = r === 1.0;
    ctx.beginPath();
    ctx.arc(CENTER, CENTER, px, 0, Math.PI * 2);
    ctx.strokeStyle = isUnit ? '#00ff88' : '#0a2518';
    ctx.lineWidth   = isUnit ? 1.5 : 1;
    if (isUnit) ctx.shadowBlur = 8, ctx.shadowColor = '#00ff88';
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Labels de módulo
    if (r <= 1.0) {
      ctx.fillStyle = '#1a4a2a';
      ctx.font = '10px Share Tech Mono';
      ctx.fillText(`${r.toFixed(2)}`, CENTER + px + 3, CENTER - 3);
    }
  });

  // Eixos
  ctx.strokeStyle = '#0a2518';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(0, CENTER); ctx.lineTo(CANVAS_SIZE, CENTER);
  ctx.moveTo(CENTER, 0); ctx.lineTo(CENTER, CANVAS_SIZE);
  ctx.stroke();
  ctx.setLineDash([]);

  // Labels dos eixos
  ctx.fillStyle = '#1a4a2a';
  ctx.font = '10px Share Tech Mono';
  ctx.fillText('Re', CANVAS_SIZE - 22, CENTER - 5);
  ctx.fillText('Im', CENTER + 5, 14);
  ctx.fillText('+i', CENTER + 5, CENTER - UNIT_RADIUS - 4);
  ctx.fillText('−i', CENTER + 5, CENTER + UNIT_RADIUS + 14);

  // Sweep (linha de varredura giratória)
  const sweepColor = instability >= 1.0
    ? 'rgba(255,50,50,0.7)'
    : `rgba(0,255,136,${0.4 + instability * 0.3})`;

  const sweepGrad = ctx.createLinearGradient(
    CENTER, CENTER,
    CENTER + Math.cos(state.sweepAngle) * CENTER,
    CENTER + Math.sin(state.sweepAngle) * CENTER
  );
  sweepGrad.addColorStop(0,   sweepColor);
  sweepGrad.addColorStop(1,   'transparent');

  ctx.beginPath();
  ctx.moveTo(CENTER, CENTER);
  ctx.arc(CENTER, CENTER, CENTER, state.sweepAngle - 0.25, state.sweepAngle);
  ctx.closePath();
  ctx.fillStyle = sweepGrad;
  ctx.fill();

  // Linha principal do sweep
  ctx.beginPath();
  ctx.moveTo(CENTER, CENTER);
  ctx.lineTo(
    CENTER + Math.cos(state.sweepAngle) * CANVAS_SIZE * 0.48,
    CENTER + Math.sin(state.sweepAngle) * CANVAS_SIZE * 0.48
  );
  ctx.strokeStyle = sweepColor;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Renderizar resposta em frequência (arco colorido pelo |H(e^{jω})|)
  if (state.tf) {
    const freqResp = frequencyResponse(state.tf, 128);
    freqResp.forEach(({ freq, magnitude }, i) => {
      const omega = freq * Math.PI;
      const rPx   = Math.min(UNIT_RADIUS * 0.96, UNIT_RADIUS * 0.96); // fixo no círculo unitário
      const bright = Math.min(magnitude / 4, 1);
      const x = CENTER + Math.cos(omega) * rPx;
      const y = CENTER - Math.sin(omega) * rPx;
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0,207,255,${bright * 0.7})`;
      ctx.fill();
    });
  }

  // Polos (singularidades)
  state.poles.forEach((pole, idx) => {
    const pos     = complexToCanvas(pole.z);
    const cls     = pole.classify();
    const col     = cls === 'unstable'  ? '#ff3333'
                  : cls === 'resonance' ? '#ffaa00'
                  : cls === 'edge'      ? '#ffcc44'
                  : '#00ff88';

    // Glow externo
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, POLE_RADIUS + 6, 0, Math.PI * 2);
    const glow = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, POLE_RADIUS + 6);
    glow.addColorStop(0, col + '44');
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fill();

    // Cruz "×" do polo
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.shadowBlur  = 10;
    ctx.shadowColor = col;
    const s = POLE_RADIUS * 0.75;
    ctx.beginPath();
    ctx.moveTo(pos.x - s, pos.y - s); ctx.lineTo(pos.x + s, pos.y + s);
    ctx.moveTo(pos.x + s, pos.y - s); ctx.lineTo(pos.x - s, pos.y + s);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Label p₁, p₂
    ctx.fillStyle = col;
    ctx.font = '11px Share Tech Mono';
    ctx.fillText(`p${idx + 1}`, pos.x + 13, pos.y - 5);

    // Polo conjugado (espelhado no eixo real — sempre presente)
    const posConj = complexToCanvas(pole.z.conjugate());
    if (Math.abs(pole.z.im) > 0.01) {
      ctx.strokeStyle = col + '88';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(posConj.x, posConj.y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = col + '66';
      ctx.lineWidth = 1.5;
      const sc = POLE_RADIUS * 0.6;
      ctx.beginPath();
      ctx.moveTo(posConj.x - sc, posConj.y - sc); ctx.lineTo(posConj.x + sc, posConj.y + sc);
      ctx.moveTo(posConj.x + sc, posConj.y - sc); ctx.lineTo(posConj.x - sc, posConj.y + sc);
      ctx.stroke();
      ctx.fillStyle = col + '66';
      ctx.fillText(`p${idx + 1}*`, posConj.x + 13, posConj.y - 5);
    }
  });
}

// ─── Painel de informações ────────────────────────────────────────────────────

function updatePanel(instability) {
  // Barra de status
  const bar  = document.getElementById('status-bar');
  const txt  = document.getElementById('status-text');
  const pct  = Math.min(instability / 1.2 * 100, 100);
  bar.style.width = pct + '%';

  if (instability >= 1.0) {
    bar.style.background = '#ff3333';
    bar.style.boxShadow  = '0 0 8px #ff3333';
    txt.style.color      = '#ff3333';
    txt.textContent      = 'SISTEMA INSTÁVEL — COLAPSO IMINENTE';
  } else if (instability >= 0.93) {
    bar.style.background = '#ffaa00';
    bar.style.boxShadow  = '0 0 8px #ffaa00';
    txt.style.color      = '#ffaa00';
    txt.textContent      = 'RESSONÂNCIA CRÍTICA';
  } else if (instability >= 0.78) {
    bar.style.background = '#ffcc44';
    bar.style.boxShadow  = '0 0 8px #ffcc44';
    txt.style.color      = '#ffcc44';
    txt.textContent      = 'ZONA DE RESSONÂNCIA';
  } else {
    bar.style.background = '#00ff88';
    bar.style.boxShadow  = '0 0 8px #00ff88';
    txt.style.color      = '#00ff88';
    txt.textContent      = 'SISTEMA ESTÁVEL';
  }

  // H(z)
  if (state.tf) {
    const hzStr = formatHZ(state.tf);
    document.getElementById('hz-num').textContent = hzStr.num;
    document.getElementById('hz-den').textContent = hzStr.den;
  }

  // Lista de polos
  const list = document.getElementById('poles-list');
  list.innerHTML = '';
  state.poles.forEach((pole, idx) => {
    const cls = pole.classify();
    const statusLabel =
      cls === 'unstable'  ? '<span class="pole-status-bad">DIVERGINDO ✗</span>' :
      cls === 'resonance' ? '<span class="pole-status-edge">RESSONÂNCIA ◈</span>' :
      cls === 'edge'      ? '<span class="pole-status-edge">BORDA ◇</span>' :
                            '<span class="pole-status-ok">ESTÁVEL ✓</span>';

    const col  = cls === 'unstable' ? '#ff3333'
               : cls === 'resonance'? '#ffaa00' : '#00ff88';

    list.innerHTML += `
      <div class="pole-entry">
        <div class="pole-dot" style="background:${col}; box-shadow: 0 0 6px ${col}"></div>
        <span class="pole-coords">
          p${idx + 1} = ${pole.z.toString(3)}
        </span>
        <span class="pole-modulus">|p|=${pole.modulus().toFixed(3)}</span>
        ${statusLabel}
      </div>
    `;

    // Conjugado
    const zc = pole.z.conjugate();
    if (Math.abs(pole.z.im) > 0.01) {
      list.innerHTML += `
        <div class="pole-entry" style="opacity:0.5">
          <div class="pole-dot" style="background:${col}44"></div>
          <span class="pole-coords">p${idx + 1}* = ${zc.toString(3)}</span>
          <span class="pole-modulus">(conjugado)</span>
        </div>
      `;
    }
  });
}

// ─── Log ──────────────────────────────────────────────────────────────────────

const logLines = [];
function log(msg, type = '') {
  const now = new Date();
  const ts  = `${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
  logLines.unshift({ msg: `[${ts}] ${msg}`, type });
  if (logLines.length > 3) logLines.pop();
  const el = document.getElementById('log-list');
  el.innerHTML = logLines
    .map(l => `<div class="log-entry ${l.type}">${l.msg}</div>`)
    .join('');
}

// ─── Drag & Drop ──────────────────────────────────────────────────────────────

canvas.addEventListener('mousedown', (e) => {
  const rect  = canvas.getBoundingClientRect();
  const scale = CANVAS_SIZE / rect.width;
  const mx    = (e.clientX - rect.left) * scale;
  const my    = (e.clientY - rect.top)  * scale;

  state.poles.forEach((pole, idx) => {
    const pos = complexToCanvas(pole.z);
    if (dist(mx, my, pos.x, pos.y) <= POLE_RADIUS + 8) {
      state.dragging = idx;
    }
  });
});

canvas.addEventListener('mousemove', (e) => {
  if (state.dragging === null || state.gameOver) return;
  const rect  = canvas.getBoundingClientRect();
  const scale = CANVAS_SIZE / rect.width;
  const mx    = (e.clientX - rect.left) * scale;
  const my    = (e.clientY - rect.top)  * scale;

  const newZ  = canvasToComplex(mx, my);
  // Limitar a 1.4 de módulo máximo (não deixa arrastar além do radar)
  const maxR  = 1.35;
  if (newZ.modulus() <= maxR) {
    state.poles[state.dragging].z = newZ;
    state.tf = computeTransferFunction(state.poles);
  }
});

canvas.addEventListener('mouseup', () => { state.dragging = null; });
canvas.addEventListener('mouseleave', () => { state.dragging = null; });

// Touch support
canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  const touch = e.touches[0];
  const rect  = canvas.getBoundingClientRect();
  const scale = CANVAS_SIZE / rect.width;
  const mx    = (touch.clientX - rect.left) * scale;
  const my    = (touch.clientY - rect.top)  * scale;
  state.poles.forEach((pole, idx) => {
    const pos = complexToCanvas(pole.z);
    if (dist(mx, my, pos.x, pos.y) <= POLE_RADIUS + 14) state.dragging = idx;
  });
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  if (state.dragging === null) return;
  const touch = e.touches[0];
  const rect  = canvas.getBoundingClientRect();
  const scale = CANVAS_SIZE / rect.width;
  const mx    = (touch.clientX - rect.left) * scale;
  const my    = (touch.clientY - rect.top)  * scale;
  const newZ  = canvasToComplex(mx, my);
  if (newZ.modulus() <= 1.35) {
    state.poles[state.dragging].z = newZ;
    state.tf = computeTransferFunction(state.poles);
  }
}, { passive: false });

canvas.addEventListener('touchend', () => { state.dragging = null; });

// ─── Controle por teclado ─────────────────────────────────────────────────────

const KEYBOARD_STEP = 0.01;  // Incremento por tecla pressionada
let selectedPoleIdx = 0;     // Índice do polo sendo controlado por teclado

document.addEventListener('keydown', (e) => {
  if (state.gameOver || state.poles.length === 0) return;

  const pole = state.poles[selectedPoleIdx];
  const maxR = 1.35;

  switch (e.key.toLowerCase()) {
    case 'arrowleft':
      e.preventDefault();
      const newZLeft = new Complex(pole.z.re - KEYBOARD_STEP, pole.z.im);
      if (newZLeft.modulus() <= maxR) {
        pole.z = newZLeft;
        state.tf = computeTransferFunction(state.poles);
      }
      break;

    case 'arrowright':
      e.preventDefault();
      const newZRight = new Complex(pole.z.re + KEYBOARD_STEP, pole.z.im);
      if (newZRight.modulus() <= maxR) {
        pole.z = newZRight;
        state.tf = computeTransferFunction(state.poles);
      }
      break;

    case 'arrowup':
      e.preventDefault();
      const newZUp = new Complex(pole.z.re, pole.z.im + KEYBOARD_STEP);
      if (newZUp.modulus() <= maxR) {
        pole.z = newZUp;
        state.tf = computeTransferFunction(state.poles);
      }
      break;

    case 'arrowdown':
      e.preventDefault();
      const newZDown = new Complex(pole.z.re, pole.z.im - KEYBOARD_STEP);
      if (newZDown.modulus() <= maxR) {
        pole.z = newZDown;
        state.tf = computeTransferFunction(state.poles);
      }
      break;

    case 'tab':
      e.preventDefault();
      // Trocar de polo com Tab
      selectedPoleIdx = (selectedPoleIdx + 1) % state.poles.length;
      log(`Controlando p${selectedPoleIdx + 1} via teclado`, 'ok');
      break;
  }
});

// ─── Loop principal ────────────────────────────────────────────────────────────

let holdCounter  = 0;
let prevClassify = '';
let lastInstability = 0;

function gameLoop() {
  if (state.gameOver) return;

  const instability = instabilityIndex(state.poles);

  // Velocidade do sweep aumenta com instabilidade
  const sweepRate = SWEEP_SPEED * (1 + instability * 2.5);
  state.sweepAngle = (state.sweepAngle + sweepRate * 0.016) % (Math.PI * 2);

  // Desenha
  drawRadar(instability);
  updatePanel(instability);

  // Atualiza áudio
  if (state.audioActive) {
    state.audioEngine.update(instability, state.poles);
  }

  // Logs dinâmicos
  const cls = state.poles[0].classify();
  if (cls !== prevClassify) {
    prevClassify = cls;
    if (cls === 'unstable')   log('⚠ POLO FORA DO CÍRCULO — SISTEMA DIVERGINDO', 'err');
    else if (cls === 'resonance') log('◈ Polo na zona de ressonância — Q elevado', 'warn');
    else if (cls === 'edge')  log('◇ Polo aproximando-se da borda crítica', 'warn');
    else                       log('✓ Sistema estabilizado — polo em região de convergência', 'ok');
  }

  // Game over se polo sair do círculo (fase 1 e 2)
  const phase = PHASES[state.phase];
  if (state.phase < 2 && instability >= 1.0) {
    if (!state.gameOver) triggerGameOver();
    return;
  }

  // Verificar condição de vitória
  if (phase.targetCheck(state.poles)) {
    holdCounter++;
    if (holdCounter >= phase.targetHold && !state.phaseSolved) {
      state.phaseSolved = true;
      triggerPhaseClear();
      return;
    }
  } else {
    // Fase 3: se sair do círculo = game over
    if (state.phase === 2 && instability >= 1.0) {
      triggerGameOver();
      return;
    }
    holdCounter = 0;
  }

  lastInstability = instability;
  state.animFrameId = requestAnimationFrame(gameLoop);
}

// ─── Eventos de fase ─────────────────────────────────────────────────────────

function triggerGameOver() {
  state.gameOver = true;
  cancelAnimationFrame(state.animFrameId);
  if (state.audioActive) state.audioEngine.playFail();

  // Treme a tela
  document.body.classList.add('shake');
  setTimeout(() => document.body.classList.remove('shake'), 400);

  // Aguardar 1 segundo antes de mostrar a mensagem de colapso
  setTimeout(() => {
    log('✗ COLAPSO DO SISTEMA — polo fora da região de convergência', 'err');

    showOverlay(
      '⚠ COLAPSO',
      'A singularidade cruzou o círculo unitário. A função de transferência H(z) divergiu — ' +
      'o sistema entrou em colapso. Tente novamente.',
      'TENTAR NOVAMENTE',
      () => initPhase(state.phase)
    );
  }, 1000);
}

function triggerPhaseClear() {
  cancelAnimationFrame(state.animFrameId);
  if (state.audioActive) state.audioEngine.playSuccess();
  log(`✓ FASE ${state.phase + 1} CONCLUÍDA`, 'ok');

  const next = state.phase + 1;
  if (next >= PHASES.length) {
    showOverlay(
      '✓ MISSÃO CONCLUÍDA',
      'Todas as singularidades foram controladas. O sistema está estável.\n\n' +
      'A posição dos polos no plano complexo determina completamente o ' +
      'comportamento de H(z) — e, por extensão, de qualquer sistema discreto ' +
      'modelado por uma função de transferência racional.',
      'JOGAR NOVAMENTE',
      () => initPhase(0)
    );
  } else {
    showOverlay(
      `✓ FASE ${state.phase + 1} OK`,
      PHASES[next].intro,
      'PRÓXIMA FASE',
      () => initPhase(next)
    );
  }
}

function showOverlay(title, body, btnLabel, onContinue) {
  const overlay = document.getElementById('phase-overlay');
  document.getElementById('phase-title').textContent = title;
  document.getElementById('phase-body').textContent  = body;
  document.getElementById('phase-btn').textContent   = btnLabel;
  document.getElementById('phase-btn').onclick = () => {
    overlay.classList.add('hidden');
    onContinue();
  };
  overlay.classList.remove('hidden');
}

// ─── Inicialização de fase ────────────────────────────────────────────────────

function initPhase(phaseIndex) {
  state.phase       = phaseIndex;
  state.gameOver    = false;
  state.phaseSolved = false;
  holdCounter       = 0;
  prevClassify      = '';

  const phase = PHASES[phaseIndex];

  // Criar polos
  state.poles = [new Pole(phase.initialPole.re !== undefined
    ? new Complex(phase.initialPole.re, phase.initialPole.im)
    : phase.initialPole, 'p1', '#ffaa00')];

  // Fase 3 tem segundo polo
  if (phase.initialPole2) {
    state.poles.push(new Pole(
      new Complex(phase.initialPole2.re, phase.initialPole2.im),
      'p2', '#00cfff'
    ));
  }

  // Recalcular H(z)
  state.tf = computeTransferFunction(state.poles);

  // Atualizar UI
  document.getElementById('phase-display').textContent =
    `0${phaseIndex + 1} / 0${PHASES.length}`;
  document.getElementById('mission-text').textContent = phase.mission;

  log(`── FASE ${phaseIndex + 1} INICIADA: ${phase.title}`, '');

  // Iniciar loop
  if (state.animFrameId) cancelAnimationFrame(state.animFrameId);
  state.animFrameId = requestAnimationFrame(gameLoop);
}

// ─── Botões ───────────────────────────────────────────────────────────────────

document.getElementById('btn-audio').addEventListener('click', () => {
  const btn = document.getElementById('btn-audio');
  if (!state.audioActive) {
    state.audioEngine.init();
    state.audioActive = true;
    btn.textContent = '■ DESATIVAR ÁUDIO';
    log('▶ Áudio ativado — filtro IIR em operação', 'ok');
  } else {
    state.audioEngine.stop();
    state.audioEngine = new AudioEngine();
    state.audioActive = false;
    btn.textContent = '▶ ATIVAR ÁUDIO';
    log('■ Áudio desativado', '');
  }
});

document.getElementById('btn-reset').addEventListener('click', () => {
  initPhase(state.phase);
  log('↺ Fase reiniciada', '');
});

// ─── Arranque ─────────────────────────────────────────────────────────────────

// Mostrar tela de introdução
showOverlay(
  'RADAR DE COLAPSO',
  'As singularidades (polos) de H(z) determinam a estabilidade do sistema. ' +
  'Polos dentro do círculo unitário (|z| < 1) garantem convergência. ' +
  'Na borda (|z| ≈ 1), o sistema ressoa. Fora (|z| ≥ 1), diverge.\n\n' +
  'Arraste os polos × no radar para sintonizar o sistema.\n' +
  'Ative o áudio para ouvir as singularidades em ação.',
  'INICIAR MISSÃO',
  () => initPhase(0)
);
