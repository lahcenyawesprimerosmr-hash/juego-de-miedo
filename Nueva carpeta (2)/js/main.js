// =============================================================
// main.js — orquestador
// - Inicializa Three.js (scene, camera, renderer)
// - Monta el post-procesado VHS (RGB shift + tape wobble + ruido)
// - Conecta environment + lighting + controls
// - Arranca el bucle, gestiona el evento de susto y el audio ambiental
// =============================================================

// ---------- Error overlay visible (en lugar de "pantalla en negro") ----------
function showFatalError(msg, detail = '') {
  const div = document.createElement('div');
  div.style.cssText = `
    position:fixed; inset:0; z-index:9999;
    background:#0a0a0a; color:#ff6a5a;
    font-family: 'Courier New', monospace; font-size:13px;
    padding:30px; line-height:1.6; white-space:pre-wrap;
    overflow:auto;
  `;
  div.innerHTML =
    `<div style="font-size:20px;color:#c25049;margin-bottom:18px">// ERROR DE INICIALIZACIÓN</div>` +
    `<div style="color:#e6dca0">${msg}</div>` +
    (detail ? `<div style="color:#888;margin-top:14px;font-size:11px">${detail}</div>` : '') +
    `<div style="color:#7aa089;margin-top:24px;font-size:12px">` +
    `Si abriste index.html con doble click, no funcionará por culpa de los ES modules.<br/>` +
    `En la carpeta del proyecto abre una terminal y ejecuta UNO de estos:<br/><br/>` +
    `&nbsp;&nbsp;<b>python -m http.server 8080</b><br/>` +
    `&nbsp;&nbsp;<b>npx serve .</b><br/>` +
    `&nbsp;&nbsp;<b>php -S localhost:8080</b><br/><br/>` +
    `Luego abre <b>http://localhost:8080</b> en el navegador.</div>`;
  document.body.appendChild(div);
}
window.addEventListener('error', (e) => {
  showFatalError(e.message || 'error desconocido', `${e.filename || ''}:${e.lineno || ''}`);
});
window.addEventListener('unhandledrejection', (e) => {
  const msg = (e.reason?.message || String(e.reason || '')).toLowerCase();
  // Filtra errores benignos que no deben mostrarse como fatales
  if (msg.includes('pointer lock') || msg.includes('pointerlock')) {
    e.preventDefault();
    console.warn('[STATIC] ignorado rechazo benigno:', msg);
    return;
  }
  showFatalError('promesa rechazada: ' + (e.reason?.message || e.reason));
});

// Detectar file:// y avisar (los import maps pueden fallar silenciosamente)
if (location.protocol === 'file:') {
  console.warn('[STATIC] estás abriendo el juego desde file:// — usa un servidor local');
}

import * as THREE from 'three';
import { EffectComposer }  from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass }      from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass }      from 'three/addons/postprocessing/ShaderPass.js';

import { createLighting }    from './lighting.js';
import { createEnvironment } from './environment.js';
import { createControls }    from './controls.js';

console.log('[STATIC] three.js r' + THREE.REVISION + ' cargado correctamente');

// Marcar arranque OK y quitar el banner anti-file://
window.__booted = true;
const _bootCheck = document.getElementById('boot-check');
if (_bootCheck) _bootCheck.remove();

// ============== Renderer + escena ==============
const canvas = document.getElementById('game-canvas');

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,         // PS1 = sin AA
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(1);          // siempre 1 — el RES_SCALE manda la resolución real
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = false;     // desactivado para perf + compat
// renderer.shadowMap.type = THREE.PCFShadowMap;

// Resolución interna — sube para mejor visibilidad / nitidez.
const RES_SCALE = 0.85;
let _w = 0, _h = 0;
function applyResScale() {
  _w = Math.floor(window.innerWidth  * RES_SCALE);
  _h = Math.floor(window.innerHeight * RES_SCALE);
  renderer.setSize(_w, _h, false);
  canvas.style.width  = '100%';
  canvas.style.height = '100%';
}
applyResScale();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a3038);
// Niebla mínima — visibilidad clara en todo el escenario.
scene.fog = new THREE.FogExp2(0x2a3038, 0.012);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 60);

// ============== Módulos ==============
const env       = createEnvironment(scene);
const lighting  = createLighting(scene, camera);
const controls  = createControls(camera, canvas, env.colliders, env.interactables);

// Linterna togglable con F
controls.setFlashlightToggle(() => lighting.toggle());

// (HUD ahora se gestiona via objeto `dom` definido más abajo)

// ============== Post-procesado VHS ==============
const composer = new EffectComposer(renderer);
// Mismas dimensiones que renderer.setSize — sin doble pixelRatio
composer.setSize(_w, _h);
composer.addPass(new RenderPass(scene, camera));

const VHSShader = {
  uniforms: {
    tDiffuse:    { value: null },
    uTime:       { value: 0 },
    uAberration: { value: 0.0022 },
    uDesat:      { value: 0.15 },    // casi sin desaturar
    uNoise:      { value: 0.04 },
    uVignette:   { value: 0.35 },    // viñeta muy suave
    uGlitch:     { value: 0.0 },     // 0..1, sube al susto
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAberration;
    uniform float uDesat;
    uniform float uNoise;
    uniform float uVignette;
    uniform float uGlitch;
    varying vec2 vUv;

    float rand(vec2 co){ return fract(sin(dot(co, vec2(12.9898,78.233))) * 43758.5453); }

    void main() {
      vec2 uv = vUv;

      // Tape wobble: leve desplazamiento horizontal en función de y + tiempo
      float wob = sin(uv.y * 220.0 + uTime * 4.0) * 0.0009;
      wob += sin(uv.y * 70.0  + uTime * 1.3) * 0.0014;
      uv.x += wob;

      // Glitch barrido vertical ocasional (uGlitch sube en sustos)
      float band = step(0.985, sin(uv.y * 6.0 + uTime * 2.0));
      uv.x += band * 0.05 * uGlitch * (rand(vec2(uTime, uv.y)) - 0.5);

      // Chromatic aberration radial: más fuerte cerca de los bordes
      vec2 dir = uv - 0.5;
      float dist = length(dir);
      vec2 n = normalize(dir + 1e-5);
      float ca = uAberration * (0.4 + dist * 1.4) + uGlitch * 0.012;
      float r = texture2D(tDiffuse, uv - n * ca).r;
      float g = texture2D(tDiffuse, uv).g;
      float b = texture2D(tDiffuse, uv + n * ca).b;
      vec3 col = vec3(r, g, b);

      // Desaturación + tinte frío
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(lum), uDesat);
      col *= vec3(0.90, 1.00, 0.97);

      // Pequeño contraste, sin "comernos" los negros
      col = pow(col, vec3(1.05));

      // Viñeta
      float vig = smoothstep(0.85, 0.20, dist);
      col *= mix(1.0, vig, uVignette);

      // Ruido animado
      float nz = (rand(uv * (uTime * 0.001 + 1.0)) - 0.5) * uNoise;
      col += nz;

      // Línea de tracking que cae lentamente
      float trackY = fract(uTime * 0.07);
      float trackLine = smoothstep(0.012, 0.0, abs(uv.y - trackY));
      col += trackLine * 0.06;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const vhsPass = new ShaderPass(VHSShader);
vhsPass.renderToScreen = true;
composer.addPass(vhsPass);

// ============== Audio ambiental procedural (drone + viento) ==============
let ambientAudio = null;
function startAmbientAudio() {
  if (ambientAudio) return;
  const ac = controls.audio.getContext();

  // Drone: dos osciladores bajos detuneados + un poco de ruido filtrado
  const droneGain = ac.createGain();
  droneGain.gain.value = 0.0;

  const osc1 = ac.createOscillator();
  osc1.type = 'sawtooth';
  osc1.frequency.value = 41;          // E1 bajísimo

  const osc2 = ac.createOscillator();
  osc2.type = 'sawtooth';
  osc2.frequency.value = 41 * 1.005;  // levísimamente detuneado

  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 220;
  lp.Q.value = 4;

  // Ruido rosa (aprox) para añadir "aire"
  const noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const ndata = noiseBuf.getChannelData(0);
  let b0=0,b1=0,b2=0;
  for (let i = 0; i < ndata.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.0990460;
    b1 = 0.96300 * b1 + white * 0.2965164;
    b2 = 0.57000 * b2 + white * 1.0526913;
    ndata[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
  }
  const noiseSrc = ac.createBufferSource();
  noiseSrc.buffer = noiseBuf;
  noiseSrc.loop = true;

  const noiseFilt = ac.createBiquadFilter();
  noiseFilt.type = 'bandpass';
  noiseFilt.frequency.value = 800;
  noiseFilt.Q.value = 0.6;

  const noiseGain = ac.createGain();
  noiseGain.gain.value = 0.05;

  osc1.connect(lp);
  osc2.connect(lp);
  lp.connect(droneGain).connect(ac.destination);

  noiseSrc.connect(noiseFilt).connect(noiseGain).connect(ac.destination);

  osc1.start();
  osc2.start();
  noiseSrc.start();

  // Fade-in
  droneGain.gain.linearRampToValueAtTime(0.18, ac.currentTime + 4);

  // LFO sutil sobre el filtro para que respire
  const lfo = ac.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ac.createGain();
  lfoGain.gain.value = 80;
  lfo.connect(lfoGain).connect(lp.frequency);
  lfo.start();

  ambientAudio = { droneGain, noiseGain, ac };

  // Lanza también los sonidos ambientales aleatorios (crujidos, golpes, pasos lejanos)
  startRandomAmbientSounds(ac);
}

// =============================================================
// Sonidos ambientales aleatorios — crean tensión cuando estás quieto.
// Cada 8-32 segundos se dispara uno de los siguientes a través de WebAudio:
//   - crujido de madera (la casa "asentándose")
//   - golpe lejano (otro habitante de la casa)
//   - pasos arrastrados a lo lejos
//   - susurro/aliento muy bajo
// =============================================================
let ambientLoopHandle = null;
function startRandomAmbientSounds(ac) {
  if (ambientLoopHandle) return;

  function playCreak() {
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    const f0 = 180 + Math.random() * 220;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.linearRampToValueAtTime(f0 * (1.3 + Math.random() * 0.4), now + 0.6 + Math.random() * 0.4);

    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f0 * 2.2;
    bp.Q.value = 8;

    const g = ac.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.05, now + 0.15);
    g.gain.linearRampToValueAtTime(0.0,  now + 1.0);

    osc.connect(bp).connect(g).connect(ac.destination);
    osc.start(now); osc.stop(now + 1.1);
  }

  function playDistantThump() {
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(75, now);
    osc.frequency.exponentialRampToValueAtTime(35, now + 0.5);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 200;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    osc.connect(lp).connect(g).connect(ac.destination);
    osc.start(now); osc.stop(now + 0.8);
  }

  function playWoodCrack() {
    const now = ac.currentTime;
    const bufSize = Math.floor(ac.sampleRate * 0.15);
    const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / bufSize * 9);
    }
    const src = ac.createBufferSource(); src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500 + Math.random() * 400;
    bp.Q.value = 5;
    const g = ac.createGain();
    g.gain.value = 0.07;
    src.connect(bp).connect(g).connect(ac.destination);
    src.start(now);
  }

  function playDistantSteps() {
    const now = ac.currentTime;
    // 3-5 pasos atenuados, lentos
    const stepCount = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < stepCount; i++) {
      const t = now + i * (0.55 + Math.random() * 0.2);
      const bufSize = Math.floor(ac.sampleRate * 0.09);
      const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let k = 0; k < bufSize; k++) {
        d[k] = (Math.random() * 2 - 1) * Math.exp(-k / bufSize * 14);
      }
      const src = ac.createBufferSource(); src.buffer = buf;
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 180;
      const g = ac.createGain();
      g.gain.value = 0.045;
      src.connect(lp).connect(g).connect(ac.destination);
      src.start(t);
    }
  }

  function playBreath() {
    const now = ac.currentTime;
    const bufSize = Math.floor(ac.sampleRate * 1.4);
    const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      const env = Math.sin(Math.PI * (i / bufSize));
      d[i] = (Math.random() * 2 - 1) * env * 0.6;
    }
    const src = ac.createBufferSource(); src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 1.4;
    const g = ac.createGain();
    g.gain.value = 0.035;
    src.connect(bp).connect(g).connect(ac.destination);
    src.start(now);
  }

  function scheduleNext() {
    const delay = 8 + Math.random() * 24; // 8-32 s
    ambientLoopHandle = setTimeout(() => {
      const r = Math.random();
      if      (r < 0.35) playCreak();
      else if (r < 0.55) playDistantThump();
      else if (r < 0.75) playWoodCrack();
      else if (r < 0.92) playDistantSteps();
      else               playBreath();
      scheduleNext();
    }, delay * 1000);
  }
  scheduleNext();
}

function playScareStinger() {
  const ac = controls.audio.getContext();
  const now = ac.currentTime;

  // Boom sub
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(120, now);
  osc.frequency.exponentialRampToValueAtTime(28, now + 1.2);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0, now);
  g.gain.linearRampToValueAtTime(0.45, now + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
  osc.connect(g).connect(ac.destination);
  osc.start(now); osc.stop(now + 1.5);

  // Ruido de aire / corte de cinta
  const bufSize = Math.floor(ac.sampleRate * 0.6);
  const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    const t = i / bufSize;
    d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 3.5);
  }
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filt = ac.createBiquadFilter();
  filt.type = 'highpass';
  filt.frequency.value = 1500;
  const ng = ac.createGain();
  ng.gain.value = 0.2;
  src.connect(filt).connect(ng).connect(ac.destination);
  src.start(now);
}

// =============================================================
// Grito de chica — versión PRO. Cadena:
//   3 osciladores (2 sawtooth + 1 square al doble de frecuencia para harshness)
//   → vibrato 7 Hz ±42 Hz + warble 14 Hz en amplitud
//   → cadena de 3 formantes vocálicos (880 / 1850 / 2800 Hz)
//   → high-shelf + saturación tanh oversample 4×
//   → split: 70% directo + 30% reverb por convolución (IR procedural)
//   Capa de aire: ruido modulado con filtro bandpass que barre 2.2→3.5 kHz
// =============================================================

// Reverb compartido (lazy-init) para varios efectos
let _scareReverb = null;
function getReverb(ac) {
  if (_scareReverb && _scareReverb.context === ac) return _scareReverb;
  const len = ac.sampleRate * 1.2; // 1.2 s de cola
  const ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Cola exponencial con ruido + early reflection en los primeros 30 ms
      const early = i < ac.sampleRate * 0.03 ? Math.random() * 0.4 : 0;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.3) + early;
    }
  }
  const conv = ac.createConvolver();
  conv.buffer = ir;
  _scareReverb = conv;
  return conv;
}

function playGirlScream(volume = 1.0) {
  const ac = controls.audio.getContext();
  if (ac.state === 'suspended') ac.resume();
  const now = ac.currentTime;
  const dur = 1.9;

  // === Bus master ===
  const master = ac.createGain();
  master.gain.setValueAtTime(0.0, now);
  master.gain.linearRampToValueAtTime(0.95 * volume, now + 0.04);
  master.gain.linearRampToValueAtTime(0.85 * volume, now + 1.4);
  master.gain.exponentialRampToValueAtTime(0.001,    now + dur);
  master.connect(ac.destination);

  // === Reverb send (compartido) ===
  const reverb = getReverb(ac);
  const revGain = ac.createGain();
  revGain.gain.value = 0.35 * volume;
  reverb.connect(revGain).connect(master);

  // === Saturador (tanh, oversample 4×) ===
  const shaper = ac.createWaveShaper();
  const curve = new Float32Array(2048);
  for (let i = 0; i < 2048; i++) {
    const x = (i - 1024) / 1024;
    curve[i] = Math.tanh(x * 5.5);
  }
  shaper.curve = curve;
  shaper.oversample = '4x';
  shaper.connect(master);
  shaper.connect(reverb); // duplicate send a la convolución

  // === Cadena de formantes (3 picos + high-shelf) ===
  const f1 = ac.createBiquadFilter();
  f1.type = 'peaking'; f1.frequency.value = 880;  f1.Q.value = 4;   f1.gain.value = 16;
  const f2 = ac.createBiquadFilter();
  f2.type = 'peaking'; f2.frequency.value = 1850; f2.Q.value = 3.5; f2.gain.value = 12;
  const f3 = ac.createBiquadFilter();
  f3.type = 'peaking'; f3.frequency.value = 2800; f3.Q.value = 4;   f3.gain.value = 8;
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 280;
  const hs = ac.createBiquadFilter();
  hs.type = 'highshelf'; hs.frequency.value = 4000; hs.gain.value = 6;
  hp.connect(f1).connect(f2).connect(f3).connect(hs).connect(shaper);

  // === 3 osciladores: 2 sawtooth + 1 square al doble (harshness) ===
  const o1 = ac.createOscillator(); o1.type = 'sawtooth';
  const o2 = ac.createOscillator(); o2.type = 'sawtooth';
  const o3 = ac.createOscillator(); o3.type = 'square';

  // Contorno de pitch (sube → sostén con micro-bumps → caída final)
  const f0 = 680, peak = 1180;
  function setContour(osc, mul) {
    osc.frequency.setValueAtTime(f0 * mul, now);
    osc.frequency.linearRampToValueAtTime(peak * mul,        now + 0.22);
    osc.frequency.linearRampToValueAtTime(peak * 0.93 * mul, now + 0.55);
    osc.frequency.linearRampToValueAtTime(peak * 1.03 * mul, now + 0.95);
    osc.frequency.linearRampToValueAtTime(peak * 0.88 * mul, now + 1.4);
    osc.frequency.linearRampToValueAtTime(420 * mul,         now + dur);
  }
  setContour(o1, 1.000);
  setContour(o2, 1.015);   // 1.5% detune
  setContour(o3, 2.000);   // octava más arriba (square = ladridos agudos)

  // Vibrato 7 Hz (±42 Hz)
  const vib = ac.createOscillator(); vib.frequency.value = 7;
  const vibAmp = ac.createGain();    vibAmp.gain.value = 42;
  vib.connect(vibAmp);
  vibAmp.connect(o1.frequency);
  vibAmp.connect(o2.frequency);
  vibAmp.connect(o3.frequency);

  // Warble de amplitud 14 Hz
  const warble = ac.createOscillator(); warble.type = 'triangle'; warble.frequency.value = 14;
  const warbleAmp = ac.createGain(); warbleAmp.gain.value = 0.12;
  const warbleBase = ac.createGain(); warbleBase.gain.value = 0.55;
  warble.connect(warbleAmp).connect(warbleBase.gain);

  // Mix de osciladores (el square al 25 % para que no domine)
  const o3Gain = ac.createGain(); o3Gain.gain.value = 0.25;
  o1.connect(warbleBase);
  o2.connect(warbleBase);
  o3.connect(o3Gain).connect(warbleBase);
  warbleBase.connect(hp);

  // === Capa de aire / breath con sweep de filtro ===
  const bufSize = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    const t = i / bufSize;
    const env = 0.3 + 0.7 * Math.sin(Math.PI * Math.pow(t, 0.7));
    data[i] = (Math.random() * 2 - 1) * env;
  }
  const noise = ac.createBufferSource(); noise.buffer = buf;
  const noiseBP = ac.createBiquadFilter();
  noiseBP.type = 'bandpass';
  noiseBP.frequency.setValueAtTime(2200, now);
  noiseBP.frequency.linearRampToValueAtTime(3500, now + 0.6);
  noiseBP.Q.value = 1.4;
  const noiseGain = ac.createGain();
  noiseGain.gain.setValueAtTime(0, now);
  noiseGain.gain.linearRampToValueAtTime(0.28 * volume, now + 0.1);
  noiseGain.gain.linearRampToValueAtTime(0.10 * volume, now + 1.3);
  noiseGain.gain.linearRampToValueAtTime(0,             now + dur);
  noise.connect(noiseBP).connect(noiseGain).connect(shaper);
  noise.connect(noiseBP).connect(noiseGain).connect(reverb);

  // Arrancar
  o1.start(now);    o1.stop(now + dur);
  o2.start(now);    o2.stop(now + dur);
  o3.start(now);    o3.stop(now + dur);
  vib.start(now);   vib.stop(now + dur);
  warble.start(now); warble.stop(now + dur);
  noise.start(now); noise.stop(now + dur);
}

// =============================================================
// SCREAMER — overlay fullscreen al abrir la puerta principal.
// Si existe assets/textures/screamer.jpg lo usamos; si no, fallback
// a una cara procedural dibujada en <canvas>.
// =============================================================
(function setupScreamerFallback() {
  // Si la imagen falla en cargar, la ocultamos para que se vea el canvas
  const img = document.getElementById('screamer-img');
  if (img) {
    img.addEventListener('error', () => { img.style.display = 'none'; });
  }
  // Dibuja la cara procedural en el canvas (siempre — es la capa de debajo)
  const c = document.getElementById('screamer-canvas');
  if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;

  // Fondo negro
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);

  // Cara pálida (alto contraste B&N)
  ctx.fillStyle = '#dad4cb';
  ctx.beginPath();
  ctx.ellipse(W/2, H*0.5, W*0.28, H*0.45, 0, 0, Math.PI*2);
  ctx.fill();

  // Recesión oscura alrededor de los ojos
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.beginPath();
  ctx.ellipse(W*0.39, H*0.42, W*0.11, H*0.13, 0, 0, Math.PI*2);
  ctx.ellipse(W*0.61, H*0.42, W*0.11, H*0.13, 0, 0, Math.PI*2);
  ctx.fill();

  // Cuencas: huecos negros enormes
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(W*0.39, H*0.42, W*0.07, H*0.11, 0, 0, Math.PI*2);
  ctx.ellipse(W*0.61, H*0.42, W*0.07, H*0.11, 0, 0, Math.PI*2);
  ctx.fill();

  // Nariz - sombra triangular
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.moveTo(W*0.5,  H*0.46);
  ctx.lineTo(W*0.46, H*0.64);
  ctx.lineTo(W*0.54, H*0.64);
  ctx.closePath(); ctx.fill();
  // Fosas nasales
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(W*0.475, H*0.64, 7, 12, 0, 0, Math.PI*2);
  ctx.ellipse(W*0.525, H*0.64, 7, 12, 0, 0, Math.PI*2);
  ctx.fill();

  // Boca enorme abierta gritando
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(W*0.5, H*0.78, W*0.13, H*0.12, 0, 0, Math.PI*2);
  ctx.fill();
  // Dientes superiores
  ctx.fillStyle = '#c2bdb2';
  for (let i = -3; i <= 3; i++) {
    ctx.fillRect(W*0.5 + i*22 - 8, H*0.70, 17, 28);
  }
  // Lengua
  ctx.fillStyle = '#3a1a1a';
  ctx.beginPath();
  ctx.ellipse(W*0.5, H*0.80, 38, 22, 0, 0, Math.PI*2);
  ctx.fill();
  // Dientes inferiores
  ctx.fillStyle = '#aaa49a';
  for (let i = -2; i <= 2; i++) {
    ctx.fillRect(W*0.5 + i*22 - 8, H*0.86, 17, 22);
  }

  // Manos a los lados de la cara
  ctx.fillStyle = '#aaa49a';
  // Mano izquierda
  ctx.beginPath();
  ctx.ellipse(W*0.18, H*0.6, W*0.10, H*0.18, -0.2, 0, Math.PI*2);
  ctx.fill();
  // Dedos
  ctx.fillStyle = '#9a948a';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(W*0.15 + i*22, H*0.42, 16, 60);
  }
  // Mano derecha
  ctx.fillStyle = '#aaa49a';
  ctx.beginPath();
  ctx.ellipse(W*0.82, H*0.6, W*0.10, H*0.18, 0.2, 0, Math.PI*2);
  ctx.fill();
  ctx.fillStyle = '#9a948a';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(W*0.68 + i*22, H*0.42, 16, 60);
  }

  // Grano final (B&N de fotocopia mal escaneada)
  const grain = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < grain.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 38;
    grain.data[i]   = Math.max(0, Math.min(255, grain.data[i]   + n));
    grain.data[i+1] = Math.max(0, Math.min(255, grain.data[i+1] + n));
    grain.data[i+2] = Math.max(0, Math.min(255, grain.data[i+2] + n));
  }
  ctx.putImageData(grain, 0, 0);
})();

function triggerScreamer() {
  const overlay = document.getElementById('screamer-overlay');
  if (!overlay) return;

  // Glitch visual + tracking error
  vhsPass.uniforms.uGlitch.value = 1.0;
  document.getElementById('game-root').classList.add('tracking-error');

  // GRITO
  playGirlScream(1.1);

  // Mostrar overlay
  overlay.classList.add('show');

  // Ocultar tras 1.5s
  setTimeout(() => {
    overlay.classList.remove('show');
    vhsPass.uniforms.uGlitch.value = 0.0;
    document.getElementById('game-root').classList.remove('tracking-error');
    // Mensaje en subtítulos
    const sub = document.getElementById('subtitle');
    sub.textContent = '... no estás solo aquí.';
    sub.classList.remove('hidden');
    setTimeout(() => sub.classList.add('hidden'), 3000);
  }, 1500);
}

// =============================================================
// ESTADO DE JUEGO (inventario, cordura, persecución, etc.)
// =============================================================
const game = {
  // Inventario / progreso
  inventory: new Set(),     // ids de objetos recogidos
  notesRead: [],            // textos de las notas leídas (en orden)
  hasKey: false,
  // Cordura y stamina (controls maneja stamina, lo leemos)
  sanity: 1.0,
  // Persecución
  chase: {
    active: false,
    timer: 0,
    speed: 3.0,             // m/s — más rápido que el walk del jugador
    catchDistance: 1.15,    // distancia a la que captura
    figurePos: new THREE.Vector3(),
  },
  // Estados de UI
  paused: false,
  journalOpen: false,
  dead: false,
  victorious: false,
  // Apagón
  blackoutUntil: 0,
};

// DOM caches
const dom = {
  batteryBox:     document.getElementById('battery'),
  batteryFill:    document.getElementById('battery-fill'),
  staminaBox:     document.getElementById('stamina'),
  staminaFill:    document.getElementById('stamina-fill'),
  sanityBox:      document.getElementById('sanity'),
  sanityFill:     document.getElementById('sanity-fill'),
  objectiveText:  document.getElementById('objective-text'),
  inventoryPanel: document.getElementById('inventory'),
  inventoryItems: document.getElementById('inventory-items'),
  itemToast:      document.getElementById('item-toast'),
  heartIndicator: document.getElementById('heart-indicator'),
  bloodVignette:  document.getElementById('blood-vignette'),
  hideOverlay:    document.getElementById('hide-overlay'),
  journal:        document.getElementById('journal'),
  journalEntries: document.getElementById('journal-entries'),
  pauseMenu:      document.getElementById('pause-menu'),
  gameOver:       document.getElementById('game-over'),
  goSubtext:      document.getElementById('go-subtext'),
  victoryScreen:  document.getElementById('victory-screen'),
  fadeOverlay:    document.getElementById('fade-overlay'),
  subtitle:       document.getElementById('subtitle'),
};

// -------- HUD helpers --------
function setObjective(text) { dom.objectiveText.textContent = text; }
function showSubtitle(text, ms = 3500) {
  dom.subtitle.textContent = text;
  dom.subtitle.classList.remove('hidden');
  clearTimeout(dom.subtitle._t);
  dom.subtitle._t = setTimeout(() => dom.subtitle.classList.add('hidden'), ms);
}
function showToast(text) {
  dom.itemToast.textContent = text;
  dom.itemToast.classList.remove('hidden');
  // Reinicia la animación
  dom.itemToast.style.animation = 'none';
  void dom.itemToast.offsetWidth;
  dom.itemToast.style.animation = '';
  clearTimeout(dom.itemToast._t);
  dom.itemToast._t = setTimeout(() => dom.itemToast.classList.add('hidden'), 3000);
}

// -------- Inventario --------
const ITEM_LABELS = {
  key_main_door:   'llave oxidada',
  note_bathroom:   'nota del baño',
  note_bedroom:    'nota del dormitorio',
  note_basement:   'texto del altar',
  note_attic:      'dibujo de la niña',
  note_corridor:   'nota del pasillo',
};
function addToInventory(itemId, label = null) {
  if (game.inventory.has(itemId)) return;
  game.inventory.add(itemId);
  if (itemId === 'key_main_door') game.hasKey = true;
  renderInventory();
  showToast('obtenido: ' + (label || ITEM_LABELS[itemId] || itemId));
  playPickupChime();
}
function renderInventory() {
  if (game.inventory.size === 0) {
    dom.inventoryPanel.classList.add('hidden');
    return;
  }
  dom.inventoryPanel.classList.remove('hidden');
  dom.inventoryItems.innerHTML = '';
  for (const id of game.inventory) {
    const div = document.createElement('div');
    div.className = 'item';
    div.textContent = ITEM_LABELS[id] || id;
    if (id === 'key_main_door' && env.figure.userData.doorOpened) div.classList.add('used');
    dom.inventoryItems.appendChild(div);
  }
}

// -------- Diario --------
function addJournalEntry(text) {
  game.notesRead.push(text);
  renderJournal();
}
function renderJournal() {
  if (game.notesRead.length === 0) {
    dom.journalEntries.innerHTML = '<p class="empty">aún no has encontrado nada que leer.</p>';
    return;
  }
  dom.journalEntries.innerHTML = game.notesRead.map(t => `<p class="entry">${t}</p>`).join('');
}
function toggleJournal() {
  if (game.dead || game.victorious) return;
  game.journalOpen = !game.journalOpen;
  dom.journal.classList.toggle('hidden', !game.journalOpen);
  // Congelar mientras esté abierto
  controls.setFrozen(game.journalOpen || game.paused);
}

// -------- Pausa --------
function togglePause() {
  if (game.dead || game.victorious) return;
  // Si el diario está abierto, ESC lo cierra primero
  if (game.journalOpen) { toggleJournal(); return; }
  game.paused = !game.paused;
  dom.pauseMenu.classList.toggle('hidden', !game.paused);
  controls.setFrozen(game.paused);
}

// -------- Esconderse --------
// Si te escondes durante la persecución, el monstruo "pierde el rastro"
// a los ~8 segundos y la chase se desactiva (vuelve a estar pasivo).
let _hideStartedAt = 0;
function enterHide() {
  if (game.dead || game.paused) return;
  controls.setHidden(true);
  dom.hideOverlay.classList.remove('hidden');
  _hideStartedAt = performance.now();
  if (game.chase.active) {
    showSubtitle('aguanta la respiración...', 2500);
  } else {
    showSubtitle('te escondes en la oscuridad...', 2000);
  }
}
function exitHide() {
  controls.setHidden(false);
  dom.hideOverlay.classList.add('hidden');
  _hideStartedAt = 0;
}
/**
 * Mientras estés escondido, si pasa suficiente tiempo durante la persecución,
 * el monstruo desiste y se va.
 */
function updateHideLogic(/* dt */) {
  if (!controls.hidden || !game.chase.active) return;
  const secs = (performance.now() - _hideStartedAt) / 1000;
  if (secs > 8) {
    // El monstruo desiste
    showSubtitle('se ha ido... por ahora.', 3500);
    env.figure.visible = false;
    game.chase.active = false;
    // Lo "respawneamos" lejos del jugador para próximos sustos
    env.figure.position.set(0, 0.92, -27);
    // El drone baja
    if (ambientAudio) {
      const t = ambientAudio.ac.currentTime;
      ambientAudio.droneGain.gain.cancelScheduledValues(t);
      ambientAudio.droneGain.gain.linearRampToValueAtTime(0.18, t + 3);
      ambientAudio.noiseGain.gain.linearRampToValueAtTime(0.05, t + 3);
    }
    _hideStartedAt = 0;
    setObjective('vuelve a la entrada antes de que vuelva');
    env.unlockExitDoor();
  }
}

// -------- Muerte --------
function triggerDeath(reason = 'te ha encontrado.') {
  if (game.dead) return;
  game.dead = true;
  controls.setDead(true);
  dom.goSubtext.textContent = reason;

  // SCREAMER a pantalla completa con tu imagen + grito + glitch + tracking error
  const overlay = document.getElementById('screamer-overlay');
  if (overlay) overlay.classList.add('show');
  vhsPass.uniforms.uGlitch.value = 1.0;
  document.getElementById('game-root').classList.add('tracking-error');
  playGirlScream(1.2);

  // Tras ~1.8 s ocultamos el screamer y mostramos la pantalla de Game Over
  setTimeout(() => {
    if (overlay) overlay.classList.remove('show');
    document.getElementById('game-root').classList.remove('tracking-error');
    vhsPass.uniforms.uGlitch.value = 0.4; // mantenemos glitch residual hasta reinicio
    dom.gameOver.classList.remove('hidden');
  }, 1800);
}

// -------- Victoria --------
function triggerVictory() {
  if (game.victorious || game.dead) return;
  game.victorious = true;
  controls.setFrozen(true);
  // Fade a blanco-negro y pantalla de victoria
  dom.fadeOverlay.classList.add('dark');
  setTimeout(() => {
    dom.victoryScreen.classList.remove('hidden');
    dom.fadeOverlay.classList.remove('dark');
  }, 1200);
}

// -------- Persecución --------
function startChase() {
  if (game.chase.active) return;
  game.chase.active = true;
  game.chase.timer = 0;
  // Figura aparece al fondo de la sala
  env.figure.position.set(0, 0.92, -27);
  env.figure.visible = true;
  setObjective('¡huye! ¡vuelve a la entrada!');
  // Desbloquea la salida
  env.unlockExitDoor();
  // Audio: drone se intensifica + sirena baja + respiración del monstruo arranca
  rampUpChaseAudio();
  startMonsterBreath();
}
// =============================================================
// SISTEMA DE NAVEGACIÓN DEL MONSTRUO
// - Box3 reutilizable para colisión
// - Waypoints repartidos por la casa para "teleport-recover" cuando se atasca
// - Detección de atasco basada en distancia recorrida en el último ciclo
// =============================================================
const FIGURE_RADIUS = 0.26;
const _figBox = new THREE.Box3();

// Waypoints accesibles (lugares "limpios" en cada habitación)
const MONSTER_WAYPOINTS = [
  // Sala
  new THREE.Vector3( 0, 0.92, -22),
  new THREE.Vector3( 2, 0.92, -25),
  new THREE.Vector3(-2, 0.92, -25),
  // Pasillo principal
  new THREE.Vector3( 0, 0.92, -15),
  new THREE.Vector3( 0, 0.92, -10),
  new THREE.Vector3( 0, 0.92, -5),
  new THREE.Vector3( 0, 0.92, -1),
  // Corredor lateral + dormitorio
  new THREE.Vector3( 3.5, 0.92, -9),
  new THREE.Vector3( 8,   0.92, -9),
  new THREE.Vector3( 9,   0.92, -11),
  // Baño
  new THREE.Vector3(-4, 0.92, -7),
  // Sala TV
  new THREE.Vector3(-8, 0.92, -23),
  // Cocina
  new THREE.Vector3( 8, 0.92, -23),
];

function figureBlocked(fx, fz) {
  _figBox.min.set(fx - FIGURE_RADIUS, 0,   fz - FIGURE_RADIUS);
  _figBox.max.set(fx + FIGURE_RADIUS, 2.0, fz + FIGURE_RADIUS);
  for (const c of env.colliders) {
    if (_figBox.intersectsBox(c)) return true;
  }
  return false;
}

/** Busca el waypoint accesible más cercano al jugador (mínimo 3 m de él). */
function pickWaypointTowardsPlayer() {
  const pp = controls.position;
  const fp = env.figure.position;
  let best = null, bestScore = Infinity;
  for (const wp of MONSTER_WAYPOINTS) {
    const toPlayer = wp.distanceTo(pp);
    const fromFig  = wp.distanceTo(fp);
    if (toPlayer < 2.5) continue;                 // demasiado cerca del jugador
    if (figureBlocked(wp.x, wp.z)) continue;       // ocupado / dentro de un muro
    // Prefiere waypoints cercanos a la figura (menos visualmente raro) que estén
    // claramente más cerca del jugador que la figura ahora.
    const figDist = fp.distanceTo(pp);
    if (toPlayer > figDist - 0.5) continue;        // no acerca, descartado
    const score = toPlayer + fromFig * 0.4;
    if (score < bestScore) { bestScore = score; best = wp; }
  }
  return best;
}

// ============== AUDIO DEL MONSTRUO ==============
// Pasos posicionales con paneo según dirección + capa subgrave.
function playMonsterStep(distance, panX) {
  if (!ambientAudio) return;
  const ac = ambientAudio.ac;
  const now = ac.currentTime;
  // Atenuación distancia (curva inversa)
  const vol = Math.max(0.06, Math.min(0.55, 0.9 / (1 + distance * 0.42)));

  // Cuerpo: ruido marrón filtrado bajo
  const bufSize = Math.floor(ac.sampleRate * 0.28);
  const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < bufSize; i++) {
    const t = i / bufSize;
    const w = Math.random() * 2 - 1;
    last = (last + 0.025 * w) / 1.025;
    data[i] = last * 6 * Math.exp(-t * 9);
  }
  const src = ac.createBufferSource(); src.buffer = buf;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 160; lp.Q.value = 1.3;

  // Capa subgrave
  const sub = ac.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(58, now);
  sub.frequency.exponentialRampToValueAtTime(28, now + 0.15);
  const subG = ac.createGain();
  subG.gain.setValueAtTime(vol * 0.5, now);
  subG.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

  const pan = ac.createStereoPanner();
  pan.pan.value = Math.max(-1, Math.min(1, panX));

  const g = ac.createGain();
  g.gain.value = vol;

  src.connect(lp).connect(g).connect(pan).connect(ac.destination);
  sub.connect(subG).connect(pan);
  src.start(now);
  sub.start(now); sub.stop(now + 0.24);
}

// Respiración continua del monstruo (loop) cuya intensidad sube al acercarse.
let monsterBreath = null;
function startMonsterBreath() {
  if (monsterBreath || !ambientAudio) return;
  const ac = ambientAudio.ac;
  // Ruido marrón looping
  const bufSize = Math.floor(ac.sampleRate * 4);
  const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < bufSize; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;
    data[i] = last * 4.5;
  }
  const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = 340; bp.Q.value = 1.1;

  // LFO simula inhalación/exhalación
  const lfo = ac.createOscillator(); lfo.frequency.value = 0.55;
  const lfoG = ac.createGain(); lfoG.gain.value = 0.5;
  const baseG = ac.createGain(); baseG.gain.value = 0.0;
  lfo.connect(lfoG).connect(baseG.gain);

  // Master que ajustamos según distancia
  const masterG = ac.createGain(); masterG.gain.value = 0;

  src.connect(bp).connect(baseG).connect(masterG).connect(ac.destination);
  src.start(); lfo.start();
  monsterBreath = { masterG, ac };
}
function updateMonsterBreath(dt) {
  if (!monsterBreath || !game.chase.active) {
    if (monsterBreath) {
      const cur = monsterBreath.masterG.gain.value;
      monsterBreath.masterG.gain.value = cur + (0 - cur) * Math.min(1, dt * 4);
    }
    return;
  }
  const dist = distanceToFigure();
  const target = Math.max(0, Math.min(0.4, (9 - dist) / 8 * 0.4));
  const cur = monsterBreath.masterG.gain.value;
  monsterBreath.masterG.gain.value = cur + (target - cur) * Math.min(1, dt * 3);
}

// ============== DETECCIÓN DE SUPERFICIE ==============
// Devuelve el nombre de superficie según la posición del jugador.
function detectSurface(pos) {
  const x = pos.x, z = pos.z;
  // Baño: x=[-7,-1.5], z=[-10,-5]
  if (x >= -7 && x <= -1.5 && z >= -10 && z <= -5) return 'tile';
  // Sótano: x=[18,26], z=[-3,5]
  if (x >= 18 && x <= 26 && z >= -3 && z <= 5) return 'dirt';
  // Buhardilla: x=[18,26], z=[10,18] (madera muy crujiente)
  if (x >= 18 && x <= 26 && z >= 10 && z <= 18) return 'wood';
  // Cocina: x=[5,12], z=[-26,-20] — baldosas también
  if (x >= 5 && x <= 12 && z >= -26 && z <= -20) return 'tile';
  // Sala TV: x=[-12,-5], z=[-26,-20] — alfombra
  if (x >= -12 && x <= -5 && z >= -26 && z <= -20) return 'carpet';
  return 'wood';
}

// ============== CHIME al recoger items ==============
function playPickupChime() {
  if (!ambientAudio) return;
  const ac = ambientAudio.ac;
  const now = ac.currentTime;
  const notes = [659.25, 783.99, 987.77]; // E5, G5, B5
  for (let i = 0; i < notes.length; i++) {
    const t = now + i * 0.07;
    const osc = ac.createOscillator(); osc.type = 'triangle';
    osc.frequency.setValueAtTime(notes[i], t);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.08, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    osc.connect(g).connect(ac.destination);
    osc.start(t); osc.stop(t + 0.42);
  }
}

// Estado para detección de atasco + paso del monstruo
const _chaseInternal = {
  lastPos: new THREE.Vector3(),
  stuckTimer: 0,
  stepDistAccumulator: 0,
};

function updateChase(dt) {
  if (!game.chase.active) return;
  game.chase.timer += dt;

  const fp = env.figure.position;
  const pp = controls.position;
  const dx = pp.x - fp.x;
  const dz = pp.z - fp.z;
  const dist = Math.hypot(dx, dz);

  let spd = game.chase.speed;
  if (controls.hidden) spd *= 0.25;
  spd += Math.min(1.0, game.chase.timer / 30);

  let movedX = false, movedZ = false;
  let realMoveX = 0, realMoveZ = 0;

  if (dist > 0.05) {
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const step = spd * dt;

    // Movimiento axis-separated → deslizar a lo largo de paredes
    if (Math.abs(dirX) > 0.01) {
      const want = dirX * step;
      const newX = fp.x + want;
      if (!figureBlocked(newX, fp.z)) { fp.x = newX; movedX = true; realMoveX = want; }
    }
    if (Math.abs(dirZ) > 0.01) {
      const want = dirZ * step;
      const newZ = fp.z + want;
      if (!figureBlocked(fp.x, newZ)) { fp.z = newZ; movedZ = true; realMoveZ = want; }
    }

    // Rodeo cardinal cuando totalmente atascado
    if (!movedX && !movedZ) {
      const tries = [[step, 0], [-step, 0], [0, step], [0, -step]];
      for (let i = tries.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [tries[i], tries[j]] = [tries[j], tries[i]];
      }
      for (const [tx, tz] of tries) {
        if (!figureBlocked(fp.x + tx, fp.z + tz)) {
          fp.x += tx; fp.z += tz; realMoveX = tx; realMoveZ = tz;
          break;
        }
      }
    }
  }

  // --- Detección de atasco profundo: si en 1.5 s casi no se mueve, teleport ---
  const movedThisFrame = Math.hypot(realMoveX, realMoveZ);
  if (movedThisFrame < spd * dt * 0.3) {
    _chaseInternal.stuckTimer += dt;
    if (_chaseInternal.stuckTimer > 1.5) {
      const wp = pickWaypointTowardsPlayer();
      if (wp) {
        fp.copy(wp);
        _chaseInternal.stuckTimer = 0;
        console.log('[STATIC] monstruo desatascado → waypoint', wp.x.toFixed(1), wp.z.toFixed(1));
      } else {
        // Sin waypoint razonable: damos un margen extra
        _chaseInternal.stuckTimer = -2;
      }
    }
  } else {
    _chaseInternal.stuckTimer = 0;
  }

  // --- Audio: pasos del monstruo cada ~0.9 m de avance real ---
  _chaseInternal.stepDistAccumulator += movedThisFrame;
  if (_chaseInternal.stepDistAccumulator > 0.9) {
    _chaseInternal.stepDistAccumulator = 0;
    // Paneo según dirección relativa a la cámara
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const toMonster = new THREE.Vector3(fp.x - pp.x, 0, fp.z - pp.z);
    const len = toMonster.length() || 1;
    toMonster.divideScalar(len);
    const panX = camRight.dot(toMonster);
    playMonsterStep(dist, panX);
  }

  // Orientación hacia el jugador (solo la caja; el sprite siempre se autobillboardea)
  env.figure.lookAt(pp.x, fp.y, pp.z);

  // ¿Te atrapa?
  if (!controls.hidden && dist < game.chase.catchDistance) {
    triggerDeath('te ha alcanzado.');
  }
}

// ============== CAMERA SHAKE basado en proximidad de la figura ==============
function updateCameraShake() {
  if (game.dead || game.paused || game.victorious) return;
  let intensity = 0;
  if (game.chase.active) {
    const d = distanceToFigure();
    if (d < 7) intensity = (7 - d) / 7 * 0.022;
  }
  // Cordura baja también tiembla
  if (game.sanity < 0.4) intensity += (0.4 - game.sanity) * 0.04;
  if (intensity > 0) {
    camera.position.x += (Math.random() - 0.5) * intensity;
    camera.position.y += (Math.random() - 0.5) * intensity;
    camera.position.z += (Math.random() - 0.5) * intensity;
  }
}
function distanceToFigure() {
  if (!env.figure.visible) return Infinity;
  const fp = env.figure.position, pp = controls.position;
  return Math.hypot(pp.x - fp.x, pp.z - fp.z);
}

// -------- Audio de persecución (intensifica el drone existente) --------
let chaseSiren = null;
function rampUpChaseAudio() {
  if (!ambientAudio) return;
  const ac = ambientAudio.ac;
  const now = ac.currentTime;
  // Sube el drone existente
  ambientAudio.droneGain.gain.linearRampToValueAtTime(0.32, now + 1.5);
  ambientAudio.noiseGain.gain.linearRampToValueAtTime(0.15, now + 1.5);
  // Añade una "sirena" subgrave que sube y baja
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(60, now);
  const lfo = ac.createOscillator();
  lfo.frequency.value = 0.4;
  const lfoGain = ac.createGain();
  lfoGain.gain.value = 25;
  lfo.connect(lfoGain).connect(osc.frequency);
  const g = ac.createGain();
  g.gain.value = 0.0;
  g.gain.linearRampToValueAtTime(0.12, now + 1.5);
  osc.connect(g).connect(ac.destination);
  lfo.start(); osc.start();
  chaseSiren = { osc, lfo, g, ac };
}

// -------- Cordura --------
function updateSanity(dt) {
  if (game.dead) return;
  let drain = 0;
  let regen = 0;
  // Cerca de la figura
  const fd = distanceToFigure();
  if (fd < 6) drain += (6 - fd) * 0.06;
  // Linterna apagada (oscuridad)
  if (!lighting.enabled || lighting.getBattery() < 0.05) drain += 0.025;
  // En persecución la cordura cae más
  if (game.chase.active) drain += 0.04;
  // Regen leve si estás en zona iluminada y la figura está lejos
  if (lighting.enabled && fd > 8 && !game.chase.active) regen = 0.06;

  game.sanity = Math.max(0, Math.min(1, game.sanity + (regen - drain) * dt));
}

// -------- Latido cardíaco (visual + audio) --------
let heartbeatTimer = 0;
function playHeartbeatThump() {
  if (!ambientAudio) return;
  const ac = ambientAudio.ac;
  const now = ac.currentTime;
  for (let i = 0; i < 2; i++) {
    const t = now + i * 0.12;
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(80, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.09);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g).connect(ac.destination);
    osc.start(t); osc.stop(t + 0.22);
  }
}
function updateHeartbeat(dt) {
  // Intensidad: combinación de cordura baja + figura cerca + persecución
  const fd = distanceToFigure();
  let tension = 0;
  if (game.chase.active) tension += 0.5;
  if (fd < 8) tension += (8 - fd) / 8 * 0.5;
  tension += (1 - game.sanity) * 0.4;
  tension = Math.min(1, tension);

  if (tension < 0.15) {
    dom.heartIndicator.classList.add('hidden');
    return;
  }
  dom.heartIndicator.classList.remove('hidden');
  dom.heartIndicator.classList.toggle('fast',   tension > 0.4);
  dom.heartIndicator.classList.toggle('danger', tension > 0.75);

  const interval = 1.5 - tension * 1.1; // de 1.5s a 0.4s
  heartbeatTimer -= dt;
  if (heartbeatTimer <= 0) {
    playHeartbeatThump();
    heartbeatTimer = interval;
  }
}

// -------- Apagón general --------
function triggerBlackout(durationS = 6) {
  game.blackoutUntil = performance.now() / 1000 + durationS;
  lighting.kill(durationS); // también apaga la linterna
  // Reduce ambient drásticamente. Hack: tocamos las luces existentes.
  // (Implementación simple: bajamos la ambient gain con scene.traverse)
  scene.traverse(obj => {
    if (obj.isAmbientLight || obj.isHemisphereLight || obj.isDirectionalLight) {
      obj.userData._origIntensity = obj.intensity;
      obj.intensity *= 0.05;
    }
  });
  showSubtitle('...se va la luz.', 3000);
  setTimeout(() => {
    scene.traverse(obj => {
      if (obj.userData._origIntensity !== undefined) {
        obj.intensity = obj.userData._origIntensity;
        delete obj.userData._origIntensity;
      }
    });
  }, durationS * 1000);
}

// -------- Susurros (audio random posicional aproximado con panner) --------
let nextWhisper = 0;
function scheduleWhispers() {
  if (!ambientAudio) return;
  const ac = ambientAudio.ac;
  const phrases = ['ven...', 'mírame...', 'no salgas...', 'estoy aquí...', '¿me oyes?'];
  function fire() {
    nextWhisper = 12 + Math.random() * 25;
    // Sintetiza un susurro: ruido filtrado + envolvente
    const dur = 0.7 + Math.random() * 0.5;
    const bufSize = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      const t = i / bufSize;
      const env = Math.sin(Math.PI * t);
      d[i] = (Math.random() * 2 - 1) * env * 0.6;
    }
    const src = ac.createBufferSource(); src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700 + Math.random() * 400;
    bp.Q.value = 4;
    // Panner para "venir de un sitio"
    const pan = ac.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 1.6;
    const g = ac.createGain();
    g.gain.value = 0.08;
    src.connect(bp).connect(pan).connect(g).connect(ac.destination);
    src.start();
    // Subtítulo opcional
    if (Math.random() < 0.4) showSubtitle(phrases[Math.floor(Math.random() * phrases.length)], 1500);
  }
  // Loop cada cierto tiempo
  setInterval(() => {
    nextWhisper -= 0.5;
    if (nextWhisper <= 0) fire();
  }, 500);
}

// =============================================================
// WIRING: interactables (nota, llave, teleports, puertas)
// =============================================================
function wireInteractables() {
  for (const obj of env.interactables) {
    const ud = obj.userData;
    // Notas
    if (ud.itemId && ud.itemId.startsWith('note_') && ud.noteText) {
      const originalNoteText = ud.noteText;
      ud.action = () => {
        showSubtitle(originalNoteText, 6500);
        addJournalEntry(originalNoteText);
        addToInventory(ud.itemId);
      };
    }
    // Llave
    if (ud.itemId === 'key_main_door') {
      ud.action = () => {
        addToInventory('key_main_door');
        showSubtitle('una llave oxidada. quizá abra la puerta del fondo.', 4000);
        // Hacer desaparecer del mundo, marcarla como recogida (anti-reaparición)
        obj.visible = false;
        obj.userData.interactable = false;
        obj.userData._pickedUp = true;
        setObjective('abre la puerta del fondo del pasillo');
      };
    }
    // Puertas-teleport (sótano, buhardilla, vueltas)
    if (ud.isTeleport && ud.teleportTo) {
      ud.action = () => {
        const t = ud.teleportTo;
        // Fade a negro
        dom.fadeOverlay.classList.add('dark');
        controls.setFrozen(true);
        setTimeout(() => {
          controls.teleport(t.x, t.y, t.z, t.yaw);
          dom.fadeOverlay.classList.remove('dark');
          setTimeout(() => controls.setFrozen(false), 300);
        }, 500);
      };
    }
  }
}

// Inyecta acción para la nota original (que ya existe con su propia action)
{
  const noteOrig = env.interactables.find(o => o.userData.prompt === 'leer nota' && !o.userData.itemId);
  if (noteOrig) {
    const originalAction = noteOrig.userData.action;
    noteOrig.userData.action = () => {
      originalAction();
      addJournalEntry('"él vino otra vez. no abras la puerta del fondo."');
      addToInventory('note_corridor');
    };
  }
}
wireInteractables();

// =============================================================
// HOOKS DEL ENV
// =============================================================
env.onMainDoorRequiresKey(() => game.hasKey);
env.onHideRequested(() => enterHide());
env.onExitOpened(() => {
  triggerVictory();
});

// El callback de puerta principal: ahora dispara screamer + persecución
function onMainDoorFirstOpen() {
  triggerScreamer();
  setTimeout(() => startChase(), 1500);
}
// (Sustituye el wire ya hecho)
env.onMainDoorOpened(onMainDoorFirstOpen);

// =============================================================
// CONTROLES → callbacks teclas
// =============================================================
controls.setOnTab(toggleJournal);
controls.setOnEscape(togglePause);
controls.setOnHideExit(exitHide);

// =============================================================
// MENÚ DE PAUSA / GAME OVER / VICTORIA → botones
// =============================================================
function bindMenuBtns(rootId) {
  document.getElementById(rootId).querySelectorAll('.menu-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const a = btn.dataset.action;
      if (a === 'resume') togglePause();
      else if (a === 'restart') location.reload();
      else if (a === 'quit')    location.reload();
    });
  });
}
bindMenuBtns('pause-menu');
bindMenuBtns('game-over');
bindMenuBtns('victory-screen');

// =============================================================
// EVENTOS PASIVOS — objetos que se mueven cuando no miras, susto en pasillo
// =============================================================
const passive = {
  corridorFigureShown: false,
  corridorFigureTimer: 20 + Math.random() * 25, // primer aviso a los ~30s
};
function updatePassiveEvents(dt) {
  // Figura al fondo del pasillo de vez en cuando (no la principal, una "ilusión")
  passive.corridorFigureTimer -= dt;
  if (passive.corridorFigureTimer <= 0 && !game.chase.active && !env.figure.visible) {
    passive.corridorFigureTimer = 25 + Math.random() * 35;
    // Solo si el jugador está mirando hacia el pasillo
    if (controls.position.z > -8 && Math.abs(controls.yaw) < 0.4) {
      env.figure.position.set(0, 0.92, -16);
      env.figure.visible = true;
      vhsPass.uniforms.uGlitch.value = 0.5;
      setTimeout(() => {
        env.figure.visible = false;
        vhsPass.uniforms.uGlitch.value = 0.0;
      }, 900);
      // Susurro
      const ac = ambientAudio?.ac;
      if (ac) playHeartbeatThump();
    }
  }
}

// =============================================================
// HUD update
// =============================================================
function updateHud(dt) {
  // Linterna
  const b = lighting.getBattery();
  dom.batteryFill.style.width = (b * 100).toFixed(1) + '%';
  dom.batteryBox.classList.toggle('low', b < 0.25);
  // Stamina
  const s = controls.stamina;
  dom.staminaFill.style.width = (s * 100).toFixed(1) + '%';
  dom.staminaBox.classList.toggle('low', s < 0.25);
  // Sanity
  dom.sanityFill.style.width = (game.sanity * 100).toFixed(1) + '%';
  dom.sanityBox.classList.toggle('low', game.sanity < 0.3);
  // Sangre en bordes (cuando cordura baja)
  if (game.sanity < 0.4 || game.chase.active) {
    dom.bloodVignette.classList.add('show');
  } else {
    dom.bloodVignette.classList.remove('show');
  }
  // Glitch del shader VHS proporcional a (1-sanity) cuando no hay susto activo
  if (!game.chase.active && vhsPass.uniforms.uGlitch.value < 0.3) {
    vhsPass.uniforms.uGlitch.value = (1 - game.sanity) * 0.25;
  }
}

// Apagón aleatorio una sola vez tras unos segundos
setTimeout(() => { if (!game.dead && !game.victorious) triggerBlackout(5); }, 90 * 1000);

// Objetivo inicial — pista clara de a dónde ir
setObjective('registra los cajones del dormitorio... habrá una llave');

// =============================================================
// PERSONALIZACIÓN — sube tu propia imagen para el screamer y el bicho
// Persistencia en localStorage como data-URL base64.
// =============================================================
const CUST_KEYS = {
  screamer: 'static_screamer_img_v1',
  figure:   'static_figure_img_v1',
};

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function applyScreamerImage(dataUrl) {
  const img = document.getElementById('screamer-img');
  if (img) {
    img.style.display = '';
    img.src = dataUrl;
  }
  const prev = document.getElementById('screamer-preview');
  if (prev) prev.innerHTML = `<img src="${dataUrl}" alt="">`;
}
function clearScreamerImage() {
  const img = document.getElementById('screamer-img');
  if (img) { img.style.display = 'none'; img.removeAttribute('src'); }
  const prev = document.getElementById('screamer-preview');
  if (prev) prev.innerHTML = '<span class="cust-empty">— procedural por defecto —</span>';
}

function applyFigureImage(dataUrl) {
  const loader = new THREE.TextureLoader();
  loader.load(dataUrl, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    env.setFigureTexture(tex);
  });
  const prev = document.getElementById('figure-preview');
  if (prev) prev.innerHTML = `<img src="${dataUrl}" alt="">`;
}
function clearFigureImage() {
  env.clearFigureTexture();
  const prev = document.getElementById('figure-preview');
  if (prev) prev.innerHTML = '<span class="cust-empty">— caja oscura por defecto —</span>';
}

// Restaurar al cargar (orden de prioridad):
//   1) localStorage (lo que subió el usuario por el panel)
//   2) si no hay nada, intentar cargar desde el sistema de archivos
//      (assets/textures/screamer.jpg y assets/textures/figure.png)
{
  const s = localStorage.getItem(CUST_KEYS.screamer);
  if (s) applyScreamerImage(s);
  // (el <img> de screamer ya intenta cargar assets/textures/screamer.jpg en HTML
  //  con onerror que lo oculta — no hay que hacer nada extra aquí)

  const f = localStorage.getItem(CUST_KEYS.figure);
  if (f) {
    applyFigureImage(f);
  } else {
    // Fallback en cascada: intenta varios nombres en assets/textures/.
    // Se queda con el primero que cargue con éxito.
    const figureCandidates = [
      'assets/textures/figure.png',
      'assets/textures/monstruo.png',
      'assets/textures/figure.jpg',
      'assets/textures/monstruo.jpg',
    ];
    (function tryNext(i) {
      if (i >= figureCandidates.length) return; // ninguno existió → caja por defecto
      new THREE.TextureLoader().load(
        figureCandidates[i],
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          env.setFigureTexture(tex);
          console.log('[STATIC] bicho cargado desde', figureCandidates[i]);
        },
        undefined,
        () => tryNext(i + 1)
      );
    })(0);
  }
}

// Eventos upload
async function handleUpload(inputId, storageKey, applyFn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      alert('imagen muy grande (>8 MB). usa una más pequeña.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      try { localStorage.setItem(storageKey, dataUrl); }
      catch (err) {
        // QuotaExceeded: la imagen es demasiado grande para localStorage
        console.warn('[STATIC] no se pudo persistir la imagen (cuota):', err.message);
        alert('imagen muy grande para guardar permanentemente. funcionará en esta sesión pero no se recordará al recargar.');
      }
      applyFn(dataUrl);
    } catch (err) {
      console.error('[STATIC] error leyendo imagen:', err);
      alert('no se pudo leer la imagen.');
    }
    input.value = ''; // permite re-subir el mismo archivo
  });
}
handleUpload('upload-screamer', CUST_KEYS.screamer, applyScreamerImage);
handleUpload('upload-figure',   CUST_KEYS.figure,   applyFigureImage);

// Botones de "quitar"
document.querySelectorAll('.cust-btn-clear').forEach(btn => {
  btn.addEventListener('click', () => {
    const which = btn.dataset.clear;
    if (which === 'screamer') {
      localStorage.removeItem(CUST_KEYS.screamer);
      clearScreamerImage();
    } else if (which === 'figure') {
      localStorage.removeItem(CUST_KEYS.figure);
      clearFigureImage();
    }
  });
});

// Abrir / cerrar panel
const custOverlay = document.getElementById('customization');
const openCustBtn = document.getElementById('open-cust-btn');
const closeCustBtn = document.getElementById('close-cust-btn');
if (openCustBtn)  openCustBtn.addEventListener('click', (e) => {
  e.stopPropagation(); // evita iniciar el juego accidentalmente
  custOverlay.classList.remove('hidden');
});
if (closeCustBtn) closeCustBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  custOverlay.classList.add('hidden');
});




// ============== Evento de susto ==============
// Cuando el jugador entra en la sala: parpadeo + apagón 2s + figura aparece
// brevemente en la periferia + glitch en post + stinger.
env.onScare(({ figure, kind }) => {
  // Si la persecución ya está activa, no reposicionamos la figura (la rompería).
  if (game.chase.active) {
    lighting.forceFlicker(0.6);
    return;
  }
  if (kind === 'periphery') {
    lighting.forceFlicker(0.9);
    return;
  }
  // Apagón forzado
  lighting.kill(2.0);
  playScareStinger();

  // Glitch del shader
  vhsPass.uniforms.uGlitch.value = 1.0;
  setTimeout(() => { vhsPass.uniforms.uGlitch.value = 0.0; }, 1500);

  // CSS tracking error
  document.getElementById('game-root').classList.add('tracking-error');
  setTimeout(() => document.getElementById('game-root').classList.remove('tracking-error'), 450);

  // Aparición de la figura en la periferia ~ 1.6s después del apagón inicial
  setTimeout(() => {
    // Coloca la figura a la izquierda del jugador (periférico)
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0,  0).applyQuaternion(camera.quaternion);
    figure.position.set(
      camera.position.x + ahead.x * 4 + right.x * 2.4,
      0.92,
      camera.position.z + ahead.z * 4 + right.z * 2.4
    );
    figure.lookAt(camera.position.x, 0.92, camera.position.z);
    figure.visible = true;

    // GRITO — sincronizado con la aparición de la figura
    playGirlScream(1.0);

    // Subtítulo opcional
    const sub = document.getElementById('subtitle');
    sub.textContent = '...estaba aquí.';
    sub.classList.remove('hidden');
    setTimeout(() => sub.classList.add('hidden'), 2200);

    // Desaparece cuando vuelve la linterna
    setTimeout(() => {
      figure.visible = false;
      lighting.forceFlicker(1.0);
    }, 1500);
  }, 350);
});

// ============== Pantalla de inicio / Pointer lock ==============
const startScreen = document.getElementById('start-screen');
const startBtn    = document.getElementById('start-btn');

function beginGame() {
  startScreen.classList.add('hidden');
  controls.requestLock();
  startAmbientAudio();
  // Susurros se activan ahora que el audio context está vivo
  scheduleWhispers();
}
startBtn.addEventListener('click', beginGame);
startScreen.addEventListener('click', beginGame);

// Re-bloquear con click si el usuario pierde pointer lock
document.addEventListener('click', () => {
  if (startScreen.classList.contains('hidden') && !controls.locked) {
    controls.requestLock();
  }
});

// ============== Resize ==============
window.addEventListener('resize', () => {
  applyResScale();
  composer.setSize(_w, _h);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

// ============== Loop ==============
const clock = new THREE.Clock();
const tcEl  = document.getElementById('timecode');
let tcStart = performance.now();

function formatTC(ms) {
  const total = Math.floor(ms / 1000);
  const hh = String(Math.floor(total / 3600)).padStart(2, '0');
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05); // clamp anti-stutter

  if (!game.paused && !game.journalOpen && !game.dead && !game.victorious) {
    // Actualiza la superficie actual del jugador para el sonido de pasos
    controls.audio.setSurface(detectSurface(controls.position));

    controls.update(dt);
    env.update(dt, controls.position);
    lighting.update(dt);
    updateChase(dt);
    updateSanity(dt);
    updateHeartbeat(dt);
    updatePassiveEvents(dt);
    updateHideLogic(dt);
    updateMonsterBreath(dt);
    updateCameraShake();
  } else {
    controls.update(dt);
  }

  updateHud(dt);

  // Timecode
  tcEl.textContent = formatTC(performance.now() - tcStart);

  // Uniforms del shader
  vhsPass.uniforms.uTime.value += dt;

  composer.render(dt);
  requestAnimationFrame(animate);
}
animate();
