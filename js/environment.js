// =============================================================
// environment.js
// Construye el escenario placeholder (corredor + 2 habitaciones),
// crea texturas procedurales, registra colliders (AABB), objetos
// interactuables y zonas-trigger para eventos de susto.
//
// Cuando dispongas de modelos .GLTF reemplaza las llamadas a
// makeWall / makeFloor por GLTFLoader().load(...) en los TODO.
// =============================================================

import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

const WALL_HEIGHT = 3.2;
const WALL_THICK  = 0.2;

/**
 * @param {THREE.Scene} scene
 * @returns API { colliders, interactables, triggers, scareTarget,
 *                update(dt, playerPos), onScare(cb) }
 */
export function createEnvironment(scene) {
  // ---------- Texturas procedurales ----------
  // Albedos medios — claros para que la luz ambiental "agarre".
  const floorTex = makeNoiseTexture('#6b5544', '#8a7058', 4, 256, 'planks');
  floorTex.repeat.set(8, 8);

  const wallTex  = makeNoiseTexture('#7a6e60', '#968878', 2, 256, 'plaster');
  wallTex.repeat.set(4, 2);

  const ceilingTex = makeNoiseTexture('#4a443e', '#5e564d', 1, 256, 'plaster');
  ceilingTex.repeat.set(6, 6);

  const doorTex = makeNoiseTexture('#5a3a24', '#7a523a', 1, 256, 'planks');
  doorTex.repeat.set(1, 2);

  // ---------- Material helpers ----------
  const floorMat   = new THREE.MeshStandardMaterial({ map: floorTex,   roughness: 0.95, metalness: 0.0 });
  const wallMat    = new THREE.MeshStandardMaterial({ map: wallTex,    roughness: 0.98, metalness: 0.0 });
  const ceilingMat = new THREE.MeshStandardMaterial({ map: ceilingTex, roughness: 1.0,  metalness: 0.0 });

  // ---------- Estado expuesto ----------
  const colliders     = [];   // Array<THREE.Box3>
  const interactables = [];   // Array<{ mesh, prompt, action }>
  const triggers      = [];   // Array<{ box: Box3, fired: bool, onEnter }>
  let scareCallback   = null;

  // ---------- Layout ----------
  // Una "L" simple: pasillo (z: 0..-18) + sala al final (-18..-28, ancho)
  // El jugador empieza en (0, 1.65, 1).
  //
  // TODO: Sustituir por GLTFLoader().load('assets/models/level.glb', ...)

  // ===========================================================
  // LAYOUT
  // - Pasillo central (z: 0 → -18)
  // - Corredor lateral derecho a z≈-9 → DORMITORIO (x: 5.5 → 11)
  // - Sala (z: -18 → -28)
  // - Hueco en pared oeste de la sala → SALA DE TV (x: -12 → -5)
  // ===========================================================

  // ---- SUELOS / TECHOS ----
  addFloor(0,    -9,   3,  18);                          // pasillo
  addFloor(0,    -23,  10, 10);                          // sala
  addFloor(3.5,  -9,   4.0, 2.5);                        // corredor lateral
  addFloor(8.25, -9,   5.5, 8);                          // dormitorio
  addFloor(-8.5, -23,  7,   6);                          // sala TV

  addCeiling(0,    -9,  3,  18, WALL_HEIGHT);
  addCeiling(0,    -23, 10, 10, WALL_HEIGHT);
  addCeiling(3.5,  -9,  4.0, 2.5, WALL_HEIGHT);
  addCeiling(8.25, -9,  5.5, 8, WALL_HEIGHT);
  addCeiling(-8.5, -23, 7,   6, WALL_HEIGHT);

  // ---- PAREDES DEL PASILLO PRINCIPAL ----
  // Izquierda partida con hueco z=[-7, -5] → BAÑO
  addWall(-1.5, -2.5,  WALL_THICK, 5,  WALL_HEIGHT); // pieza norte (z 0..-5)
  addWall(-1.5, -12.5, WALL_THICK, 11, WALL_HEIGHT); // pieza sur (z -7..-18)
  // Derecha en dos piezas con hueco z=[-10.25, -7.75] (corredor lateral)
  addWall(1.5,  -3.875,  WALL_THICK, 7.75, WALL_HEIGHT);
  addWall(1.5,  -14.125, WALL_THICK, 7.75, WALL_HEIGHT);
  // Fondo / pared trasera con hueco (puerta de salida) en x=[-0.9, 0.9]
  addWall(-1.2, 0.05, 0.6, WALL_THICK, WALL_HEIGHT); // izq del hueco
  addWall( 1.2, 0.05, 0.6, WALL_THICK, WALL_HEIGHT); // der del hueco
  addWall( 0,   0.05, 1.8, WALL_THICK, 0.6, 2.6);    // dintel

  // ---- PARED SUR DE LA SALA (con hueco-puerta en x=[-0.9, 0.9]) ----
  addWall(-3.0, -18, 4.2, WALL_THICK, WALL_HEIGHT);
  addWall( 3.0, -18, 4.2, WALL_THICK, WALL_HEIGHT);
  addWall( 0,   -18, 1.8, WALL_THICK, 0.6, 2.6); // dintel

  // ---- PAREDES DE LA SALA ----
  // Oeste en dos piezas con hueco z=[-25, -22] (sala TV)
  addWall(-5.0, -20.0, WALL_THICK, 4, WALL_HEIGHT);   // norte
  addWall(-5.0, -26.5, WALL_THICK, 3, WALL_HEIGHT);   // sur
  // Este de la sala partido con hueco z=[-25, -22] → COCINA
  addWall( 5.0, -20.0, WALL_THICK, 4, WALL_HEIGHT);  // pieza norte
  addWall( 5.0, -26.5, WALL_THICK, 3, WALL_HEIGHT);  // pieza sur
  addWall( 0,   -28,   10, WALL_THICK, WALL_HEIGHT); // fondo

  // ---- CORREDOR LATERAL DERECHO ----
  addWall(3.5, -7.75,  4.0, WALL_THICK, WALL_HEIGHT);  // techo del corredor
  addWall(3.5, -10.25, 4.0, WALL_THICK, WALL_HEIGHT);  // suelo del corredor

  // ---- PAREDES DEL DORMITORIO ----
  // Oeste en dos piezas con hueco z=[-10.25, -7.75]
  addWall(5.5, -6.375,  WALL_THICK, 2.75, WALL_HEIGHT);
  addWall(5.5, -11.625, WALL_THICK, 2.75, WALL_HEIGHT);
  // Este (completa)
  addWall(11,  -9,   WALL_THICK, 8, WALL_HEIGHT);
  // Norte (z=-13)
  addWall(8.25,-13,  5.5, WALL_THICK, WALL_HEIGHT);
  // Sur (z=-5)
  addWall(8.25,-5,   5.5, WALL_THICK, WALL_HEIGHT);

  // ---- PAREDES DE LA SALA DE TV ----
  addWall(-12, -23, WALL_THICK, 6, WALL_HEIGHT);
  addWall(-8.5,-20, 7,    WALL_THICK, WALL_HEIGHT);
  addWall(-8.5,-26, 7,    WALL_THICK, WALL_HEIGHT);

  // ===========================================================
  // BAÑO (x=[-7, -1.5], z=[-10, -5])
  // ===========================================================
  addFloor(-4.25, -7.5, 5.5, 5);
  addCeiling(-4.25, -7.5, 5.5, 5, WALL_HEIGHT);
  // Este (compartido con pasillo) — solo el trozo de z=[-10, -7], el otro trozo es hueco
  addWall(-1.5, -8.5, WALL_THICK, 3, WALL_HEIGHT);
  // Oeste completa
  addWall(-7.0, -7.5, WALL_THICK, 5, WALL_HEIGHT);
  // Norte (z=-5) completa
  addWall(-4.25, -5, 5.5, WALL_THICK, WALL_HEIGHT);
  // Sur (z=-10) completa
  addWall(-4.25, -10, 5.5, WALL_THICK, WALL_HEIGHT);

  // ===========================================================
  // COCINA (x=[5, 12], z=[-26, -20])
  // ===========================================================
  addFloor(8.5, -23, 7, 6);
  addCeiling(8.5, -23, 7, 6, WALL_HEIGHT);
  // Oeste compartida (ya partida en sala): no añadimos nada
  // Este completa
  addWall(12, -23, WALL_THICK, 6, WALL_HEIGHT);
  // Norte (z=-20) completa
  addWall(8.5, -20, 7, WALL_THICK, WALL_HEIGHT);
  // Sur (z=-26) completa
  addWall(8.5, -26, 7, WALL_THICK, WALL_HEIGHT);

  // ===========================================================
  // SÓTANO (zona separada del mapa, accesible por teleport)
  // x=[18, 26], z=[-3, 5]
  // ===========================================================
  addFloor(22, 1, 8, 8);
  addCeiling(22, 1, 8, 8, 2.6); // techo más bajo, opresivo
  addWall(18, 1,    WALL_THICK, 8, 2.6);
  addWall(26, 1,    WALL_THICK, 8, 2.6);
  addWall(22, -3,   8, WALL_THICK, 2.6);
  addWall(22, 5,    8, WALL_THICK, 2.6);

  // ===========================================================
  // BUHARDILLA (zona separada también, x=[18, 26], z=[10, 18])
  // ===========================================================
  addFloor(22, 14, 8, 8);
  addCeiling(22, 14, 8, 8, 2.5);
  addWall(18, 14,  WALL_THICK, 8, 2.5);
  addWall(26, 14,  WALL_THICK, 8, 2.5);
  addWall(22, 10,  8, WALL_THICK, 2.5);
  addWall(22, 18,  8, WALL_THICK, 2.5);

  // ---------- Puerta interactuable ----------
  // Pivotamos en el borde izquierdo del hueco (x = -0.9, z = -18)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-0.9, 0, -18);
  scene.add(doorPivot);

  const doorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 2.6, 0.08),
    new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.95 })
  );
  // El mesh está desplazado +0.9 para que su borde izquierdo coincida con el pivot
  doorMesh.position.set(0.9, 1.3, 0);
  doorMesh.castShadow = true;
  doorMesh.receiveShadow = true;
  doorMesh.userData.interactable = true;
  doorMesh.userData.prompt = 'abrir puerta';
  doorPivot.add(doorMesh);
  interactables.push(doorMesh);

  // Estado de animación de la puerta
  const doorState = { open: false, angle: 0, targetAngle: 0, openedOnce: false };
  let mainDoorOpenedCallback = null;

  // Collider de la puerta cerrada (bloquea hasta que se abre)
  const doorCollider = new THREE.Box3(
    new THREE.Vector3(-0.9, 0, -18.12),
    new THREE.Vector3( 0.9, 2.6, -17.88)
  );
  colliders.push(doorCollider);

  doorMesh.userData.action = () => {
    // Primera vez que se abre → dispara el screamer
    if (!doorState.openedOnce && !doorState.open) {
      doorState.openedOnce = true;
      if (mainDoorOpenedCallback) mainDoorOpenedCallback();
    }
    doorState.open = !doorState.open;
    doorState.targetAngle = doorState.open ? -Math.PI * 0.55 : 0;
    doorMesh.userData.prompt = doorState.open ? 'cerrar puerta' : 'abrir puerta';
    // Activar/desactivar collider
    if (doorState.open) {
      const idx = colliders.indexOf(doorCollider);
      if (idx >= 0) colliders.splice(idx, 1);
    } else {
      if (!colliders.includes(doorCollider)) colliders.push(doorCollider);
    }
  };

  // Collider de la puerta (cuando esté cerrada, bloquea; cuando abierta, no).
  // Para simplificar el prototipo, la puerta no bloquea — el jugador atraviesa el hueco.
  // Si quieres que bloquee cerrada, añade dinámicamente a `colliders`.

  // ---------- Nota interactuable sobre el suelo ----------
  const noteMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.28),
    new THREE.MeshStandardMaterial({
      color: 0xd9c8a8, roughness: 1, side: THREE.DoubleSide,
      emissive: 0x080603, emissiveIntensity: 0.4,
    })
  );
  noteMesh.position.set(0.8, 0.02, -8);
  noteMesh.rotation.x = -Math.PI / 2;
  noteMesh.rotation.z = 0.3;
  noteMesh.castShadow = true;
  noteMesh.userData.interactable = true;
  noteMesh.userData.prompt = 'leer nota';
  noteMesh.userData.action = () => {
    showSubtitle('"él vino otra vez. no abras la puerta del fondo."', 5500);
  };
  scene.add(noteMesh);
  interactables.push(noteMesh);

  // ---------- "Figura" para el evento de susto / persecución ----------
  // Estructura: Group con dos representaciones intercambiables:
  //   - figureBox: caja humanoide oscura por defecto
  //   - figureSprite: sprite plano (billboarded) para imagen personalizada
  // Solo uno está visible a la vez. Conmuta con setFigureTexture/clearFigureTexture.
  const figure = new THREE.Group();
  figure.position.set(-3.5, 0.92, -26);
  figure.visible = false;
  scene.add(figure);

  const figureBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 1.85, 0.35),
    new THREE.MeshStandardMaterial({ color: 0x080808, roughness: 1, metalness: 0 })
  );
  // Box centrado en el origen del group → renders correctos cuando figure.position.y = 0.92
  figure.add(figureBox);

  const figureSpriteMat = new THREE.SpriteMaterial({
    color: 0xffffff,
    transparent: true,
    alphaTest: 0.05,
    depthWrite: false,
  });
  const figureSprite = new THREE.Sprite(figureSpriteMat);
  figureSprite.scale.set(1.2, 2.0, 1);
  figureSprite.visible = false;
  figure.add(figureSprite);

  /** Aplica una textura como sprite billboarded (oculta la caja). */
  function setFigureTexture(tex) {
    figureSpriteMat.map = tex;
    figureSpriteMat.needsUpdate = true;
    // Ajusta la escala según aspect ratio para que no se deforme
    const img = tex.image;
    if (img && img.naturalWidth && img.naturalHeight) {
      const aspect = img.naturalWidth / img.naturalHeight;
      const height = 2.0;
      figureSprite.scale.set(height * aspect, height, 1);
    }
    figureBox.visible = false;
    figureSprite.visible = true;
  }
  /** Vuelve a la caja oscura por defecto. */
  function clearFigureTexture() {
    if (figureSpriteMat.map) figureSpriteMat.map.dispose();
    figureSpriteMat.map = null;
    figureSpriteMat.needsUpdate = true;
    figureBox.visible = true;
    figureSprite.visible = false;
  }

  // ---------- Trigger de susto ----------
  // Cuando el jugador entra en la sala (z < -18.5) se dispara una vez.
  const scareTrigger = {
    box: new THREE.Box3(
      new THREE.Vector3(-4.5, 0, -20.0),
      new THREE.Vector3( 4.5, 2, -18.5)
    ),
    fired: false,
    onEnter: () => {
      if (scareCallback) scareCallback({ figure });
    }
  };
  triggers.push(scareTrigger);

  // Trigger secundario: al acercarse a la figura, hacer parpadeo fuerte.
  const peripheryTrigger = {
    box: new THREE.Box3(
      new THREE.Vector3(-4.5, 0, -27),
      new THREE.Vector3( 4.5, 2, -24)
    ),
    fired: false,
    onEnter: () => {
      if (scareCallback) scareCallback({ figure, kind: 'periphery' });
    }
  };
  triggers.push(peripheryTrigger);

  // ---------- CUADROS (pinturas procedurales en las paredes) ----------
  // facing: 'right' (cuelga en pared izquierda, mira a +X)
  //         'left'  (pared derecha,   mira a -X)
  //         'back'  (pared trasera,   mira a -Z)
  //         'forward'(pared norte sala, mira a +Z)
  const paintingPlan = [
    // Pasillo
    { type: 'family',   x: -1.35, y: 1.75, z: -3.0,  facing: 'right' },
    { type: 'eye',      x:  1.35, y: 1.75, z: -6.0,  facing: 'left'  },
    { type: 'child',    x: -1.35, y: 1.70, z: -9.5,  facing: 'right' },
    { type: 'decayed',  x:  1.35, y: 1.75, z: -13.0, facing: 'left'  },
    { type: 'sigil',    x: -1.35, y: 1.70, z: -16.0, facing: 'right' },
    // Sala
    { type: 'decayed',  x:  4.85, y: 1.70, z: -22.0, facing: 'left'  },
    { type: 'family',   x: -4.85, y: 1.70, z: -26.8, facing: 'right' },
    { type: 'eye',      x:  0.00, y: 1.85, z: -27.85, facing: 'forward', big: true },
  ];
  for (const p of paintingPlan) {
    const painting = createPainting(p.type, p.big ? 1.1 : 0.6, p.big ? 1.4 : 0.8);
    painting.position.set(p.x, p.y, p.z);
    switch (p.facing) {
      case 'right':   painting.rotation.y =  Math.PI / 2; break;
      case 'left':    painting.rotation.y = -Math.PI / 2; break;
      case 'back':    painting.rotation.y =  Math.PI;     break;
      case 'forward': painting.rotation.y =  0;           break;
    }
    scene.add(painting);
  }

  // ---------- MUEBLES (placeholders simples) ----------
  // Silla caída en el pasillo
  const fallenChair = createChair(true);
  fallenChair.position.set(-0.6, 0, -11.5);
  fallenChair.rotation.y = 0.8;
  scene.add(fallenChair);

  // Mesa central en la sala + 2 sillas alrededor
  const table = createTable();
  table.position.set(0, 0, -22.5);
  scene.add(table);
  colliders.push(new THREE.Box3().setFromObject(table));

  const chairA = createChair(false);
  chairA.position.set(-0.9, 0, -22.0);
  chairA.rotation.y = Math.PI * 0.25;
  scene.add(chairA);

  const chairB = createChair(false);
  chairB.position.set(0.9, 0, -23.1);
  chairB.rotation.y = -Math.PI * 0.7;
  scene.add(chairB);

  // Armario contra la pared oeste de la sala
  const wardrobe = createWardrobe();
  wardrobe.position.set(-4.2, 0, -26.5);
  wardrobe.rotation.y = Math.PI / 2;
  scene.add(wardrobe);
  colliders.push(new THREE.Box3().setFromObject(wardrobe));

  // Una vela / luminaria sobre la mesa (no emite luz — solo prop visual)
  const candle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.05, 0.18, 8),
    new THREE.MeshStandardMaterial({ color: 0xddc89a, roughness: 0.9,
      emissive: 0xff8030, emissiveIntensity: 0.6 })
  );
  candle.position.set(0, 0.83, -22.5);
  scene.add(candle);

  // ---------- MUEBLES DEL DORMITORIO ----------
  const bed = createBed();
  bed.position.set(9.0, 0, -11.5);  // contra la pared norte
  bed.rotation.y = 0;               // cabecero hacia -Z
  scene.add(bed);
  colliders.push(new THREE.Box3().setFromObject(bed));

  const ns = createNightstand();
  ns.group.position.set(10.4, 0, -10.3);
  scene.add(ns.group);
  colliders.push(new THREE.Box3().setFromObject(ns.group));

  // Lámpara apagada sobre la mesilla (encima del top a y=0.6)
  const lamp = new THREE.Mesh(
    new THREE.ConeGeometry(0.10, 0.18, 12),
    new THREE.MeshStandardMaterial({ color: 0x4a3530, roughness: 0.9,
      emissive: 0x402a18, emissiveIntensity: 0.25 })
  );
  lamp.position.set(10.4, 0.69, -10.15);  // sobre la mesilla, hacia el frente
  scene.add(lamp);

  // Pie de la lámpara (pequeña base)
  const lampBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.05, 0.03, 10),
    new THREE.MeshStandardMaterial({ color: 0x1a1008, roughness: 0.9 })
  );
  lampBase.position.set(10.4, 0.615, -10.15);
  scene.add(lampBase);

  // Cuadros del dormitorio
  const bedroomPaintings = [
    { type: 'child',  x: 8.5,  y: 1.85, z: -12.88, facing: 'forward' },
    { type: 'family', x: 10.88, y: 1.75, z: -8,    facing: 'left'    },
  ];
  for (const p of bedroomPaintings) {
    const painting = createPainting(p.type, 0.55, 0.7);
    painting.position.set(p.x, p.y, p.z);
    switch (p.facing) {
      case 'right':   painting.rotation.y =  Math.PI / 2; break;
      case 'left':    painting.rotation.y = -Math.PI / 2; break;
      case 'back':    painting.rotation.y =  Math.PI;     break;
      case 'forward': painting.rotation.y =  0;           break;
    }
    scene.add(painting);
  }

  // Bombilla colgando en el corredor lateral (no emite luz, sólo prop)
  const bulbWire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 0.7, 6),
    new THREE.MeshStandardMaterial({ color: 0x101010 })
  );
  bulbWire.position.set(3.5, 2.85, -9);
  scene.add(bulbWire);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0xeae0c0, roughness: 0.3,
      emissive: 0xfff0a8, emissiveIntensity: 1.5 })
  );
  bulb.position.set(3.5, 2.5, -9);
  scene.add(bulb);

  // ---------- SALA DE TV ----------
  // Mesa baja
  const tvStand = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.55, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x2a1c10, roughness: 0.92 })
  );
  tvStand.position.set(-11.25, 0.275, -23);
  scene.add(tvStand);
  colliders.push(new THREE.Box3().setFromObject(tvStand));

  // Tele que parpadea sola — encima del mueble
  const tv = createFlickerTV();
  tv.group.position.set(-11.25, 0.55, -23.0);
  tv.group.rotation.y = Math.PI / 2;   // pantalla mira hacia +X (al sofá)
  scene.add(tv.group);
  colliders.push(new THREE.Box3().setFromObject(tv.group));

  // Sofá frente a la TV
  const couch = createCouch();
  couch.position.set(-7.0, 0, -23.0);
  couch.rotation.y = -Math.PI / 2;
  scene.add(couch);
  colliders.push(new THREE.Box3().setFromObject(couch));

  // Estantería contra pared norte de la sala TV
  const bookshelf = createBookshelf();
  bookshelf.position.set(-10.5, 0, -20.4);
  scene.add(bookshelf);
  colliders.push(new THREE.Box3().setFromObject(bookshelf));

  // Cuadro grande sobre el sofá (lo que ves al entrar)
  const tvRoomPainting = createPainting('sigil', 0.9, 1.1);
  tvRoomPainting.position.set(-8.5, 2.0, -25.88);
  tvRoomPainting.rotation.y = Math.PI;   // mira hacia +Z (al jugador entrando)
  scene.add(tvRoomPainting);

  // Manchas oscuras en el suelo cerca de la TV
  for (let i = 0; i < 3; i++) {
    const stain = new THREE.Mesh(
      new THREE.CircleGeometry(0.25 + Math.random() * 0.15, 12),
      new THREE.MeshStandardMaterial({ color: 0x180808, roughness: 1,
        transparent: true, opacity: 0.85 })
    );
    stain.rotation.x = -Math.PI / 2;
    stain.position.set(-9.5 + Math.random() * 1.5, 0.01, -23 + (Math.random() - 0.5) * 2);
    scene.add(stain);
  }

  // ===========================================================
  // BAÑO — sanitarios + ESPEJO REFLECTANTE + puerta-escaleras al sótano
  // ===========================================================
  // Inodoro (placeholder simple)
  const toiletMat = new THREE.MeshStandardMaterial({ color: 0xc8c4ba, roughness: 0.4 });
  const toiletBase = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.35, 0.55), toiletMat);
  toiletBase.position.set(-6.4, 0.175, -8.8);
  scene.add(toiletBase);
  colliders.push(new THREE.Box3().setFromObject(toiletBase));
  const toiletTank = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.45, 0.18), toiletMat);
  toiletTank.position.set(-6.4, 0.575, -9.15);
  scene.add(toiletTank);

  // Lavabo
  const sinkMat = new THREE.MeshStandardMaterial({ color: 0xb8b4aa, roughness: 0.5 });
  const sink = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.45), sinkMat);
  sink.position.set(-5.0, 0.85, -5.3);
  scene.add(sink);
  colliders.push(new THREE.Box3().setFromObject(sink));
  // Cuello del lavabo
  const sinkLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.85, 0.18), sinkMat);
  sinkLeg.position.set(-5.0, 0.425, -5.3);
  scene.add(sinkLeg);

  // ESPEJO REAL (Reflector)
  const mirror = new Reflector(new THREE.PlaneGeometry(0.7, 0.85), {
    clipBias: 0.003,
    textureWidth: 384,
    textureHeight: 384,
    color: 0x707578,
  });
  mirror.position.set(-5.0, 1.55, -5.18);
  // Rota para que mire al sur (+Z = al jugador desde el centro del baño)
  // Plane default normal +Z. Queremos que el espejo mire +Z para reflejar
  // al jugador que está al sur de él.
  mirror.rotation.y = 0;
  scene.add(mirror);
  // Marco oscuro
  const mirrorFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.78, 0.93, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x1a0e08, roughness: 0.85 })
  );
  mirrorFrame.position.set(-5.0, 1.55, -5.16);
  scene.add(mirrorFrame);

  // Azulejos rotos (algunos cuadrados oscuros en el suelo)
  for (let i = 0; i < 6; i++) {
    const broken = new THREE.Mesh(
      new THREE.PlaneGeometry(0.25, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x080606, roughness: 1 })
    );
    broken.rotation.x = -Math.PI / 2;
    broken.position.set(-3 - Math.random() * 3.5, 0.011, -6 - Math.random() * 3.5);
    broken.rotation.z = Math.random() * Math.PI;
    scene.add(broken);
  }

  // Sangre en el espejo (mancha gigante)
  const bloodSmear = new THREE.Mesh(
    new THREE.PlaneGeometry(0.5, 0.3),
    new THREE.MeshBasicMaterial({ color: 0x4a0808, transparent: true, opacity: 0.7 })
  );
  bloodSmear.position.set(-5.0, 1.55, -5.16);
  bloodSmear.rotation.y = 0;
  // Lo movemos un pelín hacia el jugador para que no se vea ocluido por el espejo
  bloodSmear.position.z = -5.13;
  scene.add(bloodSmear);

  // Nota del baño
  const bathNote = createNote(0.22, 0.28);
  bathNote.position.set(-6.4, 0.95, -7.5);
  bathNote.rotation.x = -Math.PI / 2;
  bathNote.rotation.z = -0.2;
  bathNote.userData.interactable = true;
  bathNote.userData.prompt = 'leer nota';
  bathNote.userData.itemId = 'note_bathroom';
  bathNote.userData.noteText = '"los oigo gritar en el sótano. la niña pequeña no para de reír. la mayor ya no responde."';
  scene.add(bathNote);
  interactables.push(bathNote);

  // PUERTA-TELEPORT al SÓTANO (en el fondo del baño)
  const basementDoor = createTeleportDoor('al sótano');
  basementDoor.position.set(-6.5, 1.05, -9.85);
  basementDoor.rotation.y = 0; // mira al sur
  basementDoor.userData.teleportTo = { x: 22, y: 1.65, z: 4, yaw: 0 }; // mirando hacia el ritual (-Z)
  scene.add(basementDoor);
  interactables.push(basementDoor);

  // ===========================================================
  // COCINA — encimera + sartenes colgando + nevera
  // ===========================================================
  const kitchenWood = new THREE.MeshStandardMaterial({ color: 0x2a1e10, roughness: 0.93 });
  const kitchenTop = new THREE.MeshStandardMaterial({ color: 0x6a6660, roughness: 0.55 });

  // Encimera en L (este + norte)
  const counterE = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 5), kitchenWood);
  counterE.position.set(11.5, 0.45, -23);
  scene.add(counterE);
  colliders.push(new THREE.Box3().setFromObject(counterE));
  const counterTopE = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.05, 5.05), kitchenTop);
  counterTopE.position.set(11.5, 0.92, -23);
  scene.add(counterTopE);

  const counterN = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.9, 0.6), kitchenWood);
  counterN.position.set(9.0, 0.45, -20.5);
  scene.add(counterN);
  colliders.push(new THREE.Box3().setFromObject(counterN));
  const counterTopN = new THREE.Mesh(new THREE.BoxGeometry(5.55, 0.05, 0.65), kitchenTop);
  counterTopN.position.set(9.0, 0.92, -20.5);
  scene.add(counterTopN);

  // Nevera (caja alta blanca-sucia)
  const fridge = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 1.8, 0.7),
    new THREE.MeshStandardMaterial({ color: 0xa8a4a0, roughness: 0.6 })
  );
  fridge.position.set(7.0, 0.9, -25.5);
  scene.add(fridge);
  colliders.push(new THREE.Box3().setFromObject(fridge));
  // Manija
  const fridgeHandle = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.4, 0.02),
    new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.4, metalness: 0.4 })
  );
  fridgeHandle.position.set(7.35, 1.2, -25.15);
  scene.add(fridgeHandle);

  // Sartenes colgando en la pared norte
  for (let i = 0; i < 3; i++) {
    const pan = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.13, 0.03, 16),
      new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6, metalness: 0.4 })
    );
    pan.position.set(8 + i * 0.45, 2.2, -20.2);
    pan.rotation.x = Math.PI / 2;
    scene.add(pan);
    // Mango
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.25, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x2a1810, roughness: 0.9 })
    );
    handle.position.set(8 + i * 0.45 + 0.18, 2.07, -20.2);
    handle.rotation.z = Math.PI / 2;
    scene.add(handle);
  }

  // Cuchillos clavados en una tabla de madera (decorativo)
  for (let i = 0; i < 4; i++) {
    const knifeBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.18, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xc0c0c0, roughness: 0.3, metalness: 0.8 })
    );
    knifeBlade.position.set(10.5 - i * 0.18, 1.4, -25.6);
    scene.add(knifeBlade);
    const knifeHandle = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.06, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x1a0e08, roughness: 0.9 })
    );
    knifeHandle.position.set(10.5 - i * 0.18, 1.27, -25.6);
    scene.add(knifeHandle);
  }

  // Manchas de sangre en la encimera norte
  for (let i = 0; i < 3; i++) {
    const stain = new THREE.Mesh(
      new THREE.CircleGeometry(0.06 + Math.random() * 0.04, 8),
      new THREE.MeshBasicMaterial({ color: 0x3a0606, transparent: true, opacity: 0.85 })
    );
    stain.rotation.x = -Math.PI / 2;
    stain.position.set(8 + Math.random() * 3, 0.945, -20.5 + (Math.random() - 0.5) * 0.4);
    scene.add(stain);
  }

  // ===========================================================
  // DORMITORIO — CAJÓN de la mesilla con la LLAVE escondida dentro
  // ===========================================================
  // Estado del cajón (animación lerp)
  const drawerState = {
    open: false,
    target: 0,        // desplazamiento Z deseado
    current: 0,       // desplazamiento Z actual
    base: ns.drawer.position.z, // posición Z base
    maxOut: 0.30,     // cuánto se desliza al abrir
  };

  // Llave: HIJA del cajón → se desliza con él cuando abre
  const keyMesh = createKey();
  keyMesh.position.set(0, -0.04, 0.05); // dentro del cajón, ligeramente al frente
  keyMesh.rotation.y = -0.4;
  keyMesh.visible = false;              // oculta hasta abrir
  keyMesh.userData.interactable = false;
  keyMesh.userData.prompt = 'recoger llave';
  keyMesh.userData.itemId = 'key_main_door';

  // Glow para que destaque cuando se vea
  const keyGlow = new THREE.PointLight(0xffd078, 0.7, 1.2, 1.6);
  keyGlow.position.set(0, 0.04, 0);
  keyMesh.add(keyGlow);
  keyMesh.traverse(c => {
    if (c.material && c.material.emissive) {
      c.material.emissive = new THREE.Color(0xffd078);
      c.material.emissiveIntensity = 1.0;
    }
  });
  ns.drawer.add(keyMesh);
  interactables.push(keyMesh);

  // El cajón es interactivo: abrir/cerrar
  ns.drawer.userData.interactable = true;
  ns.drawer.userData.prompt = 'abrir cajón';
  ns.drawer.userData.action = () => {
    drawerState.open = !drawerState.open;
    drawerState.target = drawerState.open ? drawerState.maxOut : 0;
    ns.drawer.userData.prompt = drawerState.open ? 'cerrar cajón' : 'abrir cajón';
    // Audio: madera arrastrándose
    playDrawerSound(drawerState.open);
    // Al abrirse por primera vez, revela la llave (si no la cogiste)
    if (drawerState.open && !keyMesh.userData._pickedUp) {
      keyMesh.visible = true;
      keyMesh.userData.interactable = true;
    }
  };
  interactables.push(ns.drawer);

  // Nota del dormitorio (encima de la cama)
  const bedNote = createNote(0.22, 0.28);
  bedNote.position.set(9.0, 0.58, -11.0);
  bedNote.rotation.x = -Math.PI / 2;
  bedNote.rotation.z = 0.15;
  bedNote.userData.interactable = true;
  bedNote.userData.prompt = 'leer nota';
  bedNote.userData.itemId = 'note_bedroom';
  bedNote.userData.noteText = '"me desperté otra vez en esta cama. la puerta está cerrada por dentro. juraría que ayer estaba abierta. ¿cuántos días llevo aquí?"';
  scene.add(bedNote);
  interactables.push(bedNote);

  // PUERTA-TELEPORT a la BUHARDILLA
  const atticDoor = createTeleportDoor('a la buhardilla');
  atticDoor.position.set(8.25, 1.05, -12.85);
  atticDoor.rotation.y = 0; // mira -Z hacia el jugador entrando del sur
  atticDoor.userData.teleportTo = { x: 22, y: 1.65, z: 11, yaw: Math.PI }; // mirando hacia la cuna (+Z)
  scene.add(atticDoor);
  interactables.push(atticDoor);

  // ===========================================================
  // SÓTANO — círculo ritual + velas + sigil + nota + puerta de vuelta
  // ===========================================================
  // Círculo ritual en el suelo
  const ritualCircle = createRitualCircle();
  ritualCircle.position.set(22, 0.012, 1);
  scene.add(ritualCircle);

  // 5 velas en el círculo
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    const cx = 22 + Math.cos(a) * 1.1;
    const cz = 1  + Math.sin(a) * 1.1;
    const ritualCandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.05, 0.22, 8),
      new THREE.MeshStandardMaterial({ color: 0xa8987a, roughness: 0.92,
        emissive: 0xff8040, emissiveIntensity: 0.9 })
    );
    ritualCandle.position.set(cx, 0.11, cz);
    scene.add(ritualCandle);
    // PointLight pequeña por vela
    const candleLight = new THREE.PointLight(0xffa860, 0.5, 2.2, 1.8);
    candleLight.position.set(cx, 0.3, cz);
    candleLight.userData.candle = true; // flag para animar
    scene.add(candleLight);
  }

  // Cuadros sigil grandes en las paredes del sótano
  for (let i = 0; i < 2; i++) {
    const sp = createPainting('sigil', 0.9, 1.1);
    sp.position.set(22 + (i === 0 ? -3.85 : 3.85), 1.5, 1);
    sp.rotation.y = i === 0 ? Math.PI / 2 : -Math.PI / 2;
    scene.add(sp);
  }

  // Una nota crucial en el centro del altar
  const ritualNote = createNote(0.28, 0.3);
  ritualNote.position.set(22, 0.025, 1);
  ritualNote.rotation.x = -Math.PI / 2;
  ritualNote.userData.interactable = true;
  ritualNote.userData.prompt = 'leer texto';
  ritualNote.userData.itemId = 'note_basement';
  ritualNote.userData.noteText = '"si lees esto y no salí, no te quedes a buscarme. no entiendes lo que pacté. abre la puerta del fondo y CORRE."';
  scene.add(ritualNote);
  interactables.push(ritualNote);

  // Cofre vacío contra la pared
  const chest = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.5, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x2a1c10, roughness: 0.92 })
  );
  chest.position.set(25, 0.25, -1.5);
  scene.add(chest);
  colliders.push(new THREE.Box3().setFromObject(chest));

  // Puerta de vuelta al baño
  const basementReturnDoor = createTeleportDoor('volver arriba');
  basementReturnDoor.position.set(19.5, 1.05, 1);
  basementReturnDoor.rotation.y = Math.PI / 2;
  basementReturnDoor.userData.teleportTo = { x: -5, y: 1.65, z: -8, yaw: Math.PI }; // mirando al hueco del corredor
  scene.add(basementReturnDoor);
  interactables.push(basementReturnDoor);

  // ===========================================================
  // BUHARDILLA — cuna mecedora animada + dibujos infantiles + nota
  // ===========================================================
  const crib = createCrib();
  crib.position.set(22, 0, 13);
  crib.userData.rocking = true; // flag para animar
  scene.add(crib);

  // Dibujos infantiles en las paredes
  for (let i = 0; i < 4; i++) {
    const draw = createPainting('child', 0.35, 0.45);
    const angle = i / 4;
    draw.position.set(
      22 + Math.cos(angle * Math.PI * 2) * 3.7,
      1.5,
      14 + Math.sin(angle * Math.PI * 2) * 3.7
    );
    draw.rotation.y = -angle * Math.PI * 2 + Math.PI;
    scene.add(draw);
  }

  // Caballito de madera tirado en el suelo
  const horse = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.3, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x4a2818, roughness: 0.95 })
  );
  horse.position.set(24, 0.2, 16);
  horse.rotation.z = Math.PI / 2 - 0.2;
  scene.add(horse);

  // Una muñeca en el suelo
  const dollHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xd0c2a8, roughness: 1 })
  );
  dollHead.position.set(20, 0.08, 14.5);
  scene.add(dollHead);
  const dollBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.18, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x5a3030, roughness: 1 })
  );
  dollBody.position.set(20, 0.16, 14.5);
  scene.add(dollBody);

  // Nota de la buhardilla
  const atticNote = createNote(0.22, 0.28);
  atticNote.position.set(22, 0.025, 12.2);
  atticNote.rotation.x = -Math.PI / 2;
  atticNote.userData.interactable = true;
  atticNote.userData.prompt = 'leer nota';
  atticNote.userData.itemId = 'note_attic';
  atticNote.userData.noteText = '(escrito por una niña): "papá dice que el señor del armario no es real. pero le he oído otra vez. dice mi nombre."';
  scene.add(atticNote);
  interactables.push(atticNote);

  // Puerta de vuelta al dormitorio
  const atticReturnDoor = createTeleportDoor('volver abajo');
  atticReturnDoor.position.set(19.5, 1.05, 13);
  atticReturnDoor.rotation.y = Math.PI / 2;
  atticReturnDoor.userData.teleportTo = { x: 8.25, y: 1.65, z: -10, yaw: Math.PI / 2 }; // mirando al oeste hacia el corredor lateral
  scene.add(atticReturnDoor);
  interactables.push(atticReturnDoor);

  // ===========================================================
  // TRIGGER de ESCONDERSE en el armario de la sala
  // ===========================================================
  const hideZone = {
    box: new THREE.Box3(
      new THREE.Vector3(-4.7, 0, -27.0),
      new THREE.Vector3(-3.7, 2, -26.0)
    ),
    name: 'wardrobe',
  };

  // -------------------------------------------------------------
  // ESCONDITES — 3 sitios donde meterte. Cada uno es un trigger
  // invisible delante de un mueble. Todos llaman al mismo callback.
  // -------------------------------------------------------------
  let hideRequestedCallback = null;
  function makeHideTrigger(x, y, z, prompt) {
    const t = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 1.6, 0.4),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    t.position.set(x, y, z);
    t.userData.interactable = true;
    t.userData.prompt = prompt;
    t.userData.hideAction = true;
    t.userData.action = () => { if (hideRequestedCallback) hideRequestedCallback(); };
    scene.add(t);
    interactables.push(t);
    return t;
  }

  // 1) Armario grande de la sala (existente)
  makeHideTrigger(-3.7, 1.0, -26.5, 'esconderse en el armario');

  // 2) Armario adicional en el dormitorio — primero el mueble
  const bedroomWardrobe = createWardrobe();
  bedroomWardrobe.position.set(10.4, 0, -6.5);
  bedroomWardrobe.rotation.y = Math.PI / 2; // mira al oeste (jugador entrando del corredor)
  scene.add(bedroomWardrobe);
  colliders.push(new THREE.Box3().setFromObject(bedroomWardrobe));
  // Trigger delante del armario del dormitorio
  makeHideTrigger(9.8, 1.0, -6.5, 'esconderse en el armario');

  // 3) Debajo de la cama (la cama está en 9.0, 0, -11.5; ancho 1.4)
  // Trigger al lado de la cama mirándola por el costado
  makeHideTrigger(8.0, 0.4, -11.5, 'meterse bajo la cama');

  // ===========================================================
  // SALIDA — puerta trasera del pasillo (la "victoria")
  // ===========================================================
  const exitDoorPivot = new THREE.Group();
  exitDoorPivot.position.set(-0.9, 0, 0.05);
  scene.add(exitDoorPivot);
  const exitDoorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 2.6, 0.08),
    new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.95 })
  );
  exitDoorMesh.position.set(0.9, 1.3, 0);
  exitDoorMesh.userData.interactable = true;
  exitDoorMesh.userData.prompt = 'cerrada';
  exitDoorMesh.userData.exitDoor = true; // marca para main.js
  exitDoorPivot.add(exitDoorMesh);
  interactables.push(exitDoorMesh);
  const exitDoorState = { unlocked: false };
  // Collider para que NO se pueda atravesar antes de la victoria
  const exitCollider = new THREE.Box3(
    new THREE.Vector3(-0.9, 0, -0.06),
    new THREE.Vector3( 0.9, 2.6,  0.16)
  );
  colliders.push(exitCollider);

  // Cambiar la action de la puerta principal: ahora requiere llave
  const originalDoorAction = doorMesh.userData.action;
  let requireKeyCallback = null;
  doorMesh.userData.action = () => {
    // Si la puerta sigue cerrada, requerimos llave (consultamos a main.js)
    if (!doorState.open && !doorState.openedOnce) {
      if (requireKeyCallback) {
        const hasKey = requireKeyCallback();
        if (!hasKey) {
          showSubtitle('está cerrada con llave...', 2000);
          return;
        }
      }
    }
    originalDoorAction();
  };

  // ---------- TELARAÑAS (procedural, en esquinas oscuras) ----------
  const cobwebTex = makeCobwebTexture();
  function addCobweb(x, y, z, rotY, scale = 0.7) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(scale, scale),
      new THREE.MeshBasicMaterial({
        map: cobwebTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
        side: THREE.DoubleSide,
      })
    );
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    scene.add(m);
  }
  // Esquinas del pasillo principal (en lo alto)
  addCobweb(-1.35,  2.85,  -1.0,  Math.PI / 2, 0.8);
  addCobweb( 1.35,  2.85,  -17,  -Math.PI / 2, 0.8);
  addCobweb(-1.35,  2.85, -12,    Math.PI / 2, 0.7);
  // Sala
  addCobweb(-4.85, 2.9, -27, Math.PI / 2, 1.1);
  addCobweb( 4.85, 2.9, -19, -Math.PI / 2, 1.0);
  // Baño
  addCobweb(-6.85, 2.8, -9.5, Math.PI / 2, 0.7);
  // Buhardilla (telarañas grandes)
  addCobweb(18.2, 2.3, 11, Math.PI / 2, 1.3);
  addCobweb(25.8, 2.3, 17, -Math.PI / 2, 1.3);
  // Sótano
  addCobweb(18.2, 2.4, -2, Math.PI / 2, 1.0);
  addCobweb(25.8, 2.4, 4, -Math.PI / 2, 1.0);

  // ---------- POLVO FLOTANTE ----------
  const dust = addDustParticles(scene);

  // ---------- API helpers ----------
  function addFloor(cx, cz, w, d) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), floorMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(cx, 0, cz);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  function addCeiling(cx, cz, w, d, h) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), ceilingMat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(cx, h, cz);
    scene.add(mesh);
  }

  /**
   * Pared "AABB" simple. (cx, cz) centro. Anchura X=w, profundidad Z=d.
   * Si se pasa el 6º argumento (yBase), la pared empieza ahí (para dinteles).
   */
  function addWall(cx, cz, w, d, h, yBase = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mat = wallMat.clone();
    // Repetir la textura proporcionalmente a la cara mayor
    if (w > d) mat.map = wallTex.clone(), mat.map.repeat.set(Math.max(1, w / 2), Math.max(1, h / 2)), mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping, mat.map.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, yBase + h / 2, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    // Collider AABB (3D)
    const box = new THREE.Box3().setFromObject(mesh);
    colliders.push(box);
  }

  // ---------- Update ----------
  const ritualCandleLights = []; // se rellena en el primer update
  function update(dt, playerPos) {
    const now = performance.now();
    // Animar puerta hacia targetAngle
    doorPivot.rotation.y += (doorState.targetAngle - doorPivot.rotation.y) * Math.min(1, dt * 4);
    // Animar puerta de salida
    if (exitDoorOpenState.target !== exitDoorOpenState.current) {
      exitDoorOpenState.current += (exitDoorOpenState.target - exitDoorOpenState.current) * Math.min(1, dt * 4);
      exitDoorPivot.rotation.y = exitDoorOpenState.current;
    }

    // Hacer flotar/temblar muy ligeramente la nota para que se vea "encontrable"
    noteMesh.position.y = 0.02 + Math.sin(now * 0.002) * 0.003;

    // Vela mesa parpadea suavemente
    if (candle) candle.material.emissiveIntensity = 0.55 + Math.sin(now * 0.012) * 0.15 + Math.random() * 0.05;

    // TV con estática (solo redibujamos ~1 de cada 2 frames para ahorrar)
    if (tv) tv.update(dt, now * 0.001);

    // Cuna mecedora — oscila despacio
    if (crib) crib.rotation.z = Math.sin(now * 0.0015) * 0.06;

    // Cajón de la mesilla — lerp suave hacia su target
    if (drawerState && Math.abs(drawerState.target - drawerState.current) > 0.0005) {
      drawerState.current += (drawerState.target - drawerState.current) * Math.min(1, dt * 7);
      ns.drawer.position.z = drawerState.base + drawerState.current;
    }

    // Velas del ritual: parpadeo suave (las recolectamos la primera vez)
    if (ritualCandleLights.length === 0) {
      scene.traverse(obj => { if (obj.userData && obj.userData.candle) ritualCandleLights.push(obj); });
    }
    for (const cl of ritualCandleLights) {
      cl.intensity = 0.4 + Math.sin(now * 0.008 + cl.position.x) * 0.18 + Math.random() * 0.08;
    }

    // Polvo
    dust.update(dt);

    // Triggers de susto
    if (playerPos) {
      for (const t of triggers) {
        if (t.fired) continue;
        if (t.box.containsPoint(playerPos)) {
          t.fired = true;
          t.onEnter();
        }
      }
    }
  }

  // ---------- Estado de la puerta de salida ----------
  const exitDoorOpenState = { target: 0, current: 0 };
  exitDoorMesh.userData.action = () => {
    if (!exitDoorState.unlocked) {
      showSubtitle('necesitas abrir la otra puerta primero...', 2200);
      return;
    }
    // Abierta → victoria (main.js lo detecta vía callback)
    exitDoorOpenState.target = -Math.PI * 0.6;
    if (onExitOpenedCallback) onExitOpenedCallback();
  };

  let onExitOpenedCallback = null;
  function unlockExitDoor() {
    exitDoorState.unlocked = true;
    exitDoorMesh.userData.prompt = 'salir';
  }

  function onScare(cb) { scareCallback = cb; }
  function onMainDoorOpened(cb) { mainDoorOpenedCallback = cb; }
  function onMainDoorRequiresKey(cb) { requireKeyCallback = cb; }
  function onExitOpened(cb) { onExitOpenedCallback = cb; }
  function onHideRequested(cb) { hideRequestedCallback = cb; }

  return {
    colliders,
    interactables,
    triggers,
    figure,
    update,
    onScare,
    onMainDoorOpened,
    onMainDoorRequiresKey,
    onExitOpened,
    onHideRequested,
    unlockExitDoor,
    hideZone,
    setFigureTexture,
    clearFigureTexture,
    // Datos del mapa para chase / minimapa
    mainDoorPosition: new THREE.Vector3(0, 1.5, -18),
    exitDoorPosition: new THREE.Vector3(0, 1.5, 0.05),
  };
}

// =============================================================
// Texturas procedurales (CanvasTexture)
// =============================================================

/**
 * Crea una textura ruidosa con dos colores base y opcionalmente
 * estilo "planks" (vetas horizontales) o "plaster" (manchas).
 */
function makeNoiseTexture(colorA, colorB, intensity = 2, size = 256, style = 'plaster') {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');

  // Base
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, size, size);

  // Ruido fino píxel a píxel
  const img = ctx.getImageData(0, 0, size, size);
  const colA = hexToRgb(colorA);
  const colB = hexToRgb(colorB);
  for (let i = 0; i < img.data.length; i += 4) {
    const t = Math.random();
    const mix = t * t * intensity * 0.4;
    img.data[i]     = lerp(colA.r, colB.r, mix) + (Math.random() - 0.5) * 12;
    img.data[i + 1] = lerp(colA.g, colB.g, mix) + (Math.random() - 0.5) * 12;
    img.data[i + 2] = lerp(colA.b, colB.b, mix) + (Math.random() - 0.5) * 12;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  if (style === 'planks') {
    // Líneas horizontales largas con tono más oscuro
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    const plankH = size / 8;
    for (let y = 0; y < size; y += plankH) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    // Vetas
    ctx.strokeStyle = 'rgba(0,0,0,0.15)';
    for (let i = 0; i < 50; i++) {
      ctx.beginPath();
      const y = Math.random() * size;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(
        size * 0.3, y + (Math.random() - 0.5) * 10,
        size * 0.7, y + (Math.random() - 0.5) * 10,
        size, y
      );
      ctx.stroke();
    }
  } else {
    // Plaster: manchas suaves
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.25})`;
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, Math.random() * 20 + 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.magFilter = THREE.NearestFilter; // estética PS1
  tex.minFilter = THREE.LinearMipMapLinearFilter;
  return tex;
}

function hexToRgb(hex) {
  const v = parseInt(hex.replace('#', ''), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}
function lerp(a, b, t) { return a + (b - a) * t; }

// -------- Sonido del cajón (procedural, madera arrastrándose) --------
let _drawerAudioCtx = null;
function playDrawerSound(opening) {
  try {
    if (!_drawerAudioCtx) _drawerAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const ac = _drawerAudioCtx;
    if (ac.state === 'suspended') ac.resume();
    const now = ac.currentTime;
    const dur = 0.45;
    // Capa 1: ruido marrón filtrado (arrastre)
    const bufSize = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
    const d = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + (0.02 * white)) / 1.02;
      const t = i / bufSize;
      const env = Math.sin(Math.PI * t);   // envolvente suave
      d[i] = lastOut * 4 * env;
    }
    const src = ac.createBufferSource(); src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = opening ? 480 : 380;
    bp.Q.value = 1.2;
    const g = ac.createGain();
    g.gain.value = 0.18;
    src.connect(bp).connect(g).connect(ac.destination);
    src.start(now);
    // Capa 2: pequeño "tac" al final (golpe del tope)
    setTimeout(() => {
      const tac = ac.createOscillator();
      tac.type = 'square';
      tac.frequency.setValueAtTime(220, ac.currentTime);
      tac.frequency.exponentialRampToValueAtTime(70, ac.currentTime + 0.05);
      const tg = ac.createGain();
      tg.gain.setValueAtTime(0.10, ac.currentTime);
      tg.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.06);
      tac.connect(tg).connect(ac.destination);
      tac.start(); tac.stop(ac.currentTime + 0.08);
    }, dur * 1000 - 30);
  } catch (e) { /* silent */ }
}

// -------- Helper subtítulo (acceso global vía window) --------
function showSubtitle(text, durationMs = 3500) {
  const el = document.getElementById('subtitle');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), durationMs);
}

// =============================================================
// CUADROS — texturas pintadas en canvas + marco de madera
// =============================================================

function createPainting(type, frameW = 0.6, frameH = 0.8) {
  const group = new THREE.Group();

  // Marco
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a1810, roughness: 0.95 });
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(frameW + 0.08, frameH + 0.08, 0.04),
    frameMat
  );
  group.add(frame);

  // Lienzo
  const canvasTex = makePaintingCanvas(type);
  const canvasMat = new THREE.MeshStandardMaterial({
    map: canvasTex,
    roughness: 1.0,
    emissive: 0x100806,
    emissiveIntensity: 0.18,
  });
  const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(frameW, frameH), canvasMat);
  canvasMesh.position.z = 0.025;
  group.add(canvasMesh);

  return group;
}

function makePaintingCanvas(type) {
  const w = 256, h = 320;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');

  // Lienzo envejecido (papel/tela sucia)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#7a6448');
  grad.addColorStop(1, '#3a2e1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Ruido fino para textura de pintura craquelada
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 35;
    img.data[i]     = Math.max(0, Math.min(255, img.data[i]   + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i+1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i+2] + n));
  }
  ctx.putImageData(img, 0, 0);

  // Dibujo principal según tipo
  switch (type) {
    case 'family':  drawFamilyPortrait(ctx, w, h); break;
    case 'eye':     drawEye(ctx, w, h); break;
    case 'child':   drawChildFace(ctx, w, h); break;
    case 'sigil':   drawSigil(ctx, w, h); break;
    case 'decayed': drawDecayedPortrait(ctx, w, h); break;
  }

  // Manchas oscuras de humedad / decay
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.25 + 0.05})`;
    ctx.beginPath();
    ctx.arc(Math.random() * w, Math.random() * h, Math.random() * 25 + 10, 0, Math.PI * 2);
    ctx.fill();
  }

  // Viñeta interna del cuadro (bordes desgastados)
  const vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, h * 0.7);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function drawFamilyPortrait(ctx, w, h) {
  // Tres figuras de pie. La del medio tiene la cara TACHADA con marcas rojas.
  const xs = [w * 0.25, w * 0.5, w * 0.75];
  xs.forEach((x, i) => {
    // Cuerpo (formas oscuras)
    ctx.fillStyle = 'rgba(18, 16, 14, 0.92)';
    ctx.beginPath();
    ctx.ellipse(x, h * 0.72, w * 0.12, h * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cabeza
    ctx.fillStyle = 'rgba(180, 158, 130, 0.9)';
    ctx.beginPath();
    ctx.arc(x, h * 0.4, w * 0.08, 0, Math.PI * 2);
    ctx.fill();
    // Cuello
    ctx.fillStyle = 'rgba(160, 138, 110, 0.9)';
    ctx.fillRect(x - w * 0.025, h * 0.46, w * 0.05, h * 0.04);

    if (i === 1) {
      // Cara central TACHADA — varias cruces rojas violentas
      ctx.strokeStyle = 'rgba(110, 18, 12, 0.95)';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(x - w * 0.075 + (Math.random() - 0.5) * 6, h * 0.33 + k * 4);
        ctx.lineTo(x + w * 0.075 + (Math.random() - 0.5) * 6, h * 0.46 + k * 4);
        ctx.moveTo(x - w * 0.075 + (Math.random() - 0.5) * 6, h * 0.46 - k * 4);
        ctx.lineTo(x + w * 0.075 + (Math.random() - 0.5) * 6, h * 0.33 - k * 4);
        ctx.stroke();
      }
    } else {
      // Caras laterales: ojos como huecos negros
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(x - w * 0.025, h * 0.39, 4, 6, 0, 0, Math.PI * 2);
      ctx.ellipse(x + w * 0.025, h * 0.39, 4, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      // Boca cerrada delgada
      ctx.strokeStyle = 'rgba(20, 10, 8, 0.95)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.025, h * 0.435);
      ctx.lineTo(x + w * 0.025, h * 0.435);
      ctx.stroke();
    }
  });
}

function drawEye(ctx, w, h) {
  const cx = w / 2, cy = h / 2;
  // Esclerótica
  ctx.fillStyle = 'rgba(225, 205, 180, 0.95)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.4, h * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  // Párpado de arriba (sombra)
  ctx.fillStyle = 'rgba(40, 28, 20, 0.5)';
  ctx.beginPath();
  ctx.ellipse(cx, cy - h * 0.06, w * 0.4, h * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  // Iris
  ctx.fillStyle = '#2c1a08';
  ctx.beginPath();
  ctx.arc(cx, cy, h * 0.15, 0, Math.PI * 2);
  ctx.fill();
  // Iris highlight (ámbar)
  ctx.fillStyle = 'rgba(120, 70, 25, 0.8)';
  ctx.beginPath();
  ctx.arc(cx, cy, h * 0.12, 0, Math.PI * 2);
  ctx.fill();
  // Pupila gigante
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(cx, cy, h * 0.085, 0, Math.PI * 2);
  ctx.fill();
  // Brillo
  ctx.fillStyle = 'rgba(255, 240, 220, 0.6)';
  ctx.beginPath();
  ctx.arc(cx - h * 0.04, cy - h * 0.04, h * 0.015, 0, Math.PI * 2);
  ctx.fill();
  // Venas rojas
  ctx.strokeStyle = 'rgba(130, 30, 22, 0.7)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * w * 0.38, cy + Math.sin(a) * h * 0.18);
    ctx.bezierCurveTo(
      cx + Math.cos(a) * w * 0.25, cy + Math.sin(a) * h * 0.13,
      cx + Math.cos(a) * w * 0.20, cy + Math.sin(a) * h * 0.10,
      cx + Math.cos(a) * h * 0.16, cy + Math.sin(a) * h * 0.13
    );
    ctx.stroke();
  }
}

function drawChildFace(ctx, w, h) {
  const cx = w / 2, cy = h * 0.42;
  // Cara pálida
  ctx.fillStyle = 'rgba(195, 178, 158, 0.92)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.28, h * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  // Pelo
  ctx.fillStyle = 'rgba(50, 30, 22, 0.92)';
  ctx.beginPath();
  ctx.ellipse(cx, cy - h * 0.16, w * 0.30, h * 0.10, 0, 0, Math.PI * 2);
  ctx.fill();
  // Ojos demasiado oscuros y separados
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(cx - w * 0.13, cy - h * 0.03, w * 0.028, 0, Math.PI * 2);
  ctx.arc(cx + w * 0.13, cy - h * 0.03, w * 0.028, 0, Math.PI * 2);
  ctx.fill();
  // Ojeras
  ctx.fillStyle = 'rgba(40, 30, 25, 0.5)';
  ctx.beginPath();
  ctx.ellipse(cx - w * 0.13, cy + h * 0.005, w * 0.05, h * 0.02, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + w * 0.13, cy + h * 0.005, w * 0.05, h * 0.02, 0, 0, Math.PI * 2);
  ctx.fill();
  // Sonrisa demasiado ancha
  ctx.strokeStyle = '#1a0a08';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.22, cy + h * 0.08);
  ctx.quadraticCurveTo(cx, cy + h * 0.20, cx + w * 0.22, cy + h * 0.08);
  ctx.stroke();
  // Insinuación de dientes
  ctx.fillStyle = 'rgba(220, 210, 190, 0.85)';
  for (let i = -3; i <= 3; i++) {
    ctx.fillRect(cx + i * w * 0.035 - 2, cy + h * 0.11, 5, 8);
  }
  // Cuerpo difuso
  ctx.fillStyle = 'rgba(35, 25, 18, 0.85)';
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.88, w * 0.30, h * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawSigil(ctx, w, h) {
  const cx = w / 2, cy = h / 2;
  ctx.strokeStyle = 'rgba(110, 25, 18, 0.9)';
  ctx.lineWidth = 2;

  // Doble círculo
  ctx.beginPath(); ctx.arc(cx, cy, w * 0.32, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, w * 0.20, 0, Math.PI * 2); ctx.stroke();

  // Pentagrama invertido
  ctx.beginPath();
  const r = w * 0.28;
  for (let i = 0; i < 5; i++) {
    const a1 = (i * 2 * Math.PI / 5) + Math.PI / 2;
    const x1 = cx + Math.cos(a1) * r;
    const y1 = cy + Math.sin(a1) * r;
    const a2 = ((i * 2 + 2) * Math.PI / 5) + Math.PI / 2;
    const x2 = cx + Math.cos(a2) * r;
    const y2 = cy + Math.sin(a2) * r;
    if (i === 0) ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.closePath();
  ctx.stroke();

  // Runas alrededor
  ctx.font = 'bold 22px serif';
  ctx.fillStyle = 'rgba(80, 18, 14, 0.85)';
  ctx.textAlign = 'center';
  const runes = ['☿', '☉', '☽', '♄', '♃', '♁', '∞', 'ᚱ'];
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(runes[i % runes.length],
                 cx + Math.cos(ang) * w * 0.38,
                 cy + Math.sin(ang) * h * 0.32 + 8);
  }

  // Goteos de sangre
  ctx.fillStyle = 'rgba(90, 18, 12, 0.7)';
  for (let i = 0; i < 4; i++) {
    const dx = cx + (Math.random() - 0.5) * w * 0.4;
    const dy0 = cy + h * 0.15 + Math.random() * 20;
    const dl = Math.random() * 30 + 10;
    ctx.fillRect(dx, dy0, 2, dl);
    ctx.beginPath();
    ctx.arc(dx + 1, dy0 + dl, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawDecayedPortrait(ctx, w, h) {
  // Retrato sepia clásico — caballero. Lo destruimos con manchas negras.
  const cx = w / 2, cy = h * 0.42;
  // Traje
  ctx.fillStyle = 'rgba(42, 28, 18, 0.95)';
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.32, h);
  ctx.lineTo(cx - w * 0.26, h * 0.62);
  ctx.lineTo(cx - w * 0.10, h * 0.55);
  ctx.lineTo(cx + w * 0.10, h * 0.55);
  ctx.lineTo(cx + w * 0.26, h * 0.62);
  ctx.lineTo(cx + w * 0.32, h);
  ctx.closePath();
  ctx.fill();
  // Camisa blanca
  ctx.fillStyle = 'rgba(180, 160, 130, 0.85)';
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.10, h * 0.55);
  ctx.lineTo(cx, h * 0.65);
  ctx.lineTo(cx + w * 0.10, h * 0.55);
  ctx.closePath();
  ctx.fill();
  // Cara
  ctx.fillStyle = 'rgba(165, 142, 110, 0.95)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.18, h * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  // Pelo
  ctx.fillStyle = 'rgba(38, 26, 20, 0.95)';
  ctx.beginPath();
  ctx.ellipse(cx, cy - h * 0.13, w * 0.21, h * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  // Bigote denso
  ctx.fillStyle = 'rgba(30, 20, 14, 0.95)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + h * 0.07, w * 0.09, h * 0.025, 0, 0, Math.PI * 2);
  ctx.fill();
  // Ojos
  ctx.fillStyle = '#1a1410';
  ctx.beginPath();
  ctx.ellipse(cx - w * 0.06, cy - h * 0.01, w * 0.018, h * 0.012, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + w * 0.06, cy - h * 0.01, w * 0.018, h * 0.012, 0, 0, Math.PI * 2);
  ctx.fill();
  // DECAY — manchas negras enormes que devoran la cara
  ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
  for (let i = 0; i < 14; i++) {
    const dx = cx + (Math.random() - 0.5) * w * 0.45;
    const dy = cy + (Math.random() - 0.5) * h * 0.45;
    const rr = Math.random() * 18 + 6;
    ctx.beginPath();
    ctx.arc(dx, dy, rr, 0, Math.PI * 2);
    ctx.fill();
  }
  // Grieta vertical
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx + w * 0.05, 0);
  let xx = cx + w * 0.05;
  for (let y = 0; y < h; y += 8) {
    xx += (Math.random() - 0.5) * 4;
    ctx.lineTo(xx, y);
  }
  ctx.stroke();
}

// =============================================================
// MUEBLES — placeholders simples a base de BoxGeometry
// =============================================================

function createChair(fallen = false) {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x3a2614, roughness: 0.95 });

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.45), wood);
  seat.position.y = 0.42;
  group.add(seat);

  const back = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.04), wood);
  back.position.set(0, 0.7, -0.20);
  group.add(back);

  for (const [lx, lz] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.42, 0.04), wood);
    leg.position.set(lx, 0.21, lz);
    group.add(leg);
  }

  if (fallen) {
    group.rotation.x = Math.PI / 2;
    group.rotation.z = (Math.random() - 0.5) * 0.4;
    group.position.y = 0.22; // tumbada en el suelo
  }
  return group;
}

function createTable() {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x2a1a0e, roughness: 0.92 });

  const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.85), wood);
  top.position.y = 0.78;
  group.add(top);

  for (const [lx, lz] of [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.78, 0.07), wood);
    leg.position.set(lx, 0.39, lz);
    group.add(leg);
  }
  return group;
}

// =============================================================
// Telaraña procedural (CanvasTexture con alfa)
// Líneas radiales desde una esquina + líneas concéntricas curvadas
// =============================================================
function makeCobwebTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  // Fondo transparente
  ctx.clearRect(0, 0, size, size);

  // Origen en una esquina superior izquierda (la telaraña cuelga de ahí)
  const ox = 10, oy = 10;
  ctx.strokeStyle = 'rgba(200, 200, 200, 0.75)';
  ctx.lineWidth = 1;
  ctx.lineCap = 'round';

  // Radiales
  const radials = 9;
  const radiusMax = size * 1.15;
  for (let i = 0; i < radials; i++) {
    const ang = (i / (radials - 1)) * (Math.PI * 0.5);
    const x = ox + Math.cos(ang) * radiusMax;
    const y = oy + Math.sin(ang) * radiusMax;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  // Hilos transversales (arcos curvos entre radiales sucesivos)
  ctx.strokeStyle = 'rgba(220, 220, 220, 0.5)';
  for (let r = 30; r < radiusMax; r += 26) {
    for (let i = 0; i < radials - 1; i++) {
      const a1 = (i / (radials - 1)) * (Math.PI * 0.5);
      const a2 = ((i + 1) / (radials - 1)) * (Math.PI * 0.5);
      const x1 = ox + Math.cos(a1) * r;
      const y1 = oy + Math.sin(a1) * r;
      const x2 = ox + Math.cos(a2) * r;
      const y2 = oy + Math.sin(a2) * r;
      // pequeño "ondulado" en el medio
      const mx = (x1 + x2) / 2 + (Math.random() - 0.5) * 6;
      const my = (y1 + y2) / 2 + (Math.random() - 0.5) * 6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
    }
  }

  // Pequeñas motas de polvo atrapadas
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  for (let i = 0; i < 8; i++) {
    const r = Math.random() * radiusMax * 0.8 + 20;
    const a = Math.random() * Math.PI * 0.5;
    ctx.beginPath();
    ctx.arc(ox + Math.cos(a) * r, oy + Math.sin(a) * r, 1.2 + Math.random(), 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

// =============================================================
// Nota (papel sobre el suelo o mueble)
// =============================================================
function createNote(w = 0.22, h = 0.28) {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      color: 0xd9c8a8, roughness: 1, side: THREE.DoubleSide,
      emissive: 0x080603, emissiveIntensity: 0.5,
    })
  );
}

// =============================================================
// Llave (cilindro con relieve)
// =============================================================
function createKey() {
  const group = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xc8a060, roughness: 0.4, metalness: 0.7,
    emissive: 0x3a2818, emissiveIntensity: 0.5
  });
  // Anilla
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 8, 16), metalMat);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);
  // Cuerpo
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 8), metalMat);
  body.rotation.z = Math.PI / 2;
  body.position.x = 0.075;
  group.add(body);
  // Dientes
  for (let i = 0; i < 2; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.025, 0.016), metalMat);
    tooth.position.set(0.115 - i * 0.025, -0.022, 0);
    group.add(tooth);
  }
  return group;
}

// =============================================================
// Puerta de teleport (versión simplificada: tablón con tirador)
// =============================================================
function createTeleportDoor(label = '') {
  const group = new THREE.Group();
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 2.1, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x2a1810, roughness: 0.95 })
  );
  group.add(door);
  // Tirador
  const handle = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xb8a060, roughness: 0.4, metalness: 0.6 })
  );
  handle.position.set(0.4, 0, 0.06);
  group.add(handle);

  group.userData.interactable = true;
  group.userData.prompt = label;
  group.userData.isTeleport = true;
  return group;
}

// =============================================================
// Círculo ritual con pentagrama (textura procedural)
// =============================================================
function createRitualCircle() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(0,0,0,0)';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(150, 25, 18, 0.95)';
  ctx.lineWidth = 4;

  // Doble círculo
  ctx.beginPath(); ctx.arc(256, 256, 220, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(256, 256, 180, 0, Math.PI * 2); ctx.stroke();

  // Pentagrama (invertido)
  ctx.beginPath();
  const r = 200;
  for (let i = 0; i < 5; i++) {
    const a1 = (i * 2 * Math.PI / 5) + Math.PI / 2;
    const x1 = 256 + Math.cos(a1) * r;
    const y1 = 256 + Math.sin(a1) * r;
    const a2 = ((i * 2 + 2) * Math.PI / 5) + Math.PI / 2;
    const x2 = 256 + Math.cos(a2) * r;
    const y2 = 256 + Math.sin(a2) * r;
    if (i === 0) ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.closePath(); ctx.stroke();

  // Runas alrededor
  ctx.font = 'bold 36px serif';
  ctx.fillStyle = 'rgba(110, 20, 16, 0.85)';
  ctx.textAlign = 'center';
  const runes = ['☿', '☉', '☽', '♄', '♃', '♁', '∞', 'ᚱ', 'ᚦ'];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    ctx.fillText(runes[i % runes.length],
                 256 + Math.cos(ang) * 240,
                 256 + Math.sin(ang) * 240 + 12);
  }

  // Goteos de sangre
  ctx.fillStyle = 'rgba(90, 12, 8, 0.85)';
  for (let i = 0; i < 12; i++) {
    const x = 256 + (Math.random() - 0.5) * 380;
    const y = 256 + (Math.random() - 0.5) * 380;
    ctx.beginPath();
    ctx.arc(x, y, Math.random() * 10 + 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, side: THREE.DoubleSide
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), mat);
  plane.rotation.x = -Math.PI / 2;
  return plane;
}

// =============================================================
// Cuna mecedora
// =============================================================
function createCrib() {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x2a1810, roughness: 0.95 });

  // Base
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.55), wood);
  base.position.y = 0.4;
  group.add(base);

  // Patines curvos (placeholder: dos cajas inclinadas)
  for (const lx of [-0.45, 0.45]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.7), wood);
    skid.position.set(lx, 0.025, 0);
    skid.rotation.x = 0;
    group.add(skid);
    // Soportes a la base
    const support = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4, 0.05), wood);
    support.position.set(lx, 0.22, 0);
    group.add(support);
  }

  // Barrotes laterales (largo)
  for (let i = -4; i <= 4; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 6), wood);
    bar.position.set(i * 0.1, 0.7, 0.275);
    group.add(bar);
    const bar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 6), wood);
    bar2.position.set(i * 0.1, 0.7, -0.275);
    group.add(bar2);
  }

  // Barandilla superior
  const top1 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.03, 0.04), wood);
  top1.position.set(0, 0.95, 0.275);
  group.add(top1);
  const top2 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.03, 0.04), wood);
  top2.position.set(0, 0.95, -0.275);
  group.add(top2);

  // Sábana ensangrentada dentro
  const sheet = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.04, 0.5),
    new THREE.MeshStandardMaterial({ color: 0xb09080, roughness: 1 })
  );
  sheet.position.y = 0.46;
  group.add(sheet);
  const bloodSheet = new THREE.Mesh(
    new THREE.CircleGeometry(0.18, 10),
    new THREE.MeshBasicMaterial({ color: 0x3a0606, transparent: true, opacity: 0.85 })
  );
  bloodSheet.rotation.x = -Math.PI / 2;
  bloodSheet.position.set(0.1, 0.49, 0.05);
  group.add(bloodSheet);

  return group;
}

function createBed() {
  const group = new THREE.Group();
  const frameMat   = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.92 });
  const fabricMat  = new THREE.MeshStandardMaterial({ color: 0x4a3530, roughness: 0.98 });
  const pillowMat  = new THREE.MeshStandardMaterial({ color: 0xa49680, roughness: 1 });
  const sheetMat   = new THREE.MeshStandardMaterial({ color: 0x8a7a64, roughness: 1 });

  // Marco base
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.28, 2.1), frameMat);
  frame.position.y = 0.14;
  group.add(frame);

  // Colchón
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.18, 2.0), fabricMat);
  mattress.position.y = 0.37;
  group.add(mattress);

  // Sábana arrugada (un poco más arriba del colchón)
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.04, 1.5), sheetMat);
  sheet.position.set(0, 0.47, 0.25);
  sheet.rotation.z = 0.04;
  group.add(sheet);

  // Almohada (en la cabecera, -Z)
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.4), pillowMat);
  pillow.position.set(0, 0.51, -0.7);
  group.add(pillow);

  // Cabecero
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 0.08), frameMat);
  head.position.set(0, 0.73, -1.05);
  group.add(head);

  return group;
}

function createNightstand() {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x32200f, roughness: 0.92 });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x1a1208, roughness: 1.0 });

  // CARCASA: 5 paneles (sin frontal) — para que se vea hueco al abrir
  const W = 0.5, H = 0.6, D = 0.42, T = 0.025;

  const left = new THREE.Mesh(new THREE.BoxGeometry(T, H, D), wood);
  left.position.set(-W/2 + T/2, H/2, 0);
  group.add(left);

  const right = new THREE.Mesh(new THREE.BoxGeometry(T, H, D), wood);
  right.position.set(W/2 - T/2, H/2, 0);
  group.add(right);

  const top = new THREE.Mesh(new THREE.BoxGeometry(W, T, D), wood);
  top.position.set(0, H - T/2, 0);
  group.add(top);

  const bot = new THREE.Mesh(new THREE.BoxGeometry(W, T, D), wood);
  bot.position.set(0, T/2, 0);
  group.add(bot);

  const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, T), wood);
  back.position.set(0, H/2, -D/2 + T/2);
  group.add(back);

  // CAJÓN deslizable (sub-grupo)
  const drawer = new THREE.Group();
  drawer.position.set(0, 0.32, 0);

  const dw = W - T*2 - 0.01;    // ancho interior
  const dh = 0.18;               // alto cajón
  const dd = D - 0.02;           // profundidad

  // Frente (lo que se ve cuando está cerrado)
  const front = new THREE.Mesh(
    new THREE.BoxGeometry(dw + 0.01, dh, 0.02),
    wood
  );
  front.position.set(0, 0, dd/2 + 0.01);
  drawer.add(front);

  // Suelo del cajón
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(dw - 0.01, 0.012, dd - 0.01),
    woodDark
  );
  floor.position.set(0, -dh/2 + 0.006, 0);
  drawer.add(floor);

  // Laterales del cajón (visibles cuando abierto)
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(
      new THREE.BoxGeometry(0.01, dh - 0.005, dd - 0.01),
      wood
    );
    side.position.set(sx * (dw/2 - 0.005), 0, 0);
    drawer.add(side);
  }
  // Pared trasera
  const dback = new THREE.Mesh(
    new THREE.BoxGeometry(dw - 0.01, dh - 0.005, 0.01),
    wood
  );
  dback.position.set(0, 0, -dd/2 + 0.005);
  drawer.add(dback);

  // Tirador (pomo dorado)
  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.025, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xb8a060, roughness: 0.35, metalness: 0.7,
      emissive: 0x3a2810, emissiveIntensity: 0.4 })
  );
  knob.position.set(0, 0, dd/2 + 0.034);
  drawer.add(knob);

  group.add(drawer);
  return { group, drawer };
}

function createCouch() {
  const group = new THREE.Group();
  const fabric = new THREE.MeshStandardMaterial({ color: 0x4a3026, roughness: 0.98 });
  const wood   = new THREE.MeshStandardMaterial({ color: 0x1a1008, roughness: 0.95 });

  // Base
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.35, 0.85), wood);
  base.position.y = 0.18;
  group.add(base);
  // Cojín
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.22, 0.7), fabric);
  seat.position.set(0, 0.47, 0.05);
  group.add(seat);
  // Respaldo
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 0.22), fabric);
  back.position.set(0, 0.72, -0.32);
  group.add(back);
  // Brazos
  for (const lx of [-0.85, 0.85]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.85), fabric);
    arm.position.set(lx, 0.55, 0);
    group.add(arm);
  }
  // Cojín suelto
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.55), fabric);
  cushion.position.set(0.4, 0.58, 0.05);
  cushion.rotation.y = 0.3;
  group.add(cushion);
  return group;
}

function createBookshelf() {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x281810, roughness: 0.95 });

  // Marco
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.0, 0.35), wood);
  body.position.y = 1.0;
  group.add(body);
  // 4 baldas internas (visualmente)
  for (let i = 1; i <= 4; i++) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.02, 0.33), wood);
    shelf.position.set(0, i * 0.4, 0);
    group.add(shelf);
  }
  // Libros aleatorios por balda
  const bookColors = [0x5a2a18, 0x2a3550, 0x4a3a18, 0x2a4a2a, 0x5a4030, 0x18283a];
  for (let level = 0; level < 4; level++) {
    const y = 0.2 + level * 0.4;
    let x = -0.5;
    while (x < 0.5) {
      const w = 0.04 + Math.random() * 0.06;
      const h = 0.22 + Math.random() * 0.12;
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, 0.22),
        new THREE.MeshStandardMaterial({ color: bookColors[Math.floor(Math.random() * bookColors.length)], roughness: 0.85 })
      );
      book.position.set(x + w/2, y + h/2, 0.0);
      group.add(book);
      x += w + 0.005;
    }
  }
  return group;
}

// =============================================================
// TV con estática animada — canvas redibujado cada frame,
// más PointLight azulada parpadeando hacia el sofá.
// =============================================================
function createFlickerTV() {
  const group = new THREE.Group();
  const caseMat = new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.85 });

  // Carcasa CRT
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.5, 0.55), caseMat);
  body.position.y = 0.25;
  group.add(body);

  // Pantalla — canvas 128x96 (4:3) con estática regenerada cada frame
  const sw = 128, sh = 96;
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = sw; screenCanvas.height = sh;
  const sctx = screenCanvas.getContext('2d');
  // Primera "estática" inicial
  const initImg = sctx.createImageData(sw, sh);
  for (let i = 0; i < initImg.data.length; i += 4) {
    const v = Math.random() * 255;
    initImg.data[i] = initImg.data[i+1] = initImg.data[i+2] = v;
    initImg.data[i+3] = 255;
  }
  sctx.putImageData(initImg, 0, 0);

  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.minFilter = THREE.NearestFilter;
  screenTex.magFilter = THREE.NearestFilter;

  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.42), screenMat);
  screen.position.set(0, 0.27, 0.276);
  group.add(screen);

  // Pequeño bisel oscuro alrededor de la pantalla (efecto de marco)
  // No hace falta — la carcasa ya lo simula.

  // Mandos
  const knobMat = new THREE.MeshStandardMaterial({ color: 0x46463a, roughness: 0.6 });
  for (let i = 0; i < 2; i++) {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 10), knobMat);
    k.rotation.x = Math.PI / 2;
    k.position.set(0.25, 0.10 + i * 0.08, 0.28);
    group.add(k);
  }

  // Antenas
  const antMat = new THREE.MeshStandardMaterial({ color: 0xa0a0a0, roughness: 0.5, metalness: 0.6 });
  const a1 = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.65, 6), antMat);
  a1.position.set(-0.18, 0.78, 0);
  a1.rotation.z = 0.35;
  group.add(a1);
  const a2 = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.55, 6), antMat);
  a2.position.set(0.18, 0.74, 0);
  a2.rotation.z = -0.45;
  group.add(a2);

  // Luz puntual azulada que sale del frente de la TV
  const tvLight = new THREE.PointLight(0x9bd8ff, 0.0, 5.5, 1.6);
  tvLight.position.set(0, 0.3, 0.7);
  group.add(tvLight);

  // Buffer reutilizable para evitar GC
  let frameCounter = 0;
  let lastImg = sctx.createImageData(sw, sh);

  return {
    group,
    update(dt, time) {
      // Estática a ~30 fps (cada 2 frames) — barata
      frameCounter++;
      if (frameCounter % 2 === 0) {
        const img = lastImg;
        const data = img.data;
        // Brillo global respira para variar
        const breathing = 0.65 + Math.sin(time * 1.7) * 0.25;
        for (let i = 0; i < data.length; i += 4) {
          // 2 valores discretos (negro/blanco) ⇒ aspecto crudo VHS
          const v = (Math.random() < 0.5 ? 0 : 235) * breathing;
          data[i] = data[i+1] = data[i+2] = v;
          data[i+3] = 255;
        }
        // Tear horizontal aleatorio
        if (Math.random() < 0.08) {
          const y = Math.floor(Math.random() * sh);
          const lineLen = sw * 4;
          const start = y * sw * 4;
          for (let x = 0; x < lineLen; x += 4) {
            data[start + x] = data[start + x + 1] = data[start + x + 2] = 245;
          }
        }
        sctx.putImageData(img, 0, 0);
        screenTex.needsUpdate = true;
      }

      // Parpadeo agresivo de la PointLight
      const r = Math.random();
      let intensity;
      if (r < 0.05)       intensity = 0;                        // apagón
      else if (r < 0.20)  intensity = 0.3 + Math.random() * 0.4;// bajón
      else                intensity = 1.4 + Math.sin(time * 23) * 0.3 + Math.random() * 0.15;
      tvLight.intensity = intensity;
    }
  };
}

function createWardrobe() {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x2a1c10, roughness: 0.9 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x3a261a, roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.1, 0.5), wood);
  body.position.y = 1.05;
  group.add(body);

  // Puerta entreabierta
  const doorL = new THREE.Mesh(new THREE.BoxGeometry(0.48, 2.0, 0.05), doorMat);
  doorL.position.set(-0.25, 1.05, 0.27);
  doorL.rotation.y = -0.25; // ligeramente abierta — algo asoma dentro
  group.add(doorL);

  const doorR = new THREE.Mesh(new THREE.BoxGeometry(0.48, 2.0, 0.05), doorMat);
  doorR.position.set(0.25, 1.05, 0.255);
  group.add(doorR);

  // Manijas
  const handleMat = new THREE.MeshStandardMaterial({ color: 0xb8a060, roughness: 0.4, metalness: 0.6 });
  const h1 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), handleMat);
  h1.position.set(-0.02, 1.05, 0.30);
  group.add(h1);
  const h2 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), handleMat);
  h2.position.set(0.42, 1.05, 0.30);
  group.add(h2);

  // Sombra negra "asomando" desde dentro del armario entreabierto
  const lurk = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 1.6),
    new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide })
  );
  lurk.position.set(-0.15, 1.05, 0.18);
  lurk.rotation.y = 0.3;
  group.add(lurk);

  return group;
}

// =============================================================
// POLVO — partículas que flotan y se ven cruzar el haz de linterna
// =============================================================

function addDustParticles(scene) {
  const count = 280;
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);

  const respawn = (i) => {
    positions[i * 3]     = (Math.random() - 0.5) * 9;
    positions[i * 3 + 1] = Math.random() * 2.9 + 0.2;
    positions[i * 3 + 2] = -Math.random() * 28 + 2;
    velocities[i * 3]     = (Math.random() - 0.5) * 0.08;
    velocities[i * 3 + 1] = -0.015 - Math.random() * 0.02;
    velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.08;
  };
  for (let i = 0; i < count; i++) respawn(i);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: 0xeae3d2,
    size: 0.022,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  scene.add(points);

  return {
    update(dt) {
      const t = performance.now() * 0.0008;
      const arr = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        // Movimiento principal
        arr[i * 3]     += velocities[i * 3] * dt;
        arr[i * 3 + 1] += velocities[i * 3 + 1] * dt;
        arr[i * 3 + 2] += velocities[i * 3 + 2] * dt;
        // Vaivén leve (corriente de aire)
        arr[i * 3]     += Math.sin(t + i) * 0.0008;
        arr[i * 3 + 2] += Math.cos(t * 1.3 + i * 0.5) * 0.0008;
        // Reset cuando se va al suelo o se sale demasiado
        if (arr[i * 3 + 1] < 0.05 || arr[i * 3 + 1] > 3.0) respawn(i);
      }
      geo.attributes.position.needsUpdate = true;
    }
  };
}
