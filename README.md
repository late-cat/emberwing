# Emberwing

**Play it on VibeDock:** https://vibedock-games.vercel.app/#/play/3

A 3D dragon-riding action game built with Three.js and Vite. Fly Ashra across fortified valleys, harbours, and citadels — breathing fire, dodging flak, chains, and wall guns, and burning down the Crown's strongholds across three chapters.

## Features

- **Procedural dragon & rider flight:** 55-bone rigged dragon with dynamic wing beats, dives, barrel rolls, flaring, and a posed rider seated in the saddle (`src/dragon/`, `src/game/flight.js`).
- **Destructible cities & fortifications:** Instanced stone and timber buildings, keeps, citadels, harbour piers, ships, and walls with three LOD bands, spreading fire, charring, and collapse (`src/world/city.js`).
- **Three campaign chapters:** Fort, Harbour, and Highcrown Capital with eroded heightfield terrain, rivers/sea shader, volumetric clouds, and instanced forests (`src/data/chapters.js`, `src/world/`).
- **Garrison & siege weapons:** Instanced patrolling soldiers, wall cannons, ballistas, flak guns, and the Dragonbane (`src/game/soldiers.js`, `src/game/enemies.js`).
- **Fire, smoke & debris FX:** Flipbook-animated flames, rising smoke plumes, explosions, and flying rubble (`src/fx/`).
- **Audio & voice:** Layered CC0 Freesound roars, wing flaps, fire, artillery, music, garrison shouts, and voiced story lines (`src/audio/audio.js`).
- **Roost upgrades & codex:** Spend earned embers on strength upgrades and flame styles (`src/ui/menu.js`).
- **Auxiliary pages:** Standalone dragon viewer (`dragon.html`) and sound index (`sounds.html`).

## Getting Started

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (defaults to `http://127.0.0.1:5391`).

To build for production:

```bash
npm run build
```

## Controls

- **Mouse:** Steer
- **Hold Click:** Breathe fire
- **W / S:** Beat wings / Flare & slow
- **Shift:** Boost
- **A / D:** Barrel roll to dodge
- **Space:** Break a chain
- **C:** Toggle saddle / chase camera
- **Esc / F:** Pause / Frame-rate overlay

## Assets & Licences

All third-party 3D tree packs (Sketchfab CC BY 4.0), Poly Haven CC0 skies/textures, Freesound CC0 audio/music, voice licences (University of Edinburgh CC BY 4.0, Alibaba Qwen Apache 2.0), Google Fonts (SIL OFL), and Three.js (MIT) are documented in [docs/ASSETS.md](docs/ASSETS.md) and credited on the in-game Credits screen.
