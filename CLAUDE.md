# Worldmap Editor (Adem Motoru)

Bu klasör, **Tapınağın Yetimi / Orphan of Ashes** dünyasından tamamen **bağımsız**, **köprüsüz** ve her katmanı **fırçalanabilir (brushable)** 3B harita tasarım editörüdür.

## Başlatma ve Derleme
- Çift tıkla: `baslat.bat` (`public/app.bundle.js` yoksa derler, `http://127.0.0.1:5200` adresini açar ve `server.mjs` başlatır).
- Manuel derleme: `node build.mjs` (çıktı: `public/app.bundle.js`, ~2.86 MB IIFE).
- Manuel sunucu: `node server.mjs` (port `5200`, `127.0.0.1`).
- Bağımlılıklar: `three` (`0.186.1`), `esbuild` (`0.28.2`), `@dgreenheck/ez-tree` (`1.1.0`). PowerShell'de `npm.ps1` kısıtlıysa `npm.cmd` kullan.

## Tasarım Kuralları
- **Köprü yok:** Obje kataloğunda ve editör araçlarında köprü bulunmaz.
- **Bağımsızdır:** Çalışırken `Claude/world` klasörüne veya `kit.bin` dosyasına bağlı değildir; 24 Adem `.webp` dokusu `assets/tex/` içine kopyalanmıştır.

## Klasör Yapısı
- `server.mjs` — Sıfır dış bağımlılıklı yerel HTTP sunucusu (statik dosyalar + ikili `.wmap` API + özel `.glb` API + dışa aktarım).
- `build.mjs` — `esbuild` derleyicisi (`ez-tree` içindeki `./textures` modülünü stub'lar).
- `public/index.html`, `public/styles.css` — Koyu cam/altın temalı Türkçe arayüz, sağ araç çekmecesi, canlı 2B minimap ve 3B bölge etiketleri.
- `assets/tex/` — 24 Adem `.webp` dokusu.
- `assets/models/` — Kullanıcının yüklediği/bıraktığı özel `.glb/.gltf` modelleri.
- `saves/` — Kaydedilen gzip'li `.wmap` projeleri ve `export-<ad>/` ham çıktıları.
- `src/main.js` — Three.js sahne kurulumu, kamera, raycast, evrensel fırça halkası, UI bağlama ve ana döngü.
- `src/engine/`
  - `shared.js` — Ortak uniform'lar (`uWaterY`, `uWaterShal/Mid/Deep`, `tBiomeA/B`, `tRegion`, `tRegionPal`, `uRegionOverlay`) ve shader `patch`/`shaderMat`.
  - `worldData.js` — `SIZE=1536`, `HALF=768`, `N=1537`, `MAP_RES=512`; 10 biyom, 6 yüzey fırçası, 5 su stili, 5 hazır harita şablonu (`ada`, `kita`, `takimada`, `vadi`, `duz`) ve ikili `packBinary()`/`unpackBinary()`.
  - `terrain.js` — Adem LOD arazi (`CH=96`, `NC=16`), 10 boyanabilir biyom shader'ı, animasyonlu parlayan lav (`gEm_`) ve 1-texel sınır çizgili canlı bölge kaplaması.
  - `water.js` — `uWaterY` ve su renk uniform'larıyla canlı güncellenen birleşik okyanus/göl/nehir shader'ı.
  - `trees.js` — EZ-Tree + 8 yönlü impostor; tür başına `MAX_PER_KIND=4096` ön bellek, canlı `addTree`/`removeInRadius`/`restoreTrees`/`hideTrees`/`syncHeightsInBox`/`syncWaterLevel`/`rebuildFromWorld`.
  - `grass.js` — Boyanabilir biyomları (çöl/kar/volkan/kaya/lav üzerinde gizleme; kanyon/bataklık/sakura tonlama) ve `uWaterY` seviyesini tanır.
  - `env.js` — `Sky`, `Weather`, `Birds`; manuel sis, rüzgar, bulut, kar, ıslaklık, pozlama override destekli.
  - `props.js` — Köprüsüz prosedürel Adem objeleri + `GLTFLoader` ile özel `.glb/.gltf` desteği.
  - `textures.js`, `images.js`, `post.js`, `clock.js`, `rng.js`, `waves.js` — Adem yardımcı modülleri.
- `src/editor/`
  - `brushes.js` — Birleşik fırça motoru + Undo/Redo (`MAX_UNDO=30`): Arazi (`[B]`, `1–8`), Biyom (`[G]`), Yüzey (`[Y]`), Bölge (`[R]`, opsiyonel bölge iklimini birlikte boyama), Ağaç (`[T]`, `autoForest`).
  - `regions.js` — Bölge CRUD, `256×1` palet dokusu, ağırlık merkezli 3B yüzen etiketler ve kamera-bölge iklim önizlemesi.
  - `minimap.js` — `210×210` canlı 2B minimap (`Biyom` / `Bölge` / `Yükseklik`), tıklayarak uçuş ve `1024px PNG` dışa aktarım.

## Shader Katmanları
- `tBiomeA` (`512×512` RGBA): `R=desert`, `G=snow`, `B=volcanic`, `A=swamp`
- `tBiomeB` (`512×512` RGBA): `R=mesa`, `G=sakura`, `B=cliff`, `A=lava`
- `tRegion` (`512×512` RedFormat, Nearest): Bölge ID (`0..255`)
- `tRegionPal` (`256×1` RGBA, Nearest): Bölge renk paleti
- `surfA` (`1536×1536` RGBA): `R=road`, `G=wheat`, `B=crop`, `A=forest litter`
- `surfB` (`1536×1536` RGBA): `G=cobble`, `B=pebble`, `A=field angle`

## İkili `.wmap` Formatı
`[magic "WMAP" (4B)] [version u32 LE] [metaLen u32 LE] [meta JSON UTF-8] [heights Float32 N×N] [surfA Uint8] [surfB Uint8] [biomeA Uint8] [biomeB Uint8] [regionMap Uint8]`
- Sunucuda `gzip` sıkıştırmalı ve atomik (`.tmp` → rename) kaydedilir.

## Sunucu Uçları (`server.mjs`)
- `GET /api/saves` — Kayıtlı `.wmap` listesi
- `POST /api/save?name=<slug>` — İkili `.wmap` kaydet (gzip)
- `GET /api/load?name=<slug>` — İkili `.wmap` yükle (gunzip)
- `DELETE /api/save?name=<slug>` — Kayıt sil
- `POST /api/export?name=<slug>` — `saves/export-<slug>/` içine ham `meta.json`, `heights.bin`, `surfA.bin`, `surfB.bin`, `biomeA.bin`, `biomeB.bin`, `region.bin` çıkar
- `GET /api/models` — `assets/models/` içindeki `.glb/.gltf` listesi
- `POST /api/models?name=<file>` — Yeni `.glb/.gltf` yükle
- `GET /models/<file>` — Özel model statik sunumu
