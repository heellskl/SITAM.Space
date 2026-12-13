// Usage: node scripts/build-campus-map.cjs path/to/campus-data.js public/campus/sdu-map.json
// Builds public/campus/sdu-map.json for SITAM SPACE: blocks F, G, I of the SDU main building, from SDU Map's campus-data.js
// (by Adilet Batyrbayev, used with permission). Rotated 90° so the spine runs left→right; routing data dropped.
const fs = require('fs'); const vm = require('vm');
const [src, out] = process.argv.slice(2);
const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(src, 'utf8'), ctx);
const C = ctx.window.SDU_CAMPUS;
const KEEP = new Set(['F', 'G', 'I']);
const W = C.width, M = 18;
const rot = (x, y) => [+(y).toFixed(1), +(W - x).toFixed(1)];            // (x,y) → (y, W−x)
const parse = (d) => d.split('M').filter(Boolean).map((s) => {
  const closed = /Z\s*$/.test(s);
  const pts = s.replace(/Z/g, ' ').trim().split(/\s+/).map((p) => p.split(',').map(Number));
  return { pts, closed };
});
const emit = (subs) => subs.map((s) => 'M' + s.pts.map(([x, y]) => rot(x, y).join(',')).join(' ') + (s.closed ? 'Z' : '')).join('');
const res = { source: 'SDU Map by Adilet Batyrbayev (campus-data.js, DWG pipeline)', unit: C.unit, floorNames: C.floorNames, floors: {}, blocks: [] };
for (const f of Object.keys(C.floors)) {
  const F = C.floors[f];
  const keepPois = C.pois.filter((p) => p.floor === +f && KEEP.has(p.block));
  if (!keepPois.length) continue;
  const roomById = Object.fromEntries(F.rooms.map((r) => [r.poi, r.d]));
  // window (original coords) = all kept rooms + pins, with a margin
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of keepPois) { grow(p.x, p.y); const d = roomById[p.id]; if (d) parse(d).forEach((s) => s.pts.forEach(([x, y]) => grow(x, y))); }
  x0 -= M; y0 -= M; x1 += M; y1 += M;
  const inWin = (s) => s.pts.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  const clip = (d) => emit(parse(d || '').filter(inWin));
  const rooms = [];
  const pois = [];
  for (const p of keepPois) {
    const [x, y] = rot(p.x, p.y);
    const aliases = [...new Set(((p.sub || '') + ' ' + (p.num || '') + ' ' + (p.name || '')).match(/\b[FGI]\d{2,3}(?:[\/-]\d)?\b/gi) || [])].map((a) => a.toUpperCase().replace('-', '/'));
    pois.push({ id: p.id, n: p.name, num: p.num, a: aliases, t: p.type, b: p.block, x, y, area: p.area ?? 0 });
    if (roomById[p.id]) rooms.push({ id: p.id, d: emit(parse(roomById[p.id])) });
  }
  // rotated window: X = y, Y = W − x
  res.floors[f] = {
    box: [+y0.toFixed(1), +(W - x1).toFixed(1), +(y1 - y0).toFixed(1), +(x1 - x0).toFixed(1)],
    floor: clip(F.floor), walls: clip(F.walls), stairs: clip(F.stairs),
    corridors: (F.corridors || []).map((d) => clip(d)).filter(Boolean), rooms, pois,
  };
}
for (const b of C.blocks) if (KEEP.has(b.id) || b.id === 'H') { const [x, y] = rot(b.x, b.y); res.blocks.push({ id: b.id, x, y, dim: !KEEP.has(b.id) }); }
fs.writeFileSync(out, JSON.stringify(res));
const kb = (fs.statSync(out).size / 1024).toFixed(0);
console.log('written', out, kb + ' KB', Object.entries(res.floors).map(([f, F]) => `${f}: ${F.pois.length} pois, ${F.rooms.length} rooms`).join(' | '));
