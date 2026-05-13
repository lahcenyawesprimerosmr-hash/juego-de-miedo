// =============================================================
// lighting.js
// Toda la iluminación del juego: ambiental muy tenue + linterna
// (SpotLight con cookie procedural, smooth-lerp respecto a la
// cámara, parpadeo aleatorio y batería).
// =============================================================

import * as THREE from 'three';

/**
 * Inicializa la iluminación de la escena.
 * @param {THREE.Scene}  scene
 * @param {THREE.Camera} camera
 * @returns API { update(dt), forceFlicker(seconds), kill(seconds),
 *                toggle(), setBattery(0..1), getBattery(), flashlight }
 */
export function createLighting(scene, camera) {
  // ---------- AMBIENTAL ----------
  // MODO BRILLO ALTO — se ve perfectamente. Si quieres recuperar
  // atmósfera de oscuridad total, baja ambient a ~0.4 y hemi a ~0.2.
  const ambient = new THREE.AmbientLight(0xb0b8c0, 3.0);
  scene.add(ambient);

  const hemi = new THREE.HemisphereLight(0xc0c8d0, 0x404850, 1.6);
  scene.add(hemi);

  // Luz direccional cenital — da volumen y asegura que NADA quede
  // a oscuras aunque la linterna esté apagada.
  const sun = new THREE.DirectionalLight(0xdde2e6, 0.9);
  sun.position.set(2, 8, 2);
  scene.add(sun);

  // ---------- LINTERNA ----------
  const flashlight = new THREE.SpotLight(
    0xfff1c2,     // luz cálida sucia
    14.0,         // intensity
    20,           // distance
    Math.PI / 6,  // angle (~30º half-cone, ~60º total — más usable)
    0.55,         // penumbra
    1.4           // decay
  );

  // Cookie / mapa de proyección — da textura al haz (lente sucia).
  flashlight.map = createCookieTexture();
  // Shadows desactivados: el shadowmap dinámico era el cuello de botella
  // de rendimiento y en ciertos drivers / GPUs integradas salía la escena
  // entera en negro. Si tu equipo va sobrado puedes ponerlo a true.
  flashlight.castShadow = false;

  // El SpotLight necesita un target. Lo manejamos manualmente para el lerp.
  scene.add(flashlight);
  scene.add(flashlight.target);

  // Aimer: un Object3D cuya orientación persigue la de la cámara con retraso.
  // De esa orientación derivamos la posición del target del foco.
  const aimer = new THREE.Object3D();
  scene.add(aimer);

  // Estado de parpadeo / batería / encendido
  const state = {
    enabled: true,
    baseIntensity: 14.0,
    currentIntensity: 14.0,
    flickerUntil: 0,     // tiempo absoluto en que termina un flicker forzado
    forcedKillUntil: 0,  // apagón forzado (por trigger de susto)
    nextRandomFlick: 0,  // timestamp del próximo flicker aleatorio
    battery: 1.0,        // 0..1
    drainPerSec: 0.012,  // muy lenta
    time: 0,
  };

  /** Apaga la linterna durante `seconds` segundos (evento de susto). */
  function kill(seconds = 2) {
    state.forcedKillUntil = state.time + seconds;
  }

  /** Fuerza un parpadeo nervioso durante `seconds`. */
  function forceFlicker(seconds = 1.2) {
    state.flickerUntil = state.time + seconds;
  }

  function toggle() {
    if (state.battery <= 0) return;
    state.enabled = !state.enabled;
  }

  function setBattery(v) { state.battery = Math.max(0, Math.min(1, v)); }
  function getBattery() { return state.battery; }

  // Vector temporal reutilizable
  const _camPos = new THREE.Vector3();
  const _targetWorld = new THREE.Vector3();
  const _forward = new THREE.Vector3();
  const _tmpQuat = new THREE.Quaternion();

  /**
   * Update loop. dt = delta time (s).
   */
  function update(dt) {
    state.time += dt;

    // --- Drenado de batería sólo si está encendida ---
    if (state.enabled && state.battery > 0) {
      state.battery = Math.max(0, state.battery - state.drainPerSec * dt);
      if (state.battery === 0) state.enabled = false;
    }

    // --- Smooth-lerp: el aimer persigue la orientación de la cámara ---
    // Factor de "pereza" — más bajo = más retraso.
    const lerpFactor = 1 - Math.pow(0.0015, dt);
    camera.getWorldQuaternion(_tmpQuat);
    aimer.quaternion.slerp(_tmpQuat, lerpFactor);

    // Posición del foco = cámara (linterna en mano).
    camera.getWorldPosition(_camPos);
    flashlight.position.copy(_camPos);
    // Pequeño offset hacia abajo-derecha para que parezca empuñada.
    flashlight.position.y -= 0.15;

    // Target = punto a 8m al frente del aimer.
    _forward.set(0, 0, -1).applyQuaternion(aimer.quaternion);
    _targetWorld.copy(_camPos).add(_forward.multiplyScalar(8));
    flashlight.target.position.copy(_targetWorld);
    flashlight.target.updateMatrixWorld();

    // --- Encendido / apagado / parpadeo ---
    let intensity = 0;

    const killed = state.time < state.forcedKillUntil;
    const flickering = state.time < state.flickerUntil;

    if (state.enabled && !killed && state.battery > 0) {
      let base = state.baseIntensity;

      // Reducción según batería baja
      if (state.battery < 0.25) base *= 0.4 + state.battery * 2.4;

      // Parpadeo aleatorio "natural" cada cierto tiempo
      if (state.time > state.nextRandomFlick) {
        state.nextRandomFlick = state.time + 4 + Math.random() * 8;
        state.flickerUntil = state.time + 0.15 + Math.random() * 0.4;
      }

      if (flickering || state.time < state.flickerUntil) {
        // Ruido alto: la linterna tartamudea
        const n = Math.random();
        intensity = base * (n < 0.25 ? 0.0 : 0.4 + Math.random() * 0.8);
      } else {
        // Estado calmado: pequeño breathing
        const breathe = 0.95 + Math.sin(state.time * 4.0) * 0.025
                              + (Math.random() - 0.5) * 0.04;
        intensity = base * breathe;
      }
    } else {
      intensity = 0;
    }

    // Suavizado de la intensidad final (evita pops)
    state.currentIntensity += (intensity - state.currentIntensity) * Math.min(1, dt * 25);
    flashlight.intensity = state.currentIntensity;
  }

  return {
    flashlight,
    update,
    forceFlicker,
    kill,
    toggle,
    setBattery,
    getBattery,
    get enabled() { return state.enabled; },
  };
}

// -------------------------------------------------------------
// Cookie procedural para la linterna.
// Un círculo radial suave con manchas que simulan lente sucia.
// -------------------------------------------------------------
function createCookieTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');

  // Fondo negro
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);

  // Halo radial principal
  const cx = size / 2, cy = size / 2;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, size / 2);
  grad.addColorStop(0.00, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,250,220,0.7)');
  grad.addColorStop(0.85, 'rgba(255,240,200,0.05)');
  grad.addColorStop(1.00, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Manchas / suciedad / pelusas en la lente
  ctx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 90; i++) {
    const r = Math.random() * 9 + 1;
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = Math.random() * 0.35;
    ctx.fillStyle = `rgba(0,0,0,${a})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Algunas líneas finas tipo rayón
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(Math.random() * size, Math.random() * size);
    ctx.lineTo(Math.random() * size, Math.random() * size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}
