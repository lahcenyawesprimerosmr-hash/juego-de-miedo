# STATIC — prototipo de terror en primera persona

Juego de terror atmosférico para navegador, hecho con **HTML5 + CSS + JavaScript** y **Three.js**.
Estética PS1 / VHS: paleta desaturada, scanlines, aberración cromática, grano de cinta.

## 🎮 Cómo se juega

1. Te despiertas en una casa cerrada.
2. **Explora** las habitaciones (pasillo, baño, dormitorio, sala, salón con TV, sótano ritual, buhardilla).
3. Busca una **llave** escondida en alguno de los muebles.
4. **Abre la puerta del fondo** del pasillo... pero algo te estará esperando.
5. **Huye** hasta la entrada antes de que la figura te alcance. Puedes **esconderte** en el armario.

### Controles

| Tecla | Acción |
|---|---|
| `WASD` | mover |
| `Shift` | correr (consume stamina) |
| `Mouse` | mirar |
| `E` / `Click` | interactuar / esconderse / salir |
| `F` | linterna on/off |
| `Tab` | abrir/cerrar diario |
| `Esc` | pausa |

## 🚀 Cómo lanzarlo

⚠️ **No funciona con doble click** sobre `index.html` — usa ES Modules con import maps, que requieren `http://` o `https://`. Tienes que servirlo desde un servidor local.

### Opción 1: Python (lo más fácil)

```bash
python -m http.server 8080
```

Abre `http://localhost:8080`.

### Opción 2: Node

```bash
npx serve .
```

### Opción 3: PHP

```bash
php -S localhost:8080
```

### Opción 4: VSCode

Instala la extensión **Live Server** y pulsa `Go Live` desde `index.html`.

## 🖼️ Imágenes personalizadas

Hay dos formas:

**A) Panel del juego** — botón "personalizar imágenes" en la pantalla de inicio. Se guardan en `localStorage` (solo en tu navegador).

**B) Archivos en disco** — coloca:
- `assets/textures/screamer.jpg` → la cara a pantalla completa
- `assets/textures/figure.png` (o `monstruo.png`) → el sprite 3D del perseguidor

Si pones ambos, el panel tiene prioridad. Quita la imagen del panel para usar la de disco.

## 🛠️ Estructura del proyecto

```
/
├── index.html              # entry point
├── css/style.css           # HUD, overlays VHS, menús, etc.
├── js/
│   ├── main.js             # orquestador: render, post-process, audio, game state
│   ├── controls.js         # FPS controls, stamina, colisiones, raycaster
│   ├── environment.js      # geometría, muebles, items, audio del cajón, etc.
│   └── lighting.js         # ambient + linterna con cookie + flicker
└── assets/
    ├── textures/           # placeholders + tus imágenes personalizadas
    ├── sounds/             # (vacío — el audio se genera proceduralmente)
    └── models/             # (vacío — TODO: meter modelos GLTF)
```

## 🎵 Audio

Todo se genera **proceduralmente con WebAudio** (sin samples externos):
- Drone de baja frecuencia (dos sawtooths detuneados con LFO sobre lowpass)
- Pasos, crujidos, golpes, pasos lejanos
- Grito de chica con formantes vocálicos + vibrato + saturación tanh
- Latido cardíaco que se acelera al acercarse el perseguidor
- Susurros direccionales en estéreo

## 🔧 Tecnologías

- [Three.js](https://threejs.org/) r160 (vía CDN + import maps)
- WebAudio API
- Canvas 2D para texturas procedurales (paredes, cuadros, screamer fallback, estática de TV)
- CSS animations para shake/flash del screamer

## 📜 Licencia

Uso libre. Si te sirve de base para algo, una mención al repo se agradece.
