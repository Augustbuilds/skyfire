# Skyfire

A design by [innocrafted codes](https://codes.innocrafted.com) · [@Augustbuilds](https://x.com/Augustbuilds). Built with GPT.

A realistic jet flight and dogfight game in the browser. Fly a PBR F-14 Tomcat or F-22 Raptor over a 44 × 44 km island
and take on waves of AI MiG-29s. **[Play it live](https://codes.innocrafted.com/play/skyfire/)**.

![An F-14 Tomcat over the island](examples/f14-tomcat/poster.webp)

## Features

- Fly a PBR F-14 Tomcat or F-22 Raptor over a 44 × 44 km island of ridges, snow peaks, lakes and ocean.
- A living sky: a photographic HDR environment, tall cumulus and haze that thickens with distance.
- Flight with weight: throttle, pitch, roll and yaw with inertia, afterburner, and buffet at high G.
- Dogfights against waves of AI MiG-29s, with a gun and tracers, IR missiles with a lock tone, and flares.
- A green fighter HUD with arrows and radar, which hides with one key.
- Every sound synthesised live, with positional 3D audio and Doppler.
- Chase, cockpit, cinematic and orbit cameras, an autopilot and slow motion for recording.

## How it's made

- **three.js r181**, bundled with **Vite**. The source is in [source/](source/README.md).
- The terrain is generated procedurally and textured with CC0 materials. The aircraft are glTF models, compressed with meshopt and lit with PBR materials.
- The audio is WebAudio synthesis: engine, wind, guns, missiles and explosions delayed by the speed of sound.
- `npm run build` produces a static `dist/` that runs offline from any folder.

## Assets and licences

| Asset | Author | Licence |
|---|---|---|
| F-14, F-22 and MiG-29 models | manilov.ap (Sketchfab) | CC BY 4.0, credit required |
| Sky (Kloofendal 48d Partly Cloudy) | Greg Zaal and Jarod Guest, Poly Haven | CC0 |
| Terrain textures | ambientCG | CC0 |
| three.js | three.js authors | MIT |
| Game code | Original | MIT |

Full list: [source/CREDITS.md](source/CREDITS.md). If you publish footage, credit: *"Aircraft models by manilov.ap (Sketchfab, CC BY 4.0)."*

## Controls

| Key | Action |
|---|---|
| W / S or ↑ / ↓ | Pitch |
| A / D or ← / → | Roll |
| Q / E | Yaw |
| Shift / Ctrl | Throttle up / down (Tab: afterburner) |
| Space or left mouse | Gun |
| F or right mouse | IR missile (wait for the lock tone) |
| X | Flares |
| C, 1–4, V | Cameras and the cinematic director |
| O / B / H | Autopilot / slow motion / hide HUD |
| Esc or P | Pause menu: quality, volume, invert pitch, mouse flight |

The full table is in [source/README.md](source/README.md).

To render any example to a video on your own machine, use [innocrafted-render](https://github.com/Augustbuilds/innocrafted-render): `node render.mjs ../skyfire --list`.

## Use the skill

Give your coding assistant [SKILL.md](SKILL.md) when starting a flight game. To use it in a chat, copy an example's JSON and
replace the title and scene with your idea.

| Example | JSON prompt |
|---|---|
| F-14 Tomcat | [f14-tomcat.json](examples/f14-tomcat/f14-tomcat.json) |
| Island Dogfight | [island-dogfight.json](examples/island-dogfight/island-dogfight.json) |

## Run the game

```bash
cd source
npm install && npm run dev      # http://localhost:5173
```

Controls, recording tips and the build are in the [game's README](source/README.md).

## Credits

Aircraft models by manilov.ap (Sketchfab, CC BY 4.0), sky by Poly Haven (CC0), terrain textures by ambientCG (CC0),
three.js (MIT). Full list: [CREDITS.md](source/CREDITS.md). Code: [MIT licence](LICENSE).
