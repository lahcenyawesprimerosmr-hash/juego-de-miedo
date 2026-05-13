// =============================================================
// controls.js
// Controles FPS: pointer-lock para el ratón, WASD + Shift,
// detección de colisiones AABB simple, head-bobbing,
// raycaster de interacción y audio procedural de pasos.
// =============================================================

import * as THREE from 'three';

const PLAYER_HEIGHT = 1.65;
const PLAYER_RADIUS = 0.32;
const WALK_SPEED    = 2.7;
const RUN_SPEED     = 4.6;
const ACCEL         = 22;
const FRICTION      = 12;
const STAMINA_DRAIN = 0.22; // por segundo corriendo
const STAMINA_REGEN = 0.18; // por segundo no corriendo

/**
 * @param {THREE.PerspectiveCamera} camera
 * @param {HTMLElement} domElement
 * @param {THREE.Box3[]} colliders
 * @param {Array} interactables - meshes con userData.interactable
 * @returns API
 */
export function createControls(camera, domElement, colliders, interactables) {
  // Estado del jugador
  // Importante: el jugador arranca DENTRO del pasillo (z < 0) y mirando hacia -Z.
  const player = {
    position: new THREE.Vector3(0, PLAYER_HEIGHT, -1.5),
    velocity: new THREE.Vector3(),
    yaw: 0,                  // rotación Y
    pitch: 0,                // rotación X (look up/down)
    isMoving: false,
    isRunning: false,
    bobPhase: 0,
    bobAmount: 0,            // suavizado
    stamina: 1.0,            // 0..1
    canRun: true,            // false cuando stamina ~0 hasta recuperar 40%
    // Estados que congelan movimiento
    frozen: false,           // pause / hide / dead
    hidden: false,
    dead: false,
  };

  // Keys
  const keys = { w: false, a: false, s: false, d: false, shift: false };

  // ---------- Pointer Lock ----------
  let locked = false;
  let lastLockAttempt = 0;
  function requestLock() {
    // El navegador bloquea requestPointerLock ~1.5s después de salir.
    // Si lo pedimos demasiado pronto, devuelve una promesa rechazada.
    const now = performance.now();
    if (now - lastLockAttempt < 1500) return; // anti-spam
    lastLockAttempt = now;
    try {
      const p = domElement.requestPointerLock();
      if (p && typeof p.catch === 'function') {
        p.catch(err => {
          // Silencioso — el usuario puede volver a hacer click cuando quiera
          console.warn('[STATIC] pointer lock denegado:', err.message);
        });
      }
    } catch (e) {
      console.warn('[STATIC] pointer lock error:', e.message);
    }
  }
  document.addEventListener('pointerlockchange', () => {
    locked = (document.pointerLockElement === domElement);
  });

  // Sensibilidad
  const sensitivity = 0.0022;

  function onMouseMove(e) {
    if (!locked) return;
    player.yaw   -= e.movementX * sensitivity;
    player.pitch -= e.movementY * sensitivity;
    // Clamp pitch para no voltear el mundo
    const limit = Math.PI / 2 - 0.05;
    if (player.pitch >  limit) player.pitch =  limit;
    if (player.pitch < -limit) player.pitch = -limit;
  }
  document.addEventListener('mousemove', onMouseMove);

  // ---------- Teclado ----------
  // Callbacks externos (main.js)
  let onTab = null, onEscape = null, onHideExit = null;

  function onKey(e, down) {
    switch (e.code) {
      case 'KeyW': keys.w = down; break;
      case 'KeyA': keys.a = down; break;
      case 'KeyS': keys.s = down; break;
      case 'KeyD': keys.d = down; break;
      case 'ShiftLeft':
      case 'ShiftRight': keys.shift = down; break;
      case 'KeyE':
        if (down) {
          // Si está escondido, E sale del escondite (en lugar de interactuar)
          if (player.hidden && onHideExit) onHideExit();
          else tryInteract();
        }
        break;
      case 'KeyF':
        if (down && onFlashlightToggle && !player.dead) onFlashlightToggle();
        break;
      case 'Tab':
        if (down) { e.preventDefault(); if (onTab) onTab(); }
        break;
      case 'Escape':
        if (down) { if (onEscape) onEscape(); }
        break;
    }
  }
  document.addEventListener('keydown', e => onKey(e, true));
  document.addEventListener('keyup',   e => onKey(e, false));

  // Click izquierdo también interactúa
  domElement.addEventListener('mousedown', e => {
    if (!locked) return;
    if (e.button === 0) tryInteract();
  });

  // ---------- Audio: pasos ----------
  const stepAudio = createFootstepAudio();
  let stepDistance = 0;

  // ---------- Raycaster de interacción ----------
  const raycaster = new THREE.Raycaster();
  raycaster.far = 2.3;
  const _forward = new THREE.Vector3();
  let currentInteractable = null;

  const crosshair = document.getElementById('crosshair');
  const promptEl  = document.getElementById('interact-prompt');

  function updateInteract() {
    if (!locked || !interactables || interactables.length === 0) return;
    _forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    raycaster.set(camera.position, _forward);
    // recursive=true para que detecte los hijos de Groups (llave, cajón, etc).
    const hits = raycaster.intersectObjects(interactables, true);

    // Resuelve cada hit subiendo por la jerarquía hasta encontrar el ancestro
    // con userData.interactable = true. Eso permite tratar Groups complejos
    // (cajón con muchas piezas, llave con anillo+cuerpo+dientes) como un solo
    // objeto interactivo.
    let target = null;
    for (const hit of hits) {
      let obj = hit.object;
      while (obj && !obj.userData.interactable) obj = obj.parent;
      if (obj && obj.userData.interactable) { target = obj; break; }
    }

    if (target) {
      if (currentInteractable !== target) {
        currentInteractable = target;
        crosshair.classList.add('interact');
        promptEl.textContent = `[ E ] ${target.userData.prompt || 'interactuar'}`;
        promptEl.classList.remove('hidden');
      } else {
        // Mismo objeto pero el prompt puede haber cambiado (cajón abrir/cerrar)
        promptEl.textContent = `[ E ] ${target.userData.prompt || 'interactuar'}`;
      }
    } else if (currentInteractable) {
      currentInteractable = null;
      crosshair.classList.remove('interact');
      promptEl.classList.add('hidden');
    }
  }

  function tryInteract() {
    if (currentInteractable && typeof currentInteractable.userData.action === 'function') {
      currentInteractable.userData.action();
      // pequeño cluck audible
      stepAudio.clickInteract();
    }
  }

  // Permite a main.js engancharse al "F" para la linterna
  let onFlashlightToggle = null;
  function setFlashlightToggle(cb) { onFlashlightToggle = cb; }

  // ---------- Movimiento + colisiones ----------
  // Vectores temporales
  const _move = new THREE.Vector3();
  const _forwardXZ = new THREE.Vector3();
  const _rightXZ   = new THREE.Vector3();
  const _wishDir   = new THREE.Vector3();
  const _playerBox = new THREE.Box3();

  function update(dt) {
    // Si está congelado (pause / hide / dead) no procesamos inputs de movimiento
    const frozen = player.frozen || player.hidden || player.dead;
    if (frozen) {
      // Pero seguimos aplicando rotación de cámara (sin teclas) y resetamos velocidad
      camera.rotation.order = 'YXZ';
      camera.rotation.y = player.yaw;
      camera.rotation.x = player.pitch;
      // No update interactables si dead/frozen total
      if (!player.dead) updateInteract();
      // Cámara fija a posición del jugador (sin bob)
      camera.position.set(player.position.x, player.position.y, player.position.z);
      camera.rotation.z = 0;
      player.velocity.set(0, 0, 0);
      return;
    }

    // 1. Aplicar rotación a la cámara (yaw/pitch -> quaternion via Euler YXZ)
    camera.rotation.order = 'YXZ';
    camera.rotation.y = player.yaw;
    camera.rotation.x = player.pitch;

    // 2. Vectores en plano XZ
    _forwardXZ.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    _rightXZ.set(  Math.cos(player.yaw), 0, -Math.sin(player.yaw));

    // 3. Dirección deseada
    _wishDir.set(0, 0, 0);
    if (keys.w) _wishDir.add(_forwardXZ);
    if (keys.s) _wishDir.sub(_forwardXZ);
    if (keys.d) _wishDir.add(_rightXZ);
    if (keys.a) _wishDir.sub(_rightXZ);

    const wishLen = _wishDir.length();
    player.isMoving = wishLen > 0.01;
    // Solo puede correr si tiene stamina suficiente (canRun gate)
    player.isRunning = player.isMoving && keys.shift && player.canRun && player.stamina > 0.02;
    if (wishLen > 0) _wishDir.divideScalar(wishLen);

    // Stamina drain/regen
    if (player.isRunning) {
      player.stamina = Math.max(0, player.stamina - STAMINA_DRAIN * dt);
      if (player.stamina <= 0) player.canRun = false;
    } else {
      player.stamina = Math.min(1, player.stamina + STAMINA_REGEN * dt);
      if (!player.canRun && player.stamina > 0.4) player.canRun = true;
    }

    // 4. Aplicar aceleración / fricción al velocity (horizontal)
    const targetSpeed = player.isRunning ? RUN_SPEED : WALK_SPEED;
    const targetVel = _wishDir.clone().multiplyScalar(targetSpeed);

    // accel
    const dvx = targetVel.x - player.velocity.x;
    const dvz = targetVel.z - player.velocity.z;
    player.velocity.x += dvx * Math.min(1, ACCEL * dt);
    player.velocity.z += dvz * Math.min(1, ACCEL * dt);

    // Fricción si no hay input
    if (!player.isMoving) {
      const f = Math.max(0, 1 - FRICTION * dt);
      player.velocity.x *= f;
      player.velocity.z *= f;
    }

    // 5. Mover + colisionar por ejes separados (para sliding contra paredes)
    _move.set(player.velocity.x * dt, 0, player.velocity.z * dt);

    if (_move.x !== 0) {
      player.position.x += _move.x;
      if (collide()) {
        player.position.x -= _move.x;
        player.velocity.x = 0;
      }
    }
    if (_move.z !== 0) {
      player.position.z += _move.z;
      if (collide()) {
        player.position.z -= _move.z;
        player.velocity.z = 0;
      }
    }

    // 6. Head-bob: oscilación senoidal de la altura cuando se camina
    const targetBob = player.isMoving ? (player.isRunning ? 0.05 : 0.03) : 0;
    player.bobAmount += (targetBob - player.bobAmount) * Math.min(1, dt * 8);
    if (player.isMoving) {
      player.bobPhase += dt * (player.isRunning ? 11 : 7);
    } else {
      // decae a 0 al detenerse para no "saltar" al pararse
      player.bobPhase += dt * 2;
    }
    const bobY  = Math.sin(player.bobPhase) * player.bobAmount;
    const bobYaw = Math.cos(player.bobPhase * 0.5) * player.bobAmount * 0.06;

    camera.position.set(
      player.position.x,
      player.position.y + bobY,
      player.position.z
    );
    camera.rotation.z = bobYaw; // micro-roll al caminar

    // 7. Audio de pasos: cada vez que stepDistance avanza un umbral
    const speed = Math.hypot(player.velocity.x, player.velocity.z);
    stepDistance += speed * dt;
    const stepThreshold = player.isRunning ? 1.3 : 1.7;
    if (stepDistance > stepThreshold) {
      stepDistance = 0;
      stepAudio.step(player.isRunning ? 1.0 : 0.7);
    }

    // 8. Interacción
    updateInteract();
  }

  // ---- Colisión simple AABB <-> colliders ----
  function collide() {
    _playerBox.min.set(
      player.position.x - PLAYER_RADIUS,
      player.position.y - PLAYER_HEIGHT,
      player.position.z - PLAYER_RADIUS
    );
    _playerBox.max.set(
      player.position.x + PLAYER_RADIUS,
      player.position.y + 0.1,
      player.position.z + PLAYER_RADIUS
    );
    for (const box of colliders) {
      if (_playerBox.intersectsBox(box)) return true;
    }
    return false;
  }

  return {
    update,
    requestLock,
    get locked() { return locked; },
    get position() { return player.position; },
    get velocity() { return player.velocity; },
    get isMoving() { return player.isMoving; },
    get isRunning() { return player.isRunning; },
    get stamina() { return player.stamina; },
    get yaw() { return player.yaw; },
    get pitch() { return player.pitch; },
    get hidden() { return player.hidden; },
    get dead()   { return player.dead; },
    get frozen() { return player.frozen; },
    setFlashlightToggle,
    setOnTab(cb)       { onTab = cb; },
    setOnEscape(cb)    { onEscape = cb; },
    setOnHideExit(cb)  { onHideExit = cb; },
    setHidden(v)       { player.hidden = !!v; },
    setDead(v)         { player.dead   = !!v; },
    setFrozen(v)       { player.frozen = !!v; },
    /**
     * Teleporta al jugador a otra posición (con orientación opcional).
     * Resetea velocidad para evitar slide.
     */
    teleport(x, y, z, yaw) {
      player.position.set(x, y, z);
      player.velocity.set(0, 0, 0);
      if (typeof yaw === 'number') player.yaw = yaw;
    },
    audio: stepAudio,
  };
}

// =============================================================
// Audio procedural de pasos (WebAudio).
// Pequeño "tac" de ruido filtrado, sin assets externos.
// =============================================================
function createFootstepAudio() {
  let ctx = null;
  function ensure() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    return ctx;
  }

  return {
    step(vol = 0.7) {
      const ac = ensure();
      if (ac.state === 'suspended') ac.resume();

      const now = ac.currentTime;
      // Ruido corto
      const bufSize = Math.floor(ac.sampleRate * 0.12);
      const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        const t = i / bufSize;
        data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 12);
      }
      const src = ac.createBufferSource();
      src.buffer = buf;

      const filt = ac.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 320 + Math.random() * 90;
      filt.Q.value = 0.7;

      const g = ac.createGain();
      g.gain.value = 0.18 * vol;

      src.connect(filt).connect(g).connect(ac.destination);
      src.start(now);
    },

    clickInteract() {
      const ac = ensure();
      if (ac.state === 'suspended') ac.resume();
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(150, now + 0.05);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(g).connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    },

    getContext() { return ensure(); },
  };
}
