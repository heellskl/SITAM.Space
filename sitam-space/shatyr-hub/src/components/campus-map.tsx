// Campus map (v35.8, back to one full map as in v35.3): blocks F, G and I of the SDU main building, drawn from
// SDU Map's floor plans (by Adilet Batyrbayev, used with permission; data: public/campus/sdu-map.json, built by
// scripts/build-campus-map.cjs). A clean, slightly tilted (3D) view of the whole floor: only our places are
// coloured and raised — SITAM labs and the Technopark; every other room is a faint outline.
// Pan with drag, zoom with the wheel, pinch or the buttons; floors Ground–4; exits are green EXIT signs.
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { ArrowRight, ArrowUpRight, Box, DoorOpen, Maximize2, Minus, Plus, Square, X } from 'lucide-react';
import type { Lab } from '@/lib/api';

type Poi = { id: string; n: string | null; num: string | null; a: string[]; t: string; b: string; x: number; y: number; area: number; z?: string };
type Floor = {
  box: [number, number, number, number]; blocks: Record<string, [number, number, number, number]>;
  plate: string; rooms: { id: string; d: string }[]; pois: Poi[]; entrances: { id: string; n: string; x: number; y: number }[];
};
export type MapData = { unit: number; floorNames: Record<string, string>; floors: Record<string, Floor>; blocks: { id: string; x: number; y: number; dim: boolean }[]; mainEntrance?: { x: number; y: number; n: string } };

export const PLACE_KINDS = [{ id: 'lab', label: 'Labs' }, { id: 'technopark', label: 'Technopark' }, { id: 'room', label: 'Room' }] as const;
/** Rooms of labs whose page does not give a code the map knows (typos, "SDU Technopark"…). */
const ROOM_HINTS: Record<string, string[]> = {
  'multimedia-3d-lab-1109': ['I109'],
  'data-analytics-lab': ['F05/1'],
};
/** Labs whose room has no number on the plan: the room id on the plan. */
const ROOM_ID_HINTS: Record<string, string[]> = {
  'mcm-lab': ['r0_234_409'],
};
/** English names of the Technopark spaces (the plan names them in Russian). */
const TECHNO_NAMES: [RegExp, string][] = [
  [/Открытая Зона электронщиков/i, 'Open electronics zone'],
  [/Сборочная линия/i, 'PCB assembly line'],
  [/комната покраски/i, 'Painting room'],
  [/Хромокей/i, 'Chroma key studio'],
  [/Мастерская/i, 'Workshop · carpentry & welding'],
  [/ЧПУ/i, 'Large CNC machine · 2000×1000 mm'],
  [/Лаборатория МКМ/i, 'MCM Lab'],
];
const technoName = (p: Poi) => TECHNO_NAMES.find(([re]) => re.test(p.n ?? ''))?.[1] ?? p.n ?? p.num ?? 'Technopark space';
const ENTRANCE_NAME: Record<string, string> = {
  'Entrance 1 · stairs': 'Stairs', 'Entrance 2 · lift': 'Lift', 'Entrance 3 · basement drive-in': 'Drive-in', 'Entrance corridor': 'Corridor',
};
const entranceInfo = (n: string) => ({ name: ENTRANCE_NAME[n] ?? n });
const FLOOR_LABEL: Record<string, string> = { '0': 'Ground floor', '1': 'Floor 1', '2': 'Floor 2', '3': 'Floor 3', '4': 'Floor 4' };
const FLOOR_SHORT: Record<string, string> = { '0': 'Ground', '1': '1', '2': '2', '3': '3', '4': '4' };
const TYPE_LABEL: Record<string, string> = {
  room: 'Classroom', aud: 'Auditorium', lab: 'Laboratory', office: 'Office', storage: 'Storage', tech: 'Technical room', wc: 'WC',
  food: 'Food', study: 'Study space', library: 'Library', hall: 'Hall', med: 'Medical', print: 'Print',
};
const TILT = 0.58;       // vertical squash of the 3D view
const LIFT = 2.6;        // height of a raised room, map units
type View = { x: number; y: number; k: number };
export type PlaceKind = 'lab' | 'technopark';

const norm = (c: string) => c.toUpperCase().replace(/\s+/g, '').replace('-', '/');
/** Room codes in a lab location: "Room F104", "I-03/1", "G107/1, I105" → F104, I03/1, G107/1, I105. */
export function roomCodes(location: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of (location ?? '').matchAll(/\b([FGI])\s*-?\s*(\d{2,3})(?:\s*[/-]\s*(\d))?\b/gi)) out.push(`${m[1]!.toUpperCase()}${m[2]}${m[3] ? `/${m[3]}` : ''}`);
  return [...new Set(out)];
}

export type Placed = { lab: Lab; code: string; floor: string; poi: Poi };

export function useCampusMap() {
  return useQuery({
    queryKey: ['campus-map', 3], staleTime: Infinity,
    queryFn: async () => { const r = await fetch('/campus/sdu-map.json?v=3'); if (!r.ok) throw new Error('The campus map could not be loaded.'); return (await r.json()) as MapData; },
  });
}

/** Where each lab is on the map (a lab can have several rooms). */
export function placeLabs(data: MapData | undefined, labs: Lab[]): Placed[] {
  if (!data) return [];
  const idx = new Map<string, { floor: string; poi: Poi }>();
  for (const [f, F] of Object.entries(data.floors)) {
    for (const p of F.pois) if (p.num) idx.set(norm(p.num), { floor: f, poi: p });
    for (const p of F.pois) for (const a of p.a) if (!idx.has(norm(a))) idx.set(norm(a), { floor: f, poi: p });
  }
  const byId = new Map<string, { floor: string; poi: Poi }>();
  for (const [f, F] of Object.entries(data.floors)) for (const p of F.pois) byId.set(p.id, { floor: f, poi: p });
  const out: Placed[] = [];
  for (const lab of labs) {
    const ids = ROOM_ID_HINTS[lab.slug];
    if (ids) {
      for (const id of ids) { const hit = byId.get(id); if (hit) out.push({ lab, code: roomCodes(lab.location)[0] ?? hit.poi.num ?? '', floor: hit.floor, poi: hit.poi }); }
      if (out.some((o) => o.lab.id === lab.id)) continue;
    }
    for (const code of new Set([...roomCodes(lab.location), ...(ROOM_HINTS[lab.slug] ?? [])])) {
      const hit = idx.get(code) ?? idx.get(code.replace(/\/\d$/, ''));
      if (hit && !out.some((o) => o.lab.id === lab.id && o.poi.id === hit.poi.id)) out.push({ lab, code, floor: hit.floor, poi: hit.poi });
    }
  }
  return out;
}

/** Width of an EXIT sign in screen px. */
const exitW = (n: string) => 30 + 7 * 4 + entranceInfo(n).name.length * 6.4;

export function CampusMapView({ data, placed, focus, onFocus }: { data: MapData; placed: Placed[]; focus?: string | undefined; onFocus: (slug: string | undefined) => void }) {
  const floors = Object.keys(data.floors);
  const focusPlace = focus ? placed.find((p) => p.lab.slug === focus) : undefined;
  const [floor, setFloor] = useState<string>(focusPlace?.floor ?? (floors.includes('1') ? '1' : floors[0]!));
  const [tilt, setTilt] = useState(true);
  const F = data.floors[floor]!;
  const T = tilt ? TILT : 1;
  const [bx, by, bw, bh] = F.box;
  const cy = by + bh / 2;
  const sy = (y: number) => cy + (y - cy) * T;                          // map y → screen y of the tilted plane
  const pad = tilt ? 8 : 4;
  const vb = { x: bx - pad, y: cy - (bh * T) / 2 - pad - (tilt ? LIFT * 2 : 0), w: bw + pad * 2, h: bh * T + pad * 2 + (tilt ? LIFT * 2 : 0) };

  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [picked, setPicked] = useState<Poi | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: View; a: { x: number; y: number }; dist?: number; moved: boolean } | null>(null);

  const toSvg = useCallback((cx: number, cyy: number) => {
    const svg = svgRef.current; const m = svg?.getScreenCTM();
    if (!svg || !m) return { x: cx, y: cyy };
    const p = new DOMPoint(cx, cyy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }, []);
  const clampK = (k: number) => Math.min(8, Math.max(1, k));
  const zoomAt = useCallback((p: { x: number; y: number }, factor: number) => setView((v) => {
    const k = clampK(v.k * factor); const r = k / v.k;
    return { k, x: p.x - (p.x - v.x) * r, y: p.y - (p.y - v.y) * r };
  }), []);
  const center = { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
  const reset = () => setView({ x: 0, y: 0, k: 1 });
  const flyTo = useCallback((p: Poi, k = 3) => setView({ k, x: center.x - p.x * k, y: center.y - sy(p.y) * k }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [center.x, center.y, T, cy]);

  // Technopark and SITAM labs → kind per room id
  const kindOf = useMemo(() => {
    const m = new Map<string, PlaceKind>();
    for (const p of F.pois) if (p.z === 'technopark') m.set(p.id, 'technopark');
    for (const p of placed) if (p.floor === floor) m.set(p.poi.id, 'lab');
    return m;
  }, [F, floor, placed]);

  useEffect(() => {
    if (!focusPlace) return;
    if (focusPlace.floor !== floor) { setFloor(focusPlace.floor); return; }
    flyTo(focusPlace.poi); setPicked(focusPlace.poi);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, floor, focusPlace?.poi.id, tilt]);

  useEffect(() => {
    const svg = svgRef.current; if (!svg) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(toSvg(e.clientX, e.clientY), Math.exp(-e.deltaY * 0.0018)); };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [toSvg, zoomAt]);

  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 1) gesture.current = { view, a: toSvg(e.clientX, e.clientY), moved: false };
    if (pts.length === 2) {
      const [p, q] = pts as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current = { view, a: toSvg((p.x + q.x) / 2, (p.y + q.y) / 2), dist: Math.hypot(p.x - q.x, p.y - q.y), moved: true };
    }
  };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current; const pts = [...pointers.current.values()];
    if (pts.length >= 2 && g.dist) {
      const [p, q] = pts as [{ x: number; y: number }, { x: number; y: number }];
      const k = clampK(g.view.k * Math.hypot(p.x - q.x, p.y - q.y) / g.dist); const r = k / g.view.k;
      const c = toSvg((p.x + q.x) / 2, (p.y + q.y) / 2);
      setView({ k, x: c.x - (g.a.x - g.view.x) * r, y: c.y - (g.a.y - g.view.y) * r });
      return;
    }
    const p = toSvg(e.clientX, e.clientY);
    const dx = p.x - g.a.x, dy = p.y - g.a.y;
    if (Math.abs(dx) + Math.abs(dy) > 1.5) g.moved = true;
    setView({ k: g.view.k, x: g.view.x + dx, y: g.view.y + dy });
  };
  const onUp = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 1) { const [p] = [...pointers.current.values()] as [{ x: number; y: number }]; gesture.current = { view, a: toSvg(p.x, p.y), moved: true }; }
    if (pointers.current.size === 0) setTimeout(() => { gesture.current = null; }, 0);
  };
  const tap = (p: Poi) => { if (gesture.current?.moved) return; setPicked(p); };

  const onFloor = placed.filter((p) => p.floor === floor);
  const poiById = useMemo(() => new Map(F.pois.map((p) => [p.id, p])), [F]);
  const k = view.k;
  const pickedLabs = picked ? placed.filter((p) => p.poi.id === picked.id) : [];
  const pickedKind = picked ? kindOf.get(picked.id) : undefined;
  const labsPerFloor = (f: string) => new Set(placed.filter((p) => p.floor === f).map((p) => p.lab.id)).size;
  const plane = `matrix(1 0 0 ${T} 0 ${cy * (1 - T)})`;
  const hot = F.rooms.filter((r) => kindOf.has(r.id));
  const lift = tilt ? LIFT : 0;

  // one marker per place (labs grouped per room)
  const markers = useMemo(() => {
    const out: { id: string; poi: Poi; kind: PlaceKind; label: string; focus: boolean }[] = [];
    const byRoom = new Map<string, Placed[]>();
    for (const p of onFloor) byRoom.set(p.poi.id, [...(byRoom.get(p.poi.id) ?? []), p]);
    for (const [id, list] of byRoom) out.push({ id, poi: list[0]!.poi, kind: 'lab', label: list.map((l) => l.lab.name).join(' · '), focus: list.some((l) => l.lab.slug === focus) });
    for (const [id, kind] of kindOf) {
      if (kind === 'lab') continue;
      const poi = poiById.get(id); if (!poi) continue;
      out.push({ id, poi, kind, label: 'Technopark', focus: false });
    }
    return out;
  }, [onFloor, kindOf, poiById, focus]);
  const techno = markers.filter((m) => m.kind === 'technopark');
  const technoCenter = techno.length ? { x: techno.reduce((s, m) => s + m.poi.x, 0) / techno.length, y: Math.min(...techno.map((m) => m.poi.y)) - 6 } : null;

  // labels that fit without overlapping (focus first, then labs, partners, Technopark, entrances)
  const shown = useMemo(() => {
    const boxes: [number, number, number, number][] = [];
    const ok = new Set<string>();
    const tryPut = (key: string, x: number, y: number, text: string, minK = 0) => {
      if (k < minK) return;
      const w = (text.length * 6.6 + 10) / k, h = 15 / k;
      const bx0 = x - w / 2, by0 = y - h;
      if (boxes.some(([x1, y1, w1, h1]) => bx0 < x1 + w1 && bx0 + w > x1 && by0 < y1 + h1 && by0 + h > y1)) return;
      boxes.push([bx0, by0, w, h]); ok.add(key);
    };
    const pinY = (p: Poi) => sy(p.y) - lift - 12 / k;
    // icons are always drawn: keep labels off them
    for (const m of markers) if (m.kind !== 'technopark') boxes.push([m.poi.x - 8 / k, sy(m.poi.y) - lift - 8 / k, 16 / k, 16 / k]);
    for (const e of F.entrances) { const w = exitW(e.n) / k; boxes.push([e.x - w / 2, sy(e.y) - 10 / k, w, 20 / k]); }
    const ms = [...markers].sort((a, b) => Number(b.focus) - Number(a.focus));
    for (const m of ms) if (m.kind !== 'technopark') tryPut(m.id, m.poi.x, pinY(m.poi), m.label.length > 30 ? `${m.label.slice(0, 29)}…` : m.label);
    if (technoCenter) tryPut('techno', technoCenter.x, sy(technoCenter.y) - lift - 12 / k, 'SDU Technopark');
    return ok;
  }, [markers, technoCenter, F.entrances, k, lift, T, cy]);

  return (
    <div className="cmap">
      <div className="cmap-bar">
        <div className="cmap-floors" role="tablist" aria-label="Floor">
          {floors.map((f) => (
            <button key={f} type="button" role="tab" aria-selected={f === floor} className={f === floor ? 'is-on' : ''}
              onClick={() => { setFloor(f); setPicked(null); reset(); onFocus(undefined); }} title={data.floorNames[f]}>
              {FLOOR_SHORT[f] ?? f}{labsPerFloor(f) > 0 && <span className="cmap-count">{labsPerFloor(f)}</span>}
            </button>
          ))}
        </div>
        <div className="cmap-legend" aria-label="Legend">
          {PLACE_KINDS.map((p) => <span key={p.id}><i className={`lg-${p.id}`} />{p.label}</span>)}
        </div>
      </div>

      <div className="cmap-stage">
        <svg ref={svgRef} className={tilt ? 'cmap-svg is-3d' : 'cmap-svg'} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet"
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          role="img" aria-label={`${data.floorNames[floor]}, blocks F, G and I`}>
          <defs>
            <clipPath id="cmap-clip"><rect x={bx} y={by} width={bw} height={bh} /></clipPath>
            <filter id="cmap-shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="2.2" stdDeviation="2.4" floodColor="#0a1930" floodOpacity=".16" /></filter>
          </defs>
          <g transform={`translate(${view.x} ${view.y}) scale(${k})`}>
            {/* the floor */}
            <g transform={plane} clipPath="url(#cmap-clip)">
              <path d={F.plate} className="m-plate" fillRule="evenodd" filter="url(#cmap-shadow)" style={{ strokeWidth: 1 / k }} />
              {F.rooms.filter((r) => !kindOf.has(r.id)).map((r) => {
                const p = poiById.get(r.id);
                return <path key={r.id} d={r.d} className={picked?.id === r.id ? 'm-room is-picked' : 'm-room'} style={{ strokeWidth: 0.5 / k }} onClick={() => p && tap(p)} />;
              })}
              {/* raised places: side (base) + top */}
              {hot.map((r) => <path key={`b-${r.id}`} d={r.d} className={`m-side k-${kindOf.get(r.id)}`} />)}
            </g>
            {hot.map((r) => {
              const p = poiById.get(r.id);
              return (
                <g key={`t-${r.id}`} transform={`translate(0 ${-lift}) ${plane}`}>
                  <path d={r.d} className={`m-top k-${kindOf.get(r.id)}${picked?.id === r.id ? ' is-picked' : ''}`} style={{ strokeWidth: 0.6 / k }} onClick={() => p && tap(p)} />
                </g>
              );
            })}

            {/* block letters */}
            {data.blocks.map((b) => (
              <text key={b.id} x={b.x} y={sy(b.y) - 10} className={b.dim ? 'm-block is-dim' : 'm-block'} fontSize={13 / Math.sqrt(k)}>{b.dim ? b.id : `Block ${b.id}`}</text>
            ))}
            {/* faint room numbers when zoomed in */}
            {k >= 2.6 && F.pois.map((p) => (!p.num || kindOf.has(p.id) || ['storage', 'tech', 'wc'].includes(p.t)) ? null
              : <text key={p.id} x={p.x} y={sy(p.y)} className="m-num" fontSize={9 / k}>{p.num}</text>)}

            {/* entrances */}
            {F.entrances.map((e) => (
              <g key={e.id} className="m-exit" transform={`translate(${e.x} ${sy(e.y)}) scale(${1 / k})`}>
                <title>{`Exit · ${entranceInfo(e.n).name}`}</title>
                <rect x={-exitW(e.n) / 2} y={-10} width={exitW(e.n)} height={20} rx={4} />
                <path d={`M${-exitW(e.n) / 2 + 7} 0h11M${-exitW(e.n) / 2 + 14} -4l4 4-4 4`} />
                <text x={-exitW(e.n) / 2 + 23} y={4}><tspan className="m-exit-word">EXIT</tspan> {entranceInfo(e.n).name}</text>
              </g>
            ))}

            {/* markers */}
            {technoCenter && (
              <g className="m-zone" transform={`translate(${technoCenter.x} ${sy(technoCenter.y) - lift}) scale(${1 / k})`}>
                {shown.has('techno') && <text y={-12}>SDU Technopark</text>}
              </g>
            )}
            {markers.filter((m) => m.kind !== 'technopark').map((m) => (
              <g key={m.id} className={`m-pin k-${m.kind}${m.focus ? ' is-focus' : ''}`} transform={`translate(${m.poi.x} ${sy(m.poi.y) - lift}) scale(${1 / k})`}
                onClick={() => tap(m.poi)} role="button" aria-label={m.label}>
                <circle r={6.5} />
                {shown.has(m.id) && <text y={-12}>{m.label.length > 30 ? `${m.label.slice(0, 29)}…` : m.label}</text>}
              </g>
            ))}
          </g>
        </svg>

        <div className="cmap-zoom">
          <button type="button" aria-label="Zoom in" onClick={() => zoomAt(center, 1.4)}><Plus size={16} /></button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomAt(center, 1 / 1.4)}><Minus size={16} /></button>
          <button type="button" aria-label="Show the whole floor" onClick={reset}><Maximize2 size={15} /></button>
          <button type="button" aria-label={tilt ? 'Flat view' : '3D view'} title={tilt ? 'Flat view' : '3D view'} onClick={() => { setTilt(!tilt); reset(); }}>{tilt ? <Square size={15} /> : <Box size={15} />}</button>
        </div>

        {picked && (
          <div className="cmap-card" role="dialog" aria-label={picked.num ?? picked.n ?? 'Room'}>
            <button type="button" className="cmap-card-x" aria-label="Close" onClick={() => { setPicked(null); onFocus(undefined); }}><X size={15} /></button>
            <small>{pickedLabs.length ? 'SITAM lab' : pickedKind === 'technopark' ? 'SDU Technopark' : TYPE_LABEL[picked.t] ?? 'Room'} · Block {picked.b} · {data.floorNames[floor]}</small>
            <strong>{picked.num ?? picked.n}</strong>
            {pickedKind === 'technopark' && !pickedLabs.length ? <span className="cmap-card-name">{technoName(picked)}</span>
              : picked.n && picked.n !== picked.num && !/^Unlabeled/i.test(picked.n) && !pickedLabs.length && <span className="cmap-card-name">{picked.n}</span>}
            {pickedLabs.map((pl) => (
              <Link key={pl.lab.id} to="/labs/$slug" params={{ slug: pl.lab.slug }} className="cmap-card-lab">{pl.lab.name}<ArrowUpRight size={14} /></Link>
            ))}
          </div>
        )}
        {floor === '0' && !picked && (
          <p className="cmap-hint"><DoorOpen size={14} />Ground floor: SDU Technopark (teal) in block F. Green EXIT signs = ways in and out.</p>
        )}
        {floor !== '0' && data.mainEntrance && (
          <span className="cmap-exit" title="The main entrance of the building is in blocks A–C, to the right of block F"><ArrowRight size={15} /><b>EXIT</b>Main entrance · blocks A–C</span>
        )}
      </div>
    </div>
  );
}
