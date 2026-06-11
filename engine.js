/**
 * engine.js — Motor matemático do Radar de Colapso
 *
 * Implementa:
 *   - Representação de números complexos
 *   - Cálculo da função de transferência H(z) a partir de polos
 *   - Avaliação de H(z) no círculo unitário (resposta em frequência)
 *   - Derivação dos coeficientes do filtro IIR de segunda ordem (biquad)
 *   - Classificação do estado de cada singularidade
 */

// ─── Números Complexos ────────────────────────────────────────────────────────

class Complex {
  constructor(re, im) {
    this.re = re;
    this.im = im;
  }

  modulus() {
    return Math.sqrt(this.re * this.re + this.im * this.im);
  }

  argument() {
    return Math.atan2(this.im, this.re);
  }

  // Subtrai outro complexo: (this - other)
  sub(other) {
    return new Complex(this.re - other.re, this.im - other.im);
  }

  // Multiplica por outro complexo
  mul(other) {
    return new Complex(
      this.re * other.re - this.im * other.im,
      this.re * other.im + this.im * other.re
    );
  }

  conjugate() {
    return new Complex(this.re, -this.im);
  }

  toString(decimals = 3) {
    const r = this.re.toFixed(decimals);
    const i = Math.abs(this.im).toFixed(decimals);
    const sign = this.im >= 0 ? '+' : '−';
    return `${r} ${sign} ${i}i`;
  }
}

// ─── Polo ────────────────────────────────────────────────────────────────────

class Pole {
  /**
   * @param {Complex} z  - posição no plano complexo
   * @param {string}  id - identificador
   * @param {string}  color - cor para renderização
   */
  constructor(z, id, color = '#ffaa00') {
    this.z     = z;
    this.id    = id;
    this.color = color;
  }

  modulus() { return this.z.modulus(); }

  /**
   * Classifica a singularidade pelo módulo:
   *   'stable'    → |z| < 0.85  (bem dentro do círculo)
   *   'edge'      → 0.85 ≤ |z| < 1.0 (zona de ressonância)
   *   'resonance' → |z| ≈ 1.0 ± 0.05 (na borda)
   *   'unstable'  → |z| ≥ 1.0 (fora — diverge)
   */
  classify() {
    const m = this.modulus();
    if (m > 1.0)        return 'unstable';
    if (m >= 0.93)      return 'resonance';
    if (m >= 0.78)      return 'edge';
    return 'stable';
  }
}

// ─── Sistema H(z) ─────────────────────────────────────────────────────────────

/**
 * Dado um array de Poles, calcula os coeficientes do filtro IIR.
 *
 * Para dois polos conjugados p e p* (o caso de cada fase deste jogo):
 *   H(z) = 1 / [(z - p)(z - p*)]
 *         = 1 / [z² − 2·Re(p)·z + |p|²]
 *
 * Em forma de filtro biquad direto (coeficientes a):
 *   a1 = −2·Re(p)
 *   a2 = |p|²
 *
 * Os coeficientes b (numerador) são [1, 0, 0] — ganho unitário.
 *
 * @param {Pole[]} poles
 * @returns {{ b: number[], a: number[], poles: Pole[] }}
 */
function computeTransferFunction(poles) {
  // Trabalha com o primeiro par de polos conjugados
  const p = poles[0].z;

  const a1 = -2 * p.re;
  const a2 = p.re * p.re + p.im * p.im; // |p|²

  return {
    b: [1, 0, 0],          // numerador: 1
    a: [1, a1, a2],        // denominador: z² + a1·z + a2
    poles
  };
}

/**
 * Avalia |H(e^{jω})| para ω ∈ [0, π] — resposta em magnitude no círculo unitário.
 * Retorna array de { freq, magnitude }.
 *
 * @param {{ b: number[], a: number[] }} tf
 * @param {number} nPoints
 */
function frequencyResponse(tf, nPoints = 256) {
  const result = [];
  for (let k = 0; k < nPoints; k++) {
    const omega = (k / (nPoints - 1)) * Math.PI;
    // z = e^{jω} = cos(ω) + j·sin(ω)
    const z  = new Complex(Math.cos(omega), Math.sin(omega));
    const z2 = z.mul(z);

    // Numerador: b0·z² + b1·z + b2
    const numRe = tf.b[0] * z2.re + tf.b[1] * z.re + tf.b[2];
    const numIm = tf.b[0] * z2.im + tf.b[1] * z.im;

    // Denominador: z² + a1·z + a2
    const denRe = z2.re + tf.a[1] * z.re + tf.a[2];
    const denIm = z2.im + tf.a[1] * z.im;

    const denMod2 = denRe * denRe + denIm * denIm;
    const numMod  = Math.sqrt(numRe * numRe + numIm * numIm);
    const magnitude = denMod2 < 1e-12 ? 999 : numMod / Math.sqrt(denMod2);

    result.push({ freq: omega / Math.PI, magnitude });
  }
  return result;
}

/**
 * Calcula um "índice de instabilidade" global do sistema (0–1+).
 * Baseia-se no módulo do polo mais próximo de (ou além de) |z|=1.
 *
 * @param {Pole[]} poles
 * @returns {number} 0 = muito estável, 1 = na borda, >1 = instável
 */
function instabilityIndex(poles) {
  return Math.max(...poles.map(p => p.modulus()));
}

/**
 * Formata a função H(z) como strings legíveis para o painel.
 * @param {{ a: number[] }} tf
 * @returns {{ num: string, den: string }}
 */
function formatHZ(tf) {
  const a1 = tf.a[1];
  const a2 = tf.a[2];
  const sign1 = a1 >= 0 ? '+' : '−';
  const sign2 = a2 >= 0 ? '+' : '−';
  return {
    num: '1',
    den: `z² ${sign1} ${Math.abs(a1).toFixed(3)}z ${sign2} ${Math.abs(a2).toFixed(3)}`
  };
}

// Exporta para uso global (sem módulos ES para manter JS puro)
window.Complex    = Complex;
window.Pole       = Pole;
window.computeTransferFunction = computeTransferFunction;
window.frequencyResponse       = frequencyResponse;
window.instabilityIndex        = instabilityIndex;
window.formatHZ                = formatHZ;
