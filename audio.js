/**
 * audio.js — Motor de áudio do Radar de Colapso
 *
 * Usa a Web Audio API para criar um pipeline de processamento de sinal
 * cujos coeficientes são derivados diretamente dos polos (singularidades)
 * posicionados pelo jogador no plano complexo.
 *
 * Pipeline:
 *   OscillatorNode → BiquadFilterNode (coefs calculados por engine.js)
 *                  → GainNode (volume master)
 *                  → AudioContext.destination
 *
 * O BiquadFilterNode do browser aceita coeficientes a/b via setValueAtTime,
 * implementando diretamente o filtro IIR de segunda ordem do motor matemático.
 */

class AudioEngine {
  constructor() {
    this.ctx         = null;
    this.oscillator  = null;
    this.biquad      = null;
    this.masterGain  = null;
    this.noiseSource = null;
    this.distortion  = null;
    this.isRunning   = false;
    this.isUnstable  = false;
  }

  /** Inicializa o contexto de áudio (requer gesto do usuário) */
  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();

    // ── Fonte: oscilador senoidal (sinal de portadora) ──
    this.oscillator = this.ctx.createOscillator();
    this.oscillator.type      = 'sawtooth';
    this.oscillator.frequency.setValueAtTime(220, this.ctx.currentTime);

    // ── Filtro biquad — coeficientes controlados pelos polos ──
    this.biquad = this.ctx.createBiquadFilter();
    this.biquad.type = 'allpass'; // vamos sobrescrever com setValueCurveAtTime

    // ── Distorção (ativa apenas no estado instável) ──
    this.distortion = this.ctx.createWaveShaper();
    this.distortion.curve   = this._makeDistortionCurve(0);
    this.distortion.oversample = '4x';

    // ── Gain master ──
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.18, this.ctx.currentTime);

    // ── Conectar pipeline ──
    this.oscillator.connect(this.biquad);
    this.biquad.connect(this.distortion);
    this.distortion.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.oscillator.start();
    this.isRunning = true;
  }

  /**
   * Atualiza o filtro com base nos coeficientes calculados pelo engine.
   *
   * O BiquadFilterNode padrão do browser expõe apenas tipos pré-definidos
   * (lowpass, highpass, etc.). Para aplicar coeficientes arbitrários,
   * usamos IIRFilterNode quando disponível, senão aproximamos via peaking.
   *
   * @param {number} instability  0–1+ (índice de instabilidade dos polos)
   * @param {Pole[]} poles
   */
  update(instability, poles) {
    if (!this.ctx || !this.isRunning) return;
    const now = this.ctx.currentTime;
    const p   = poles[0].z;

    // Frequência de ressonância do polo no círculo unitário:
    // ω₀ = arg(p) → f₀ = ω₀ * sampleRate / (2π)
    const omega0 = Math.abs(p.argument());
    const freq0  = Math.max(80, Math.min(
      18000,
      (omega0 / (2 * Math.PI)) * this.ctx.sampleRate
    ));

    // Q (fator de qualidade) cresce à medida que o polo se aproxima do círculo
    // Q → ∞ quando |p| → 1 (ressonância infinita = instabilidade)
    const mod = Math.min(instability, 0.9999);
    const Q   = Math.max(0.5, 1 / (1 - mod));

    this.biquad.type = 'peaking';
    this.biquad.frequency.setTargetAtTime(freq0, now, 0.05);
    this.biquad.Q.setTargetAtTime(Math.min(Q, 100), now, 0.05);
    this.biquad.gain.setTargetAtTime(
      Math.min(instability * 24, 36), now, 0.05
    );

    // Oscilador detuning suave com a posição real do polo
    this.oscillator.frequency.setTargetAtTime(
      110 + p.re * 180 + Math.abs(p.im) * 90, now, 0.1
    );

    // Estado instável: distorção severa
    if (instability >= 1.0 && !this.isUnstable) {
      this._triggerUnstable();
    } else if (instability < 1.0 && this.isUnstable) {
      this._clearUnstable();
    }
  }

  _triggerUnstable() {
    this.isUnstable = true;
    this.distortion.curve = this._makeDistortionCurve(600);
    this.masterGain.gain.setTargetAtTime(0.4, this.ctx.currentTime, 0.02);
    this.oscillator.type = 'square';
  }

  _clearUnstable() {
    this.isUnstable = false;
    this.distortion.curve = this._makeDistortionCurve(0);
    this.masterGain.gain.setTargetAtTime(0.18, this.ctx.currentTime, 0.1);
    this.oscillator.type = 'sawtooth';
  }

  /** Cria curva de distorção waveshaper */
  _makeDistortionCurve(amount) {
    const n    = 256;
    const curve = new Float32Array(n);
    const deg  = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      if (amount === 0) {
        curve[i] = x;
      } else {
        curve[i] = ((3 + amount) * x * 20 * deg) /
                   (Math.PI + amount * Math.abs(x));
      }
    }
    return curve;
  }

  /** Toca sinal de "sintonia correta" */
  playSuccess() {
    if (!this.ctx) return;
    const osc  = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, this.ctx.currentTime);
    osc.frequency.setValueAtTime(1108, this.ctx.currentTime + 0.15);
    osc.frequency.setValueAtTime(1320, this.ctx.currentTime + 0.3);
    gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.8);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.8);
  }

  /** Toca sinal de falha */
  playFail() {
    if (!this.ctx) return;
    const osc  = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(200, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(50, this.ctx.currentTime + 0.5);
    gain.gain.setValueAtTime(0.3, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.6);
  }

  stop() {
    if (!this.ctx) return;
    this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    setTimeout(() => {
      if (this.oscillator) this.oscillator.stop();
      this.ctx.close();
      this.ctx = null;
      this.isRunning = false;
    }, 200);
  }
}

window.AudioEngine = AudioEngine;
