# Emberwing: assets, sources and licences

Every model, texture, sky, sound, voice and font shipped in the game is listed below with its source and licence.

## Custom Project Models

| In the game | Assets | Notes |
| --- | --- | --- |
| Ashra (hero dragon) | `ashra.glb`, `ashra_jaw.json`, `ashra_wing.bin` | Custom 55-bone dragon rig; procedural wing/flight animation in `src/dragon/dragon.js` |
| Kael (rider) & saddle | `kael.glb`, `saddle.glb` | Rigged biped model seated and posed in code (`src/dragon/rider.js`) |
| Guns | `cannon_a`, `cannon_wall`, `ballista_a`, `flak_gun`, `dragonbane`, `searchlight` | |
| Soldiers | `soldier_archer`, `soldier_gunner`, `soldiers_archer`, `soldiers_gunner` | Baked to nine posed meshes per kind for instanced rendering |
| City & fortifications | `house_timber_a/b`, `house_stone_a/b`, `tavern`, `market_hall`, `church`, `watchtower`, `wall_tower`, `wall_straight_a/b`, `gatehouse`, `keep`, `citadel`, `citadel_b`, `foundry`, `armoury`, `windmill`, `barn`, `granary_tower`, `fountain`, `pavilion`, `lighthouse`, `harbor_crane`, `magazine`, `pier`, `warehouse`, `sea_fort`, `bridge`, `wall_segment` | Includes baked `<name>_far.glb` distant LOD copies |
| Ships and props | `warship_a/b`, `barge`, `tent`, `cart`, `market_stall`, `powder_barrels` | |

## Sketchfab (CC BY 4.0)

All Sketchfab packs below are credited on the in-game Credits screen.

| In the game | Model | Author |
| --- | --- | --- |
| Firs (`firs_lod`, `firs_far`) | [Realistic fir trees pack (LODS, gameready)](https://sketchfab.com/3d-models/realistic-fir-trees-pack-lods-gameready-f58e8b6d733e4b0586e5b7db847b89e7) | lolipop_1707 |
| Oaks (`oaks_lod`, `oaks_far`) | [Oak trees pack (17var, LODs, seasons, gameready)](https://sketchfab.com/3d-models/oak-trees-pack-17var-lods-seasons-gameready-a5e4e64f9f1d4089bdcc6170a9333393) | lolipop_1707 |
| Maples, orchard trees (`maples_lod`, `maples_far`) | [Maple trees pack (lowpoly, game ready, LODs)](https://sketchfab.com/3d-models/maple-trees-pack-lowpoly-game-ready-lods-b5d2833c258f4054a01ee2b4ef85adf0) | lolipop_1707 |

## Poly Haven (CC0)

- **Skies (2k HDR):** `sunflowers_puresky`, `kloofendal_48d_partly_cloudy_puresky`, `kiara_1_dawn`.
- **Ground & surface scans:** `aerial_grass_rock`, `aerial_rocks_02`, `cliff_side`, `snow_field_aerial`, `cobblestone_floor_04`.

## Procedural & Simulated Assets

- **Terrain & path maps:** Eroded heightfields, rivers, coast, roads, fields, and forest masks (`public/assets/terrain/`).
- **Fire, smoke & blasts:** Mantaflow simulation flipbooks baked in Blender (`public/assets/fx/*.webp`).
- **Water, clouds, haze, flags, wing sail, UI:** Code.

## Sound & Music (Freesound, CC0)

All Freesound recordings used under Creative Commons 0 (HQ previews, edited and layered):

- **Dragon:** 145729, 442964, 85568, 398908 (roars), 527844, 734900 (growls), 320345 (pain), 119515 (breathing), 342204 (snarls).
- **Dragon scream layers (`screech_1..4`):** 125388 (monster screech), 442564 (monster shriek), 53263 (pterodactyl), 583615 (eagle), 233278 & 233279 (dinosaur calls).
- **Fire, wind & wings:** 387924, 260555, 698209 (fire), 439242, 403051 (wind), 389634, 389633, 362405, 596541 (wing flaps).
- **Combat & world:** 187767, 448002, 177556, 482993, 156500 (guns and blasts), 427979 (whoosh), 249810 (crossbow), 370877 (chains), 147913 (bell), 491405 (crowd), 487142, 721600 (collapse), 384401 (crowd of men), 435716 (crowd panic), 169628, 556976, 173944 (male screams), 57204 (crowd shout), 539956, 512490 (war horns).
- **Music (author 3968818):** 608811 (battle), 603711 (menu), 608813 (boss), 716385 (victory).
- Additional procedural audio effects are synthesised in `src/audio/audio.js`.

## Voices

- **Brenna:** Piper TTS (MIT) with `en_GB-alba-medium` (University of Edinburgh, CC BY 4.0).
- **Garrison shouts (`shout_1..12`):** Piper TTS (MIT) with CSTR VCTK voices p226, p232, p243, p254, p256, p270 (`en_GB-vctk-medium`, University of Edinburgh, CC BY 4.0).
- **Kael:** Qwen3-TTS-12Hz-1.7B-VoiceDesign (Alibaba Qwen, Apache 2.0 licence); designed from a text description with no cloned recording.

## Fonts & Engine

- **Cinzel** and **Cormorant Garamond** (SIL Open Font Licence, self-hosted woff2 under `public/fonts/`).
- **Three.js** (MIT Licence).
