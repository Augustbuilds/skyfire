---
name: skyfire
description: Build realistic browser flight games in Three.js — PBR jets over a huge believable island, weighty flight, readable dogfights, live-synthesised sound and cameras made for recording.
---

# Skyfire

Aim for "it feels real" at 60 fps in a browser tab. Real aircraft, textured and physically lit, fly over terrain so large you never see its edge. The flight has weight, combat stays readable, and every sound is synthesised live. It runs offline and is built to be recorded as much as played.

## The look

- **Aircraft:** real, recognisable jets (an F-14 Tomcat, an F-22 Raptor, MiG-29s for the enemy) as glTF models with PBR materials, never low-poly stand-ins. Moving parts are animated where the model allows: control surfaces, swing wings, afterburner nozzles.
- **World:** an island of about 44 × 44 km with ridges, snow-capped peaks, lakes, beaches and open ocean, all procedural and textured. No hard edge should ever come into view.
- **Sky:** a photographic HDR environment for lighting and reflections, plus tall cumulus that reads as volume. Aerial perspective gets thicker with distance.
- **Effects:** an afterburner cone and heat shimmer, smoke and missile trails, tracers, flares and explosions, all lit by the sun's colour.
- **HUD:** green symbology in the fighter style — speed and altitude tapes, a pitch ladder, target boxes, off-screen arrows and a radar. One key hides all of it.

## Flight

Throttle, pitch, roll and yaw all carry inertia and respond with lag that rises with speed. Speed bleeds off in climbs and hard turns, and the afterburner gives it back. High G brings a buffet, a camera shake and wind noise. Offer an "invert pitch" option and optional mouse flight. A crash or a kill respawns the player after four seconds.

## Combat

Enemies arrive in waves 5–8 km ahead, so there is always something to hunt. The gun fires visible tracers. IR missiles seek, play a growl, then a lock tone over a solid diamond. An incoming launch triggers a warning tone, and flares decoy it. Every kill gets a short call-out and +100.

## Sound

Synthesise everything with WebAudio, with no sample files:
- engine whine and rumble that follow throttle, and an afterburner roar;
- wind that rises with speed, and buffet at high G;
- guns, launches, whooshes, hits and flares;
- explosions delayed by the speed of sound at their distance;
- positional HRTF audio with Doppler for enemy jets.

Audio starts on the first click, as browsers require.

## Cameras for recording

Provide chase, cockpit, cinematic and orbit cameras. Add a cinematic director that cuts between shots: fly-by, long lens, over-shoulder, front hero. Add slow motion, an autopilot that flies and fights for you, an FPS counter and a hide-HUD key, so a creator can record clean 16:9 footage hands-free.

## Build it

The source is in [source/](source/README.md): three.js r181 bundled with Vite. Use `npm run dev` to play and `npm run build` for the static `dist/` the gallery serves. Node 20.19 or newer is required. Use relative paths only, so the build runs from any folder, offline. Pre-process models with `npm run prepare-models`. Every third-party model and texture is credited in [CREDITS.md](source/CREDITS.md).

## Before you ship

- 60 fps on a recent laptop at High quality, with a lower quality preset available.
- Nothing loads from the network after the page.
- The edge of the world is never visible.
- The HUD can be hidden, and autopilot plus the cinematic director give a clean minute of footage with no input.
- Every asset is credited.

## Prompts

Deliver each scene prompt as branded JSON with brand, author, flavour, title and prompt fields. Keep the flavour set to "Skyfire" and give each new example its own title. See [F-14 Tomcat](examples/f14-tomcat/f14-tomcat.json).
