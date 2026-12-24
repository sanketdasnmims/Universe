# Architecture

```
backend/
  catalog/*.yaml            The universe, edited by hand. The single source of truth.
  universe_api/
    catalog/                YAML -> validated, positioned models (astrometry, orbits)
    api/                    HTTP routes, kept thin
    flight_log.py           Visited places, stored in SQLite
    pipeline/               Builds the static data and planet maps the frontend ships with
frontend/src/
  core/                     Units, maths, API client. No rendering, no state.
  sim/                      World, Ship, Voyage (route planner), Ground. Pure logic, unit tested.
  render/                   Three.js. Knows how things look, not why they move.
    bodies/ + shaders/      One recipe and one fragment shader per kind of object
    surface/                Terrain, rocks, footprints and wheel tracks
    sky/ effects/ models/   Star fields, exhaust, warp, lens, film grade, spacecraft, people
  mission/                  Directs the show: phases, camera work, input
  audio/                    Synthesised sound
  state/store.ts            The only bridge between the simulation and React
  ui/                       React components
tools/assets/               Turns NASA's source models into the .glb files the frontend ships with
```

Dependencies point one way: `ui -> mission -> render, sim -> core`. The mission writes to the store and React reads it; React acts by calling methods on `Mission`.

## Decisions worth knowing

**Positions are a frame plus an offset.** Docking needs millimetres and Andromeda is 2.4 x 10^19 km away, more digits than a double holds. So a `Place` is a frame (a star system or galaxy) plus km from its origin, and the camera adds metres on top. `World.rebase` changes frame as you travel.

**Celestial bodies are ray-traced, not meshed.** Each is a camera-facing quad whose shader intersects or marches the real shape. Edges are perfectly round at any range, and planet, air, clouds and rings share one lighting model. Rays start from the quad, so precision does not depend on distance.

**No shared depth buffer in space.** Bodies draw far to near. The ship and station draw afterwards in their own metre-scale scene with normal depth.

**The black hole traces light paths.** Rays are integrated through a Schwarzschild field, collecting light from the disk, then sample a cube map of the surrounding sky. The cube is retaken only when the camera moves far enough to matter.

**A warp jump is planned before it is flown.** `Voyage` lays out turn, slingshot, warp and orbit insertion as one path, and bends it around anything solid. Tests fly every destination from nine starting points and fail if a path comes within 1.05 radii of a star, planet or moon.

**The ground is one function, written twice.** `Ground.heightAt` (for boots and wheels) and `HEIGHT_GLSL` (for drawing) must give the same height. Change them together.

**A scene owns its set.** Each `Phase` shows its models in `enter` and hides them in `exit`. Events are triggered by flags or thresholds, never by a narrow time window, because a slow computer can step over one.

**The lens is a pass.** `LensPass` adds contact shadows and depth of field; bloom and `FilmPass` follow. Reflections are photographed from the real surroundings.

**The API is optional at run time.** The frontend asks `/api/catalog` first and falls back to the exported `public/data/catalog.json`, so it can also be hosted as static files.

## Common changes

| To | Do |
| --- | --- |
| Add a planet, star or galaxy | Add an entry to `backend/catalog/*.yaml`, run `make data` |
| Add a kind of object | Add a shader, a recipe in `render/bodies/materials.ts`, and the kind in `models.py` and `catalog.ts` |
| Add a mission chapter | Write a `Phase` in `mission/phases/` and add it to `go` in `Mission.ts` |
| Tune performance | `render/quality.ts` |
| Make a world landable | Give it a `ground` block in the catalogue |
| Add a wormhole | Add a pair to `wormholes.yaml`; each names its `exit` and what it `faces` |
| Rebuild a 3D model | `tools/assets/models.mjs` |
| Change the look | `render/effects/FilmPass.ts` |

## Rebuilding source data

`pipeline/export.py --stars hygdata_v41.csv` rebuilds the star file from the HYG catalogue. `pipeline/textures.py` rebuilds planet maps from the sources in CREDITS.md.
