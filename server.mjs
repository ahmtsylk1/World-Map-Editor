// Worldmap Editor Yerel Sunucu — http://127.0.0.1:5200
// Statik dosyalar + sıkıştırılmış ikili (.wmap) kayıt/yükleme + özel .glb modelleri + oyun dışa aktarımı
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname);
const PUB = path.join(ROOT, 'public');
const SAVES = path.join(ROOT, 'saves');
const MODELS = path.join(ROOT, 'assets', 'models');
const PORT = Number(process.env.PORT) || 5200;

fs.mkdirSync(SAVES, { recursive: true });
fs.mkdirSync(MODELS, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
};

const safeSlug = (s) => String(s || 'harita')
  .toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9_-]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 60) || 'harita';

const safeModelName = (s) => {
  const base = path.basename(String(s || 'model.glb')).replace(/[^a-zA-Z0-9._-]+/g, '_');
  return /\.(glb|gltf)$/i.test(base) ? base : `${base}.glb`;
};

const sendJson = (res, code, data) => {
  res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(data));
};

const readBody = (req, limit = 80 * 1024 * 1024) => new Promise((resolve, reject) => {
  const chunks = [];
  let total = 0;
  req.on('data', (c) => {
    total += c.length;
    if (total > limit) {
      reject(new Error('Dosya boyutu limiti aşıldı'));
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

const unpackWmap = (buf) => {
  if (buf.length < 12) throw new Error('Geçersiz WMAP dosyası');
  const magic = buf.subarray(0, 4).toString('ascii');
  if (magic !== 'WMAP') throw new Error('WMAP başlığı bulunamadı');
  const version = buf.readUInt32LE(4);
  const metaLen = buf.readUInt32LE(8);
  const metaStart = 12;
  const metaEnd = metaStart + metaLen;
  if (metaEnd > buf.length) throw new Error('Bozuk WMAP meta verisi');
  const meta = JSON.parse(buf.subarray(metaStart, metaEnd).toString('utf8'));
  const N = meta.n || 1537;
  const SIZE = meta.size || 1536;
  const MAP_RES = meta.mapRes || 512;
  let off = metaEnd;
  const slice = (bytes) => {
    if (off + bytes > buf.length) throw new Error('WMAP veri bölümü eksik');
    const s = buf.subarray(off, off + bytes);
    off += bytes;
    return s;
  };
  return {
    version,
    meta,
    heights: slice(N * N * 4),
    surfA: slice(SIZE * SIZE * 4),
    surfB: slice(SIZE * SIZE * 4),
    biomeA: slice(MAP_RES * MAP_RES * 4),
    biomeB: slice(MAP_RES * MAP_RES * 4),
    regionMap: slice(MAP_RES * MAP_RES),
  };
};

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const p = u.pathname;

    // --- Kayıt listesi ---
    if (p === '/api/saves' && req.method === 'GET') {
      const files = fs.readdirSync(SAVES)
        .filter((f) => f.endsWith('.wmap'))
        .map((f) => {
          const st = fs.statSync(path.join(SAVES, f));
          return { name: f.slice(0, -5), size: st.size, mtime: st.mtime.toISOString() };
        })
        .sort((a, b) => b.mtime.localeCompare(a.mtime));
      return sendJson(res, 200, { ok: true, saves: files });
    }

    // --- İkili .wmap kaydet (gzip'li atomik yazım, ham veya gzip'li gövdeyi kabul eder) ---
    if (p === '/api/save' && req.method === 'POST') {
      const name = safeSlug(u.searchParams.get('name'));
      const incoming = await readBody(req, 80 * 1024 * 1024);
      const isGzip = incoming.length >= 2 && incoming[0] === 0x1f && incoming[1] === 0x8b;
      const raw = isGzip ? zlib.gunzipSync(incoming) : incoming;
      if (raw.length < 16 || raw.subarray(0, 4).toString('ascii') !== 'WMAP') {
        return sendJson(res, 400, { ok: false, error: 'Geçersiz WMAP paketi' });
      }
      const gz = isGzip ? incoming : zlib.gzipSync(raw, { level: 3 });
      const target = path.join(SAVES, `${name}.wmap`);
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, gz);
      fs.renameSync(tmp, target);
      return sendJson(res, 200, { ok: true, name, rawBytes: raw.length, savedBytes: gz.length });
    }

    // --- İkili .wmap yükle ---
    if (p === '/api/load' && req.method === 'GET') {
      const name = safeSlug(u.searchParams.get('name'));
      const target = path.join(SAVES, `${name}.wmap`);
      if (!fs.existsSync(target)) return sendJson(res, 404, { ok: false, error: 'Kayıt bulunamadı' });
      const gz = fs.readFileSync(target);
      const raw = zlib.gunzipSync(gz);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return res.end(raw);
    }

    // --- Kayıt sil ---
    if (p === '/api/save' && req.method === 'DELETE') {
      const name = safeSlug(u.searchParams.get('name'));
      const target = path.join(SAVES, `${name}.wmap`);
      if (fs.existsSync(target)) fs.unlinkSync(target);
      return sendJson(res, 200, { ok: true, name });
    }

    // --- Oyun için ham dışa aktarım ---
    if (p === '/api/export' && req.method === 'POST') {
      const name = safeSlug(u.searchParams.get('name'));
      const incoming = await readBody(req, 80 * 1024 * 1024);
      const isGzip = incoming.length >= 2 && incoming[0] === 0x1f && incoming[1] === 0x8b;
      const raw = isGzip ? zlib.gunzipSync(incoming) : incoming;
      const unpacked = unpackWmap(raw);
      const outDir = path.join(SAVES, `export-${name}`);
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(unpacked.meta, null, 2));
      fs.writeFileSync(path.join(outDir, 'heights.bin'), unpacked.heights);
      fs.writeFileSync(path.join(outDir, 'surfA.bin'), unpacked.surfA);
      fs.writeFileSync(path.join(outDir, 'surfB.bin'), unpacked.surfB);
      fs.writeFileSync(path.join(outDir, 'biomeA.bin'), unpacked.biomeA);
      fs.writeFileSync(path.join(outDir, 'biomeB.bin'), unpacked.biomeB);
      fs.writeFileSync(path.join(outDir, 'region.bin'), unpacked.regionMap);

      // 16-bit LE heightmap.raw ([-20, 360] m normalize)
      const meta = unpacked.meta;
      const N = meta.n || 1537;
      const SIZE = meta.size || 1536;
      const MAP_RES = meta.mapRes || 512;
      const waterY = typeof meta.waterY === 'number' ? meta.waterY : 10.0;
      const hBuf = unpacked.heights;
      const hFloats = new Float32Array(hBuf.buffer.slice(hBuf.byteOffset, hBuf.byteOffset + hBuf.byteLength));
      const minH = -20, maxH = 360, invH = 1 / (maxH - minH);
      const raw16 = Buffer.allocUnsafe(N * N * 2);
      for (let i = 0; i < N * N; i++) {
        const t = Math.max(0, Math.min(1, (hFloats[i] - minH) * invH));
        raw16.writeUInt16LE(Math.round(t * 65535), i * 2);
      }
      fs.writeFileSync(path.join(outDir, 'heightmap16.raw'), raw16);

      // walkable.bin (MAP_RES x MAP_RES uint8, 38° maks eğim)
      const minCos = Math.cos((38 * Math.PI) / 180);
      const walk = Buffer.alloc(MAP_RES * MAP_RES);
      const sampleH = (wx, wz) => {
        const fx = Math.max(0, Math.min(SIZE - 0.001, wx + SIZE / 2));
        const fz = Math.max(0, Math.min(SIZE - 0.001, wz + SIZE / 2));
        const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i;
        return (hFloats[k] * (1 - u) + hFloats[k + 1] * u) * (1 - v) + (hFloats[k + N] * (1 - u) + hFloats[k + N + 1] * u) * v;
      };
      for (let mz = 0; mz < MAP_RES; mz++) {
        const z = ((mz + 0.5) / MAP_RES) * SIZE - SIZE / 2;
        for (let mx = 0; mx < MAP_RES; mx++) {
          const x = ((mx + 0.5) / MAP_RES) * SIZE - SIZE / 2;
          const h = sampleH(x, z);
          if (h < waterY + 0.25) continue;
          const nx = (sampleH(x - 2, z) - sampleH(x + 2, z)) / 4;
          const nz = (sampleH(x, z - 2) - sampleH(x, z + 2)) / 4;
          if (1 / Math.hypot(nx, 1, nz) >= minCos) walk[mz * MAP_RES + mx] = 1;
        }
      }
      fs.writeFileSync(path.join(outDir, 'walkable.bin'), walk);

      fs.writeFileSync(path.join(outDir, 'regions.json'), JSON.stringify(meta.regions || [], null, 2));
      fs.writeFileSync(path.join(outDir, 'objects.json'), JSON.stringify(meta.objects || [], null, 2));
      fs.writeFileSync(path.join(outDir, 'splines.json'), JSON.stringify(meta.splines || [], null, 2));
      fs.writeFileSync(path.join(outDir, 'pois.json'), JSON.stringify(meta.pois || [], null, 2));
      fs.writeFileSync(path.join(outDir, 'cities.json'), JSON.stringify(meta.cities || [], null, 2));

      const readme = [
        `Worldmap Editor — Oyun Dışa Aktarım Paketi (${name})`,
        `===================================================`,
        `Dünya Boyutu     : ${SIZE} x ${SIZE} m (X/Z aralığı: -${SIZE / 2} .. +${SIZE / 2})`,
        `Heightmap Grid   : ${N} x ${N} (1 m/hücre)`,
        `Biyom/Bölge/Walk : ${MAP_RES} x ${MAP_RES}`,
        `Su Seviyesi      : ${waterY} m`,
        `WMAP Sürümü      : ${unpacked.version}`,
        ``,
        `Dosyalar:`,
        `- heights.bin     : Float32 LE (${N}x${N}) ham yükseklik (metre)`,
        `- heightmap16.raw : UInt16 LE (${N}x${N}) normalize yükseklik [-20 m .. +360 m]`,
        `- walkable.bin    : UInt8 (${MAP_RES}x${MAP_RES}) 1=yürünebilir (<=38° ve su üstü), 0=engel`,
        `- surfA.bin       : RGBA8 (${SIZE}x${SIZE}) R=yol, G=buğday, B=sebze, A=orman altı`,
        `- surfB.bin       : RGBA8 (${SIZE}x${SIZE}) R=boş, G=kaldırım, B=çakıl, A=tarla açısı`,
        `- biomeA.bin      : RGBA8 (${MAP_RES}x${MAP_RES}) R=çöl, G=kar, B=volkanik, A=bataklık`,
        `- biomeB.bin      : RGBA8 (${MAP_RES}x${MAP_RES}) R=mesa, G=sakura, B=kayalık, A=lav`,
        `- region.bin      : UInt8 (${MAP_RES}x${MAP_RES}) bölge id (0=yok)`,
        `- regions.json    : Bölge tanımları (seviye, pvp, iklim, notlar)`,
        `- objects.json    : Yerleştirilmiş objeler ve dönüş/ölçek bilgileri`,
        `- splines.json    : Yol/nehir/sur eğri kontrol noktaları`,
        `- pois.json       : RPG POI, waypoint, spawn ve boss alanları`,
        `- cities.json     : Prosedürel ve Watabou'dan içe aktarılan 3B şehir düzenleri`,
        `- meta.json       : Tüm dünya meta verileri ve ağaç listesi`,
        ``,
        `Motor İçe Aktarım İpuçları:`,
        `- Unity  : Terrain -> Import Raw -> heightmap16.raw (16-bit Windows, ${N}x${N}, Size ${SIZE}x380x${SIZE}, Offset Y=-20)`,
        `- Godot  : Terrain3D / HeightMapShape3D -> heights.bin veya heightmap16.raw (range -20..360)`,
        `- Unreal : Landscape -> Import heightmap16.raw (Size ~${N}x${N}, Z scale = 380 / 512 ≈ 0.742)`,
      ].join('\n');
      fs.writeFileSync(path.join(outDir, 'README_EXPORT.txt'), readme);

      // Hazır Oyun Motoru Loader Şablonları (Three.js, Godot 4, Unity)
      const loadersDir = path.join(outDir, 'loaders');
      fs.mkdirSync(loadersDir, { recursive: true });
      fs.writeFileSync(path.join(loadersDir, 'threejs_loader.js'), `// Three.js Worldmap Loader (${name})
import * as THREE from 'three';
export async function loadWorldmap(baseUrl, scene) {
  const meta = await (await fetch(baseUrl + '/meta.json')).json();
  const hBuf = await (await fetch(baseUrl + '/heights.bin')).arrayBuffer();
  const heights = new Float32Array(hBuf);
  const N = meta.n || 1537, SIZE = meta.size || 1536, step = 4;
  const g = new THREE.PlaneGeometry(SIZE, SIZE, (N - 1) / step, (N - 1) / step);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const gx = Math.min(N - 1, Math.round(pos.getX(i) + SIZE / 2));
    const gz = Math.min(N - 1, Math.round(pos.getZ(i) + SIZE / 2));
    pos.setY(i, heights[gz * N + gx]);
  }
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#6b9444', roughness: 0.92 }));
  scene.add(mesh);
  return { meta, heights, mesh };
}
`);
      fs.writeFileSync(path.join(loadersDir, 'GodotWorldLoader.gd'), `# Godot 4.x HeightMapShape3D Loader (${name})
extends Node3D
@export var export_dir: String = "res://worldmap"

func load_heightmap() -> Dictionary:
\tvar meta: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(export_dir + "/meta.json"))
\tvar bytes := FileAccess.get_file_as_bytes(export_dir + "/heights.bin")
\tvar heights := bytes.to_float32_array()
\treturn { "meta": meta, "heights": heights }
`);
      fs.writeFileSync(path.join(loadersDir, 'UnityWorldLoader.cs'), `// Unity Terrain Loader (${name})
using System.IO;
using UnityEngine;

public class UnityWorldLoader : MonoBehaviour {
    public string exportFolder = "Assets/Worldmap";
    public void ApplyToTerrain(Terrain terrain) {
        string rawPath = Path.Combine(exportFolder, "heightmap16.raw");
        byte[] bytes = File.ReadAllBytes(rawPath);
        int res = terrain.terrainData.heightmapResolution;
        float[,] heights = new float[res, res];
        for (int z = 0; z < res; z++) {
            for (int x = 0; x < res; x++) {
                int idx = (z * res + x) * 2;
                if (idx + 1 < bytes.Length)
                    heights[z, x] = (bytes[idx] | (bytes[idx + 1] << 8)) / 65535f;
            }
        }
        terrain.terrainData.SetHeights(0, 0, heights);
    }
}
`);

      return sendJson(res, 200, { ok: true, dir: outDir, name });
    }

    // --- Çoklu-Karo Büyük Dünya API'si ---
    if (p === '/api/worlds' && req.method === 'GET') {
      const worlds = fs.readdirSync(SAVES)
        .filter((f) => f.startsWith('world-') && fs.statSync(path.join(SAVES, f)).isDirectory())
        .map((d) => {
          const gp = path.join(SAVES, d, 'grid.json');
          if (!fs.existsSync(gp)) return null;
          return JSON.parse(fs.readFileSync(gp, 'utf8'));
        })
        .filter(Boolean);
      return sendJson(res, 200, { ok: true, worlds });
    }

    if (p === '/api/world/init' && req.method === 'POST') {
      const name = safeSlug(u.searchParams.get('name') || 'buyuk-dunya');
      const cols = Math.max(1, Math.min(4, parseInt(u.searchParams.get('cols') || '2', 10) || 2));
      const rows = Math.max(1, Math.min(4, parseInt(u.searchParams.get('rows') || '2', 10) || 2));
      const seed = parseInt(u.searchParams.get('seed') || '1071', 10) || 1071;
      const wDir = path.join(SAVES, `world-${name}`);
      fs.mkdirSync(wDir, { recursive: true });
      const gridPath = path.join(wDir, 'grid.json');
      const grid = { name, cols, rows, seed, tiles: [] };
      fs.writeFileSync(gridPath, JSON.stringify(grid, null, 2));
      return sendJson(res, 200, { ok: true, grid });
    }

    if (p === '/api/world/tile' && req.method === 'POST') {
      const name = safeSlug(u.searchParams.get('name') || 'buyuk-dunya');
      const tx = parseInt(u.searchParams.get('tx') || '0', 10) || 0;
      const tz = parseInt(u.searchParams.get('tz') || '0', 10) || 0;
      const wDir = path.join(SAVES, `world-${name}`);
      fs.mkdirSync(wDir, { recursive: true });
      const incoming = await readBody(req, 80 * 1024 * 1024);
      const isGzip = incoming.length >= 2 && incoming[0] === 0x1f && incoming[1] === 0x8b;
      const raw = isGzip ? zlib.gunzipSync(incoming) : incoming;
      if (raw.length < 16 || raw.subarray(0, 4).toString('ascii') !== 'WMAP') {
        return sendJson(res, 400, { ok: false, error: 'Geçersiz WMAP karo paketi' });
      }
      const gz = isGzip ? incoming : zlib.gzipSync(raw, { level: 3 });
      const target = path.join(wDir, `tile_${tx}_${tz}.wmap`);
      fs.writeFileSync(`${target}.tmp`, gz);
      fs.renameSync(`${target}.tmp`, target);

      const gridPath = path.join(wDir, 'grid.json');
      let grid = fs.existsSync(gridPath)
        ? JSON.parse(fs.readFileSync(gridPath, 'utf8'))
        : { name, cols: 2, rows: 2, seed: 1071, tiles: [] };
      const key = `${tx}_${tz}`;
      if (!grid.tiles.includes(key)) grid.tiles.push(key);
      fs.writeFileSync(gridPath, JSON.stringify(grid, null, 2));
      return sendJson(res, 200, { ok: true, name, tx, tz, tiles: grid.tiles });
    }

    if (p === '/api/world/tile' && req.method === 'GET') {
      const name = safeSlug(u.searchParams.get('name') || 'buyuk-dunya');
      const tx = parseInt(u.searchParams.get('tx') || '0', 10) || 0;
      const tz = parseInt(u.searchParams.get('tz') || '0', 10) || 0;
      const fp = path.join(SAVES, `world-${name}`, `tile_${tx}_${tz}.wmap`);
      if (!fs.existsSync(fp)) return sendJson(res, 404, { ok: false, missing: true });
      const raw = zlib.gunzipSync(fs.readFileSync(fp));
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return res.end(raw);
    }

    // --- Özel .glb model listesi ---
    if (p === '/api/models' && req.method === 'GET') {
      const files = fs.readdirSync(MODELS)
        .filter((f) => /\.(glb|gltf)$/i.test(f))
        .map((f) => {
          const st = fs.statSync(path.join(MODELS, f));
          return { file: f, label: f.replace(/\.(glb|gltf)$/i, ''), size: st.size, url: `/models/${encodeURIComponent(f)}` };
        })
        .sort((a, b) => a.file.localeCompare(b.file));
      return sendJson(res, 200, { ok: true, models: files });
    }

    // --- Özel .glb yükle ---
    if (p === '/api/models' && req.method === 'POST') {
      const filename = safeModelName(u.searchParams.get('name'));
      const raw = await readBody(req, 50 * 1024 * 1024);
      const target = path.join(MODELS, filename);
      fs.writeFileSync(target, raw);
      return sendJson(res, 200, { ok: true, file: filename, size: raw.length, url: `/models/${encodeURIComponent(filename)}` });
    }

    // --- Özel model statik sunumu ---
    if (p.startsWith('/models/') && req.method === 'GET') {
      const rel = safeModelName(decodeURIComponent(p.slice('/models/'.length)));
      const fp = path.join(MODELS, rel);
      if (!fs.existsSync(fp)) return sendJson(res, 404, { ok: false, error: 'Model yok' });
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(fp).pipe(res);
    }

    // --- Statik dosyalar (public/) ---
    let filePath = null;
    if (p === '/' || p === '/index.html') filePath = path.join(PUB, 'index.html');
    else if (p === '/styles.css') filePath = path.join(PUB, 'styles.css');
    else if (p === '/app.bundle.js') filePath = path.join(PUB, 'app.bundle.js');
    else {
      const clean = path.normalize(decodeURIComponent(p)).replace(/^(\.\.(\/|\\|$))+/, '');
      const candidate = path.join(PUB, clean);
      if (candidate.startsWith(PUB) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        filePath = candidate;
      }
    }

    if (filePath && fs.existsSync(filePath)) {
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(filePath).pipe(res);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bulunamadı');
  } catch (e) {
    console.error('[server]', e);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: e.message });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Worldmap Editor hazır: http://127.0.0.1:${PORT}`);
  console.log(`Kayıt klasörü: ${SAVES}`);
  console.log(`Özel modeller: ${MODELS}`);
});
