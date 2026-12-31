# World Map Editor (Adem Engine)

A browser-based 3D open-world terrain & RPG map editor powered by **Three.js**, **EZ-Tree**, and custom GLSL shaders — featuring real-time sculpting, hydraulic/thermal erosion, 10 paintable biomes, sloped flowing rivers, A\* procedural roads & bridges, multi-tile big worlds, first-person walk testing, Web Audio ambience, and multi-engine export (`.glb`, `.obj`, 16-bit RAW, `.wmap`, Unity / Godot / Three.js loaders, and 2048px fantasy parchment maps).

Default UI language is **English** with live instant switching to **Turkish** (`EN / TR`).

![World Map Editor — First-Person Walk Test Mode](docs/screenshots/04-walk-mode.png)

---

## Screenshots

| Studio UI & Terrain Sculpting | Dynamic Atmosphere & Sunset |
| :---: | :---: |
| ![Studio UI & Terrain Sculpting](docs/screenshots/01-studio-sculpt.png) | ![Dynamic Atmosphere & Sunset](docs/screenshots/02-sunset-atmosphere.png) |
| *Single-row studio header, vertical tool rail, 10 sculpt brushes, erosion & stamps* | *Dynamic day/night cycle, volumetric-style clouds, fog & quality presets* |

| Smart Continent, Regions & A* Roads | First-Person Walk Test Mode |
| :---: | :---: |
| ![Smart Continent & Regions](docs/screenshots/03-continent-regions.png) | ![First-Person Walk Test Mode](docs/screenshots/04-walk-mode.png) |
| *Temperature × Moisture biomes, rivers, auto-villages, A\* roads & glowing region borders* | *1.8m eye height, swaying grass, trees, slope physics & procedural Web Audio* |

| Procedural 3D City Generator (Watabou-Style + JSON Import) |
| :---: |
| ![Procedural 3D Walled City](docs/screenshots/05-procedural-city.png) |
| *130 merged buildings, closed curtain walls, towers, gatehouses, citadel keep, cobble plaza & outer farms at 60 FPS* |

---

## Features

- **Real-Time LOD Terrain (1536×1536 m):** Chunked geometry with partial GPU `texSubImage2D` updates, in-place vertex sculpting, dynamic ambient occlusion blur, and shader-projected brush ring.
- **10 Sculpt Brushes + Erosion + Stamps:** Raise, Lower, Flatten (with height lock), Smooth, Mountain (ridged noise), River/Water, Terrace, Noise (fBM), **Hydraulic Erosion brush**, and **6 Stamp shapes** (Volcano, Mesa, Crater, Ridge, Island, Canyon) plus global hydraulic & thermal erosion filters.
- **10 Paintable Biomes & 6 Surfaces:** Meadow, Forest Floor, Desert/Sand, Snow/Glacier, Volcanic Ash, Swamp, Red Canyon, Sakura Grove, Rocky Cliff, and animated glowing Flowing Lava — plus Dirt Road, Cobblestone, Wheat, Crop, and River Pebble surfaces.
- **Splines (Roads / Rivers / Walls):** Editable 3D control points (drag to move, insert midpoint, delete point) for curved dirt/stone roads, **sloped flowing river shader ribbons**, and arrayed wall/prop chains.
- **Smart Procedural World Generator v2:** Temperature × Moisture biome matrix, mountain scale sliders, steepest-descent rivers, auto-placed villages, **A\* road pathfinding**, and automatic wooden/stone bridges at river crossings.
- **Regions & RPG POIs:** Paintable region overlay with border glow, level ranges, PvP flag, per-region climate preview, and notes. Place City, Dungeon, Waypoint, Mob Spawn, Boss, and Resource Node markers.
- **Procedural 3D City Generator & Watabou JSON Importer (`K`):** MIT-licensed built-in Watabou-style generator (Village / Town / Capital, Medieval / Asian, walls, towers, gatehouses, inner citadel keep, central cobble plaza, radial/ring streets, outer farm fields) rendered as merged 5-draw-call meshes — **plus** direct import of **Watabou Medieval Fantasy City Generator** `.json` exports into 3D.
- **Trees & Props:** EZ-Tree + 8-directional impostors, live plant/erase brush, auto-forest by biome, 26 procedural props with normal maps & atmospheric shader patching, custom `.glb`/`.gltf` upload, 4 prefabs, scatter brush (single-stroke undo), `InstancedMesh` rock batching, fixed 6-light `LightPool`, multi-select group move, grid/angle snap, and searchable Outliner.
- **Atmosphere & Audio:** Dynamic day/night cycle, 4 seasons, rain/snow weather, 5 water styles, underwater post-process filter, ambient particles (campfire sparks, lava embers, sakura petals, river spray), graphics quality presets (`Low / Med / High / Ultra`), and procedural **Web Audio** wind/rain/waves/fire + surface-aware footsteps.
- **First-Person Walk Mode (`F`):** 1.8m eye height, sprint, jump, swim, slope collision, live HUD, and audio footsteps.
- **Big World Multi-Tile Streaming:** Manage `2×2` (3×3 km) or `3×3` (4.5×4.5 km) seamless tiled worlds with global noise continuity and 24m smoothstep edge seam stitching.
- **Save & Multi-Engine Export:** Gzip-compressed `.wmap` v2 (backwards compatible with v1), 3-min autosave, Heightmap `.png/.jpg/.raw/.r16` import, **single-file `.glb` scene export**, `.obj` terrain export, **2048px RPG Parchment Map PNG** with compass rose, and `/api/export` game bundle with ready-to-use `threejs_loader.js`, `GodotWorldLoader.gd`, and `UnityWorldLoader.cs`.
- **Studio UI & i18n:** Single-row obsidian glass topbar, left vertical tool rail, collapsible minimap, unified `Ctrl+Z / Ctrl+Y` history across all systems, shortcuts modal (`?`), and live **EN / TR** switching (464 keys).

---

## Quick Start

**Requirements:** Node.js 18+

```bash
git clone https://github.com/ahmtsylk1/World-Map-Editor.git
cd World-Map-Editor
npm install
npm run dev
```

Then open **http://127.0.0.1:5200** in your browser.

On Windows, you can also double-click `baslat.bat` (builds automatically on first run and opens the browser).

### Scripts

| Command | Description |
|---|---|
| `npm run build` | Bundles `src/main.js` into `public/app.bundle.js` via esbuild |
| `npm start` | Starts the local Node server on `http://127.0.0.1:5200` |
| `npm run dev` | Builds and starts the server |

---

## License & Attribution (Required for Credit-Based Use)

This project uses dual licensing to stay open source while ensuring proper credit:

1. **Source Code:** [MIT License](./LICENSE) — free to use, modify, distribute, and monetize with copyright notice preserved.
2. **Bundled Assets (`assets/`) & Created Works:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — you are permitted to use, distribute, and monetize (commercially or non-commercially) maps, games, exports, and visuals created with this editor **provided you credit the author**:

```text
Created with World Map Editor (Adem Engine) by ahmtsylk1
https://github.com/ahmtsylk1/World-Map-Editor
```

See [LICENSE](./LICENSE) and [NOTICE](./NOTICE) for full details and third-party notices.

---

## Türkçe Özet

**World Map Editor (Adem Engine)**; Three.js, EZ-Tree ve özel GLSL shader'ları ile geliştirilmiş, tarayıcı tabanlı 3B açık dünya ve RPG harita editörüdür. Varsayılan arayüz dili **İngilizce** olup üst çubuktaki **`EN / TR`** düğmesiyle anında Türkçe'ye geçilebilir.

### Kurulum
```bash
git clone https://github.com/ahmtsylk1/World-Map-Editor.git
cd World-Map-Editor
npm install
npm run dev
```
Windows'ta doğrudan `baslat.bat` çalıştırılabilir.

### Lisans ve Atıf (İsim Belirtme) Şartı
Kaynak kodlar **MIT**, dahili dokular/varlıklar (`assets/`) ise **CC BY 4.0** lisanslıdır. Bu editörle oluşturduğunuz harita, oyun, dışa aktarım veya görselleri (ticari dahil) paylaşırken aşağıdaki atfı görünür biçimde eklediğiniz sürece kullanım iznine sahipsiniz:

```text
World Map Editor (Adem Engine) ile oluşturuldu — ahmtsylk1
https://github.com/ahmtsylk1/World-Map-Editor
```
