# Credits & licences

## 3D aircraft models (CC BY 4.0, Creative Commons Attribution)

The original models from Sketchfab were processed for the game:
- landing gear removed;
- re-oriented and scaled to real-world length;
- textures re-encoded to WebP;
- meshes compressed with meshopt.

Materials were upgraded at runtime.

| File | Model | Author | Source | Licence |
|---|---|---|---|---|
| `public/models/f14.glb` | "F14" (F-14 Tomcat, VF-84 Jolly Rogers) | **manilov.ap** | https://sketchfab.com/3d-models/af915a32b088402f8b22e31f93af09af | CC BY 4.0 |
| `public/models/f22.glb` | "F22" (F-22 Raptor) | **manilov.ap** | https://sketchfab.com/3d-models/01b4128f65094d899e10c659e60f0858 | CC BY 4.0 |
| `public/models/mig29.glb` | "Mig29" (MiG-29 Fulcrum) | **manilov.ap** | https://sketchfab.com/3d-models/824b341826474fa483dcbc0fa3b15fb0 | CC BY 4.0 |

The files were retrieved through the Objaverse dataset mirror (allenai/objaverse on Hugging Face), which keeps each model's original Sketchfab licence.
Licence: https://creativecommons.org/licenses/by/4.0/

Suggested attribution for posts and videos: *"Aircraft models by manilov.ap (Sketchfab, CC BY 4.0)."*

## Sky / lighting (CC0)

- `public/hdr/kloofendal_48d_partly_cloudy_puresky_2k.hdr`, "Kloofendal 48d Partly Cloudy (Pure Sky)" by **Greg Zaal** and **Jarod Guest**, Poly Haven: https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky. CC0 1.0.

## Terrain textures (CC0), ambientCG — https://ambientcg.com

| File | Source material |
|---|---|
| `public/textures/terrain/grass_*` | Grass004 |
| `public/textures/terrain/rock_*` | Rock030 |
| `public/textures/terrain/snow_*` | Snow006 |
| `public/textures/terrain/sand_*` | Ground054 |
| `public/textures/terrain/dirt_*` | Ground037 |

All are CC0 1.0. Colour and normal maps were resized to 1024 px.

## Water

- `public/textures/water/waternormals.jpg`, from the three.js examples (https://github.com/mrdoob/three.js/tree/dev/examples/textures). MIT licence, © three.js authors.

## Audio

There are no audio files. Every sound (engines, afterburner, wind, gun, missiles, explosions, tones) is synthesised procedurally at runtime with the Web Audio API in `src/audio/AudioSystem.js`.

## Code & libraries

- three.js r181, MIT: https://threejs.org. This includes GLTFLoader, MeshoptDecoder, EffectComposer, UnrealBloomPass, SMAAPass/FXAA, Lensflare and RGBELoader/HDRLoader from `three/examples/jsm`.
- Vite, MIT: https://vitejs.dev
- All other code (terrain generation, shaders, flight model, AI, weapons, effects, HUD, audio) was written for this project.
- Procedural textures (cloud puffs, glows, fire) are generated at runtime.
