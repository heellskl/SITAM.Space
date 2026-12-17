// Usage: node scripts/build-campus-map.cjs path/to/campus-data.js public/campus/sdu-map.json
// Builds the SITAM SPACE campus map (v35.2): blocks F, G, I of the SDU main building, from SDU Map's campus-data.js
// (by Adilet Batyrbayev, used with permission). Rotated 90° (spine left→right), simplified outlines
// (no walls, doors, stairs or corridors), entrances kept, routing dropped.
const fs = require('fs'); const vm = require('vm');
const [src, out] = process.argv.slice(2);
const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(src, 'utf8'), ctx);
const C = ctx.window.SDU_CAMPUS;
const KEEP = new Set(['F', 'G', 'I']);
const W = C.width, M = 22;
const rot = ([x, y]) => [y, W - x];
const parse = (d) => (d || '').split('M').filter(Boolean).map((s) => s.replace(/Z/g, ' ').trim().split(/\s+/).map((p) => p.split(',').map(Number)));
// Douglas–Peucker on a closed ring
function dp(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9; let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L; if (d > best) { best = d; bi = i; } }
    if (best > tol) { keep[bi] = 1; st.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function ring(pts, tol) {
  if (pts.length > 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts = pts.slice(0, -1);
  // split the ring at its farthest pair so DP keeps the corners
  let far = 0, fd = -1; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
  const a = dp(pts.slice(0, far + 1), tol), b = dp([...pts.slice(far), pts[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}
const area = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0) / 2);
const path = (rings) => rings.map((r) => 'M' + r.map((p) => rot(p).map((v) => +v.toFixed(1)).join(',')).join(' ') + 'Z').join('');

const res = { source: 'SDU Map by Adilet Batyrbayev (campus-data.js, DWG pipeline)', unit: C.unit, floorNames: C.floorNames, floors: {}, blocks: [] };
for (const f of Object.keys(C.floors)) {
  const F = C.floors[f];
  const keepPois = C.pois.filter((p) => p.floor === +f && KEEP.has(p.block));
  if (!keepPois.length) continue;
  const roomById = Object.fromEntries(F.rooms.map((r) => [r.poi, r.d]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = ([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of keepPois) { grow([p.x, p.y]); parse(roomById[p.id]).forEach((r) => r.forEach(grow)); }
  x0 -= M; y0 -= M; x1 += M; y1 += M;
  const inWin = (r) => r.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  const plate = parse(F.floor).filter(inWin).map((r) => ring(r, 1.1)).filter((r) => r.length >= 3 && area(r) > 4);
  const rooms = [], pois = [];
  for (const p of keepPois) {
    const [x, y] = rot([p.x, p.y]).map((v) => +v.toFixed(1));
    const aliases = [...new Set(((p.sub || '') + ' ' + (p.num || '') + ' ' + (p.name || '')).match(/\b[FGI]\d{2,3}(?:[\/-]\d)?\b/gi) || [])].map((a) => a.toUpperCase().replace('-', '/'));
    const zone = f === '0' && p.block === 'F' && p.type === 'lab' ? 'technopark' : undefined;
    pois.push({ id: p.id, n: p.name, num: p.num, a: aliases, t: p.type, b: p.block, x, y, area: p.area ?? 0, ...(zone ? { z: zone } : {}) });
    const rr = parse(roomById[p.id]).map((r) => ring(r, 1.3)).filter((r) => r.length >= 3);
    if (rr.length) rooms.push({ id: p.id, d: path(rr) });
  }
  // named entrances only (the unnamed ones are inner doors); names in English
  const EN = [[/ВХОД №1/, 'Entrance 1 · stairs'], [/ВХОД №2/, 'Entrance 2 · lift'], [/ВХОД №3/, 'Entrance 3 · basement drive-in'], [/Входной коридор/, 'Entrance corridor']];
  const entrances = C.pois.filter((p) => p.floor === +f && p.type === 'entrance' && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1)
    .map((p) => { const hit = EN.find(([re]) => re.test(p.name)); if (!hit) return null; const [x, y] = rot([p.x, p.y]).map((v) => +v.toFixed(1)); return { id: p.id, n: hit[1], x, y }; })
    .filter(Boolean);
  // per block: bounding box of its rooms (rotated coords), for the block panels
  const bb = {};
  const badgeY = Object.fromEntries(C.blocks.map((b) => [b.id, rot([b.x, b.y])[1]]));
  for (const p of keepPois) {
    const [, py] = rot([p.x, p.y]);
    if (badgeY[p.block] != null && py < badgeY[p.block] - 14) continue;   // spine rooms: not part of the wing panel (our labs there are added by the site)
    const pts = parse(roomById[p.id]).flat(); if (!pts.length) pts.push([p.x, p.y]);
    for (const q of pts) { const [X, Y] = rot(q); const b = (bb[p.block] ||= [Infinity, Infinity, -Infinity, -Infinity]); b[0] = Math.min(b[0], X); b[1] = Math.min(b[1], Y); b[2] = Math.max(b[2], X); b[3] = Math.max(b[3], Y); }
  }
  const blocks = Object.fromEntries(Object.entries(bb).map(([k, [a, b, c, d]]) => [k, [+(a - 4).toFixed(1), +(b - 4).toFixed(1), +(c - a + 8).toFixed(1), +(d - b + 8).toFixed(1)]]));
  res.floors[f] = { blocks, box: [+y0.toFixed(1), +(W - x1).toFixed(1), +(y1 - y0).toFixed(1), +(x1 - x0).toFixed(1)], plate: path(plate), rooms, pois, entrances };
}
for (const b of C.blocks) if (KEEP.has(b.id) || b.id === 'H') { const [x, y] = rot([b.x, b.y]); res.blocks.push({ id: b.id, x: +x.toFixed(1), y: +y.toFixed(1), dim: !KEEP.has(b.id) }); }
// the main entrance (blocks A–C) lies beyond block F, to the right of the map
const main = C.pois.find((p) => p.id === 'ent1' || /Вход\/выход/.test(p.name));
if (main) { const [x, y] = rot([main.x, main.y]); res.mainEntrance = { x: +x.toFixed(1), y: +y.toFixed(1), n: 'Main entrance (blocks A–C)' }; }
fs.writeFileSync(out, JSON.stringify(res));
console.log((fs.statSync(out).size / 1024).toFixed(0) + ' KB', Object.entries(res.floors).map(([f, F]) => `${f}: ${F.rooms.length} rooms, ${F.entrances.length} entrances`).join(' | '), JSON.stringify(res.mainEntrance));
