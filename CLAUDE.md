# APNA NAGPUR — 3D Open-World Browser Game

## Project Vision
A hyper-local, instant-play 3D open-world browser game set in Nagpur, Maharashtra (inspired by Namma Benglooru / Gali Gali). Players ride a scooter through iconic Nagpur landmarks (Zero Mile Stone → Sitabuldi Market → Futala Lake), dodge Indian road chaos, and complete Tarri Poha delivery mini-missions.

## Tech Stack
- Next.js (App Router) + TypeScript + Tailwind CSS
- Three.js (pure TypeScript engine mounted via a clean React ref — avoid heavy re-renders)
- Procedural Web Audio API sound engine (zero broken external audio links)
- Target: Smooth 60 FPS on laptop & mid-range mobile browsers, Vercel-ready deployment

## Folder Architecture
- `src/engine/` — Core Three.js loop, renderer, scene, camera, lighting, input manager, audio
- `src/world/` — Roads, terrain, Zero Mile Stone, Sitabuldi facades, Futala Lake, signage texture generator
- `src/entities/` — Player scooter (Activa-style), NPC traffic (autos, bikes), stray cows, santra carts
- `src/ui/` — Minimal dark-mode HUD, speedometer, minimap, horn/mobile touch controls, start overlay
- `src/types/` — Shared interfaces and constants

## Non-Negotiable Rules
1. Keep the Three.js render loop completely decoupled from React state (use refs / throttled HUD callbacks at ~10–15 Hz).
2. Always cap pixel ratio: `Math.min(window.devicePixelRatio, 1.5)`.
3. Dispose geometries, materials, and textures properly on unmount (zero memory leaks).
4. Use procedural low-poly geometry + HTML `<canvas>` textures for Nagpur/Marathi/English signboards so the app runs instantly with zero missing external `.glb` or image dependencies.
5. Arcade physics only — scooter must feel fun, snappy, driftable, and never flip upside down.
6. Every milestone must compile cleanly (`npm run build`) with zero TypeScript errors.