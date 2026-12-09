# SKYFIRE — realistic Three.js jet flight & dogfight game

Free-flight over a 44 × 44 km island landscape with mountains, lakes, ocean and cumulus clouds, plus dogfights against AI MiG-29s. You fly a textured PBR F-14 Tomcat or F-22 Raptor. Graphics run on Three.js r181 with Vite, and the game works fully offline.

## Run it (macOS)

You need Node.js **20.19+ or 22+**. Check with `node -v`; install from nodejs.org or with `brew install node`.

```bash
cd threejs-flight-game
npm install          # only installs three + vite
npm run dev          # → open http://localhost:5173 in Chrome
```

Optimised static build (best for recording):

```bash
npm run build        # outputs dist/
npm run serve        # → open http://localhost:8080 in Chrome
```

`npm run preview` also works (http://localhost:4173). The `dist/` folder is fully static, so any web server can host it. It uses relative paths and needs no internet.

## Controls

| Key | Action |
|---|---|
| **W / S** (or ↑ / ↓) | Pitch: W = nose down, S = pull up (flight-sim style; "Invert" in the pause menu flips it) |
| **A / D** (or ← / →) | Roll left / right |
| **Q / E** | Yaw (rudder) left / right |
| **Shift / Ctrl** (or **=** / **−**) | Throttle up / down (holding Shift at 100 % lights the afterburner) |
| **Tab** | Afterburner (hold) |
| **Space** / left mouse | Gun (M61 Vulcan with tracers) |
| **F** / right mouse | Fire an IR missile (wait for the lock tone, a solid red diamond) |
| **X** | Flares (decoy incoming missiles) |
| **C** | Cycle camera: chase → cockpit → cinematic → orbit |
| **1 / 2 / 3 / 4** | Chase / cockpit / cinematic / orbit camera (drag and scroll to orbit) |
| **V** | Cinematic camera; press again for the next shot (fly-by, orbit, long lens, over-shoulder, front hero) |
| **H** | Hide/show the HUD (for clean recordings) |
| **M** | Mute/unmute (master volume is in the pause menu) |
| **O** | Autopilot: the AI flies your jet and dogfights for you (great for hands-free cinematic recording) |
| **B** | Slow motion on/off |
| **I** | FPS counter |
| **Esc / P** | Pause menu: quality, volume, invert pitch, mouse flight, FPS |

Mouse flight is optional (pause menu). Click the canvas to lock the pointer; the mouse then works as a virtual stick.

Gameplay: enemies arrive in waves 5–8 km ahead. Follow the HUD arrows and radar. A gun kill or missile kill scores +100 ("SPLASH ONE!"). A missile-warning tone means an enemy has launched; break hard and pop flares (X). Flying into terrain or being shot down respawns you after 4 s.

## Sound

All audio is synthesised live with WebAudio, so there are no sample files. Sounds include:
- Engine whine and rumble that follow throttle, plus an afterburner roar.
- Wind that rises with speed and buffet at high G.
- Gunfire, missile launch and rocket whoosh, explosions (delayed by the speed of sound at range), hit thuds and flares.
- Missile seek/lock tones and the missile-warning beep.

Enemy jets use positional 3D (HRTF) audio with Doppler. Audio starts when you click **START** (browsers need a user gesture). Use **M** to mute; the volume slider is in the pause menu.

## Recording tips for X (16:9 HD)

1. Use `npm run build && npm run serve` (production build, smoother than dev), Chrome, laptop plugged in.
2. Make the window **1920 × 1080** or use full screen with `⌃⌘F` / View → Enter Full Screen. The game renders at any 16:9 size.
3. On the start screen pick **High** quality, which suits an M4 Pro. **Ultra** = 2× pixel ratio, 4K shadows and SMAA; use it for slow cinematic clips. Press **I** to check FPS.
4. Press **H** to hide the HUD for cinematic shots and keep it on for "gameplay" clips. Good sequences to record:
   - **3** or **V** cinematic camera plus **Tab** afterburner, low over the mountain ridges.
   - **O** autopilot so the AI dogfights while you change cameras.
   - **B** slow-mo right as a missile hits.
5. Record with `⇧⌘5` (macOS screen recording) or OBS at 60 fps. Choose "Record Selected Portion" over the browser viewport.
6. Unmute and give a system-audio source to OBS if you want the engine and explosions in the clip. macOS `⇧⌘5` does not capture system audio by default.

## Quality presets

| | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Pixel ratio | 1 | 1 | 1.5 | 2 |
| Shadows | off | 2K | 2K | 4K |
| Terrain mesh | 512² | 768² | 1024² | 1024² |
| AA | FXAA | FXAA | SMAA | SMAA |
| Bloom | – | ✓ | ✓ | ✓ |
| Cloud clusters | 45 | 70 | 95 | 130 |

You can also set it with a URL, for example `?quality=ultra&plane=f22&enemies=6`.

## Tech overview (`src/`)

- `core/`
  - `Game.js`: loop, spawning, scoring, lock-on, events.
  - `Input.js`: keyboard and mouse.
  - `Settings.js`: quality presets and saved settings.
- `world/`
  - `Atmosphere.js`: HDRI sky dome, PMREM environment, sun with a shadow camera that follows the action, height fog with sun in-scattering.
  - `Terrain.js` + `terrainGen.js`/`terrain.worker.js`: 1024² heightfield generated in a Web Worker, with baked soft shadows and AO. Splat shader blends grass, forest, dirt, sand, triplanar rock and snow from ambientCG PBR textures.
  - `Ocean.js`: Fresnel/HDRI reflections, sun glitter, shallow-water and surf colours.
  - `Clouds.js`: depth-sorted lit billboard puffs.
- `aircraft/`
  - `ModelLibrary.js`: meshopt GLB loading and PBR upgrade with clear-coat paint and glass canopy.
  - `FlightModel.js`: lift/drag/AOA/G-limit/stall at 120 Hz.
  - `Aircraft.js`: afterburner, wingtip vortices, contrails, damage smoke.
- `ai/EnemyAI.js`: patrol, engage, break and defend states; lead pursuit, gun/missile solutions, flares, terrain avoidance.
- `weapons/Weapons.js`: HDR instanced tracers with swept-sphere hits, and IR missiles with gimbal limit, flare decoys and proximity fuse.
- `effects/`: instanced smoke, fire and sparks, ribbon trails, afterburner shock diamonds, explosions and debris.
- `camera/CameraRig.js`: chase, cockpit, 5 cinematic shots, orbit, and camera shake.
- `render/PostFX.js`: UnrealBloom → grade (speed blur, chromatic fringe, vignette, film grain) → ACES → SMAA/FXAA. Depth uses reversed-Z, falling back to a log depth buffer.
- `audio/AudioSystem.js`: procedural WebAudio engine.
- `ui/HUD.js`: canvas fighter HUD (pitch ladder, heading tape, radar, target boxes, gun pipper).

## Dev tools (optional)

- `tools/screenshots.mjs`: headless Chrome screenshots. Run `npm i --no-save puppeteer-core`, start the dev server, then run `node tools/screenshots.mjs http://localhost:5173/ screenshots 1920 1080`.
- `tools/prepare-models.mjs`: the GLB pipeline used to make `public/models/*.glb`:
  - removes landing gear;
  - auto-orients the model (nose +Z);
  - scales it to real length;
  - converts textures to WebP and compresses with meshopt.

  Needs `npm i --no-save @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions sharp meshoptimizer` and the original Sketchfab GLBs. The processed models are already included.

See `CREDITS.md` for asset licences.
