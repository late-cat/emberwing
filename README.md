<div align="center">

# Emberwing

**A 3D dragon-riding action game built with Three.js and Vite.**

Ride Ashra across fortified valleys, walled harbours, and the Iron Crown's capital — diving through flak and chains, breathing fire, and burning strongholds to ash.

[![Play on VibeDock](https://img.shields.io/badge/Play%20on-VibeDock-ea580c?style=for-the-badge)](https://vibedock-games.vercel.app/#/play/3)
[![Three.js](https://img.shields.io/badge/Three.js-0.187-000000?style=for-the-badge&logo=three.js)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-8.4-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![JavaScript](https://img.shields.io/badge/JavaScript-ESM-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)

[**Play on VibeDock →**](https://vibedock-games.vercel.app/#/play/3) · [Features](#features) · [Campaign](#campaign) · [Controls](#controls) · [Getting Started](#getting-started) · [Licences](#assets--licences)

<br>

![Emberwing Highcrown capital](public/assets/ui/ch_capital.jpg)

</div>

---

## Features

- **Procedural dragon & rider animation:** Custom 55-bone dragon rig driven live by flight state — wing beats, glides, folds, dives, barrel rolls, flaring, and a posed rider seated in the saddle (`src/dragon/`, `src/game/flight.js`).
- **Destructible cities & fortifications:** Instanced stone and timber houses, keeps, citadels, piers, ships, and walls across three distance LOD tiers with spreading fire fronts, charring, and collapse (`src/world/city.js`).
- **Baked worlds & atmosphere:** Eroded heightfield terrain with river/sea shading, volumetric clouds, instanced fir/oak/maple forests, and 2K HDRI lighting (`src/world/`, `src/render/`).
- **Garrison & siege defences:** Patrolling archer and gunner instances, wall cannons, ballistas, flak guns, searchlights, and the Dragonbane (`src/game/soldiers.js`, `src/game/enemies.js`).
- **Flipbook fire, smoke & debris:** Blender Mantaflow-simulated flame, smoke, and explosion flipbooks paired with flying rubble and embers (`src/fx/`).
- **Audio & voiced story:** Layered CC0 roars, screeches, wing flaps, artillery, crowd reactions, music, garrison shouts, and voiced character dialogue (`src/audio/audio.js`).
- **Roost upgrades & codex:** Earn embers from destroying Crown targets to upgrade Ashra's strength and unlock alternate flames (`src/ui/menu.js`).

## Campaign

| Chapter | Title | Region | Preview |
| --- | --- | --- | --- |
| **I** | **Border Fort** | The Ashen March | <img src="public/assets/ui/ch_fort.jpg" width="220" alt="Border Fort"> |
| **II** | **Harbour City** | Saltgate | <img src="public/assets/ui/ch_harbour.jpg" width="220" alt="Harbour City"> |
| **III** | **Highcrown** | Seat of the Iron Crown | <img src="public/assets/ui/ch_capital.jpg" width="220" alt="Highcrown"> |

## Controls

| Action | Key / Mouse |
| --- | --- |
| Steer dragon | `Mouse` |
| Breathe fire (hold) | `Left Click` |
| Beat wings / Flare & slow | `W` / `S` |
| Boost | `Shift` |
| Barrel roll to dodge | `A` / `D` |
| Break a chain | `Space` |
| Switch camera (saddle / chase) | `C` |
| Pause | `Esc` |
| Toggle frame-rate overlay | `F` |

*Quality preset (`Low` / `Medium` / `High` / `Ultra`), FOV, speed blur, camera shake, film grain, adaptive resolution, difficulty, and comfort toggles (`Steady view`, `Automatic rise`) are available in **Settings**.*

## Getting Started

```bash
git clone https://github.com/late-cat/emberwing.git
cd emberwing
npm install
npm run dev
```

Open **`http://127.0.0.1:5391`** in your browser.

To create a production build:

```bash
npm run build
```

### Auxiliary Pages

- **`dragon.html`** — Standalone viewer for inspecting Ashra's rigged mesh and animations.
- **`sounds.html`** — Sound board listing the game's audio cues and voice lines.

## Project Structure

```text
emberwing/
├── index.html          # Main game entry page
├── dragon.html         # Standalone dragon viewer
├── sounds.html         # Audio and voice reference page
├── vite.config.js      # Vite build configuration
├── src/
│   ├── audio/          # Spatial audio engine, music and voice playback
│   ├── data/           # Campaign chapters, upgrades, codex and story scripts
│   ├── dragon/         # Procedural dragon rig, rider pose solver and viewer
│   ├── fx/             # Flipbook flames, smoke plumes, blasts and debris
│   ├── game/           # Flight physics, garrison soldiers and siege weapons
│   ├── render/         # WebGL engine, quality tiers, haze and sky dome
│   ├── ui/             # HUD, chapter cards, roost shop, codex and credits
│   └── world/          # Terrain, water, clouds, forests, cities and GLB loader
├── public/
│   ├── assets/         # GLB models (with LODs), FX atlases, HDRIs, terrain, audio
│   └── fonts/          # Self-hosted Cinzel & Cormorant Garamond (woff2)
├── tools/              # Path baker, FX atlas, sheet and GLB inspection utilities
└── docs/ASSETS.md      # Full asset sources and licence attributions
```

## Assets & Licences

All third-party 3D tree packs (**Sketchfab CC BY 4.0**), skies and ground scans (**Poly Haven CC0**), sound effects and music (**Freesound CC0**), voice model licences (**University of Edinburgh CC BY 4.0**, **Alibaba Qwen Apache 2.0**), self-hosted fonts (**SIL OFL**), and **Three.js (MIT)** attributions are documented in [docs/ASSETS.md](docs/ASSETS.md) and displayed on the in-game Credits screen.

---

<div align="center"><sub>Created by <b>Bapi Mondal</b></sub></div>
