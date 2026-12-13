// Campus map (v35.1): blocks F, G and I of the SDU main building, drawn from SDU Map's floor plans
// (SDU Map by Adilet Batyrbayev, used with permission; data: public/campus/sdu-map.json, built by
// scripts/build-campus-map.cjs). Pan with drag, zoom with the wheel, pinch or the buttons; floors 0–4.
// SITAM labs are placed by the room codes in labs.location (F104, G107/1, I03 …).
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { ArrowUpRight, Maximize2, Minus, Plus, X } from 'lucide-react';
import type { Lab } from '@/lib/api';

type Poi = { id: string; n: string | null; num: string | null; a: string[]; t: string; b: string; x: number; y: number; area: number };
type Floor = { box: [number, number, number, number]; floor: string; walls: string; stairs: string; corridors: string[]; rooms: { id: string; d: string }[]; pois: Poi[] };
type MapData = { unit: number; floorNames: Record<string, string>; floors: Record<string, Floor>; blocks: { id: string; x: number; y: number; dim: boolean }[] };
type View = { x: number; y: number; k: number };

const FLOOR_SHORT: Record<string, string> = { '0': 'Ground', '1': '1', '2': '2', '3': '3', '4': '4' };
const TYPE_LABEL: Record<string, string> = {
  room: 'Classroom', aud: 'Auditorium', lab: 'Laboratory', office: 'Office', storage: 'Storage', tech: 'Technical room', wc: 'WC',
  food: 'Food', study: 'Study space', library: 'Library', hall: 'Hall', med: 'Medical', print: 'Print', entrance: 'Entrance',
};
/** Rooms of labs whose page does not give a code the map knows (typos, "SDU Technopark"…). */
const ROOM_HINTS: Record<string, string[]> = {
  'multimedia-3d-lab-1109': ['I109'],
  'data-analytics-lab': ['F05/1'],
};

const norm = (c: string) => c.toUpperCase().replace(/\s+/g, '').replace('-', '/');
/** Room codes in a lab location: "Room F104", "I-03/1", "G107/1, I105" → F104, I03/1, G107/1, I105. */
export function roomCodes(location: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of (location ?? '').matchAll(/\b([FGI])\s*-?\s*(\d{2,3})(?:\s*[/-]\s*(\d))?\b/gi)) out.push(`${m[1]!.toUpperCase()}${m[2]}${m[3] ? `/${m[3]}` : ''}`);
  return [...new Set(out)];
}

type Placed = { lab: Lab; code: string; floor: string; poi: Poi };

export function useCampusMap() {
  return useQuery({
    queryKey: ['campus-map'], staleTime: Infinity,
    queryFn: async () => { const r = await fetch('/campus/sdu-map.json'); if (!r.ok) throw new Error('The campus map could not be loaded.'); return (await r.json()) as MapData; },
  });
}

/** Where each lab is on the map (a lab can have several rooms). */
export function placeLabs(data: MapData | undefined, labs: Lab[]): Placed[] {
  if (!data) return [];
  const idx = new Map<string, { floor: string; poi: Poi; exact: boolean }>();
  for (const [f, F] of Object.entries(data.floors)) {
    for (const p of F.pois) {
      if (p.num) idx.set(norm(p.num), { floor: f, poi: p, exact: true });
      for (const a of p.a) if (!idx.has(norm(a))) idx.set(norm(a), { floor: f, poi: p, exact: false });
    }
  }
  const out: Placed[] = [];
  for (const lab of labs) {
    const codes = [...new Set([...roomCodes(lab.location), ...(ROOM_HINTS[lab.slug] ?? [])])];
    for (const code of codes) {
      const hit = idx.get(code) ?? idx.get(code.replace(/\/\d$/, ''));
      if (hit && !out.some((o) => o.lab.id === lab.id && o.poi.id === hit.poi.id)) out.push({ lab, code, floor: hit.floor, poi: hit.poi });
    }
  }
  return out;
}

export function CampusMapView({ data, placed, focus, onFocus }: { data: MapData; placed: Placed[]; focus?: string | undefined; onFocus: (slug: string | undefined) => void }) {
  const floors = Object.keys(data.floors);
  const focusPlace = focus ? placed.find((p) => p.lab.slug === focus) : undefined;
  const [floor, setFloor] = useState<string>(focusPlace?.floor ?? (floors.includes('1') ? '1' : floors[0]!));
  const F = data.floors[floor]!;
  const [bx, by, bw, bh] = F.box;
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [picked, setPicked] = useState<Poi | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: View; a: { x: number; y: number }; dist?: number; moved: boolean } | null>(null);

  const toSvg = useCallback((cx: number, cy: number) => {
    const svg = svgRef.current; const m = svg?.getScreenCTM();
    if (!svg || !m) return { x: cx, y: cy };
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }, []);
  const clampK = (k: number) => Math.min(8, Math.max(1, k));
  const zoomAt = useCallback((p: { x: number; y: number }, factor: number) => setView((v) => {
    const k = clampK(v.k * factor); const r = k / v.k;
    return { k, x: p.x - (p.x - v.x) * r, y: p.y - (p.y - v.y) * r };
  }), []);
  const center = { x: bx + bw / 2, y: by + bh / 2 };
  const reset = () => setView({ x: 0, y: 0, k: 1 });
  const flyTo = useCallback((p: Poi, k = 3.2) => setView({ k, x: bx + bw / 2 - p.x * k, y: by + bh / 2 - p.y * k }), [bx, by, bw, bh]);

  // a focused lab: go to its floor, zoom to its room
  useEffect(() => {
    if (!focusPlace) return;
    if (focusPlace.floor !== floor) { setFloor(focusPlace.floor); return; }
    flyTo(focusPlace.poi); setPicked(focusPlace.poi);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, floor, focusPlace?.poi.id]);

  // wheel zoom (non-passive, so the page does not scroll)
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
  const labRooms = new Map(onFloor.map((p) => [p.poi.id, p]));
  const poiById = useMemo(() => new Map(F.pois.map((p) => [p.id, p])), [F]);
  const k = view.k;
  const pickedLabs = picked ? placed.filter((p) => p.poi.id === picked.id) : [];
  const labsPerFloor = (f: string) => new Set(placed.filter((p) => p.floor === f).map((p) => p.lab.id)).size;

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
        <div className="cmap-legend" aria-hidden>
          <span><i className="lg-sitam" />SITAM lab</span><span><i className="lg-lab" />Lab</span><span><i className="lg-room" />Room</span>
        </div>
      </div>

      <div className="cmap-stage">
        <svg ref={svgRef} className="cmap-svg" viewBox={`${bx} ${by} ${bw} ${bh}`} preserveAspectRatio="xMidYMid meet"
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          role="img" aria-label={`${data.floorNames[floor]}, blocks F, G and I`}>
          <g transform={`translate(${view.x} ${view.y}) scale(${k})`}>
            <path d={F.floor} className="m-plate" fillRule="evenodd" />
            {F.corridors.map((d, i) => <path key={i} d={d} className="m-corr" />)}
            {F.rooms.map((r) => {
              const p = poiById.get(r.id); const sitam = labRooms.has(r.id);
              const cls = sitam ? 'm-room is-sitam' : p?.t === 'lab' ? 'm-room is-lab' : p && ['wc', 'storage', 'tech'].includes(p.t) ? 'm-room is-service' : 'm-room';
              return <path key={r.id} d={r.d} className={picked?.id === r.id ? `${cls} is-picked` : cls} style={{ strokeWidth: 0.5 / k }}
                onClick={() => p && tap(p)} />;
            })}
            <path d={F.stairs} className="m-stairs" style={{ strokeWidth: 0.5 / k }} />
            <path d={F.walls} className="m-walls" fillRule="evenodd" />
            {data.blocks.map((b) => (
              <text key={b.id} x={b.x} y={b.y} className={b.dim ? 'm-block is-dim' : 'm-block'} fontSize={16 / Math.sqrt(k)}>{b.id}</text>
            ))}
            {F.pois.map((p) => {
              if (!p.num || labRooms.has(p.id)) return null;
              const side = Math.sqrt(p.area || 0) / data.unit; const fs = Math.min(7.6, side / 4.4);
              if (fs * k < 2.4 * Math.min(k, 2.2) && k < 2.5) return null;
              return <text key={p.id} x={p.x} y={p.y} className="m-num" fontSize={Math.max(fs, 2.2)}>{p.num}</text>;
            })}
            {onFloor.map((pl) => (
              <g key={`${pl.lab.id}-${pl.poi.id}`} className={focus === pl.lab.slug ? 'm-pin is-focus' : 'm-pin'} transform={`translate(${pl.poi.x} ${pl.poi.y}) scale(${1 / k})`}
                onClick={() => tap(pl.poi)} role="button" aria-label={`${pl.lab.name}, ${pl.code}`}>
                <circle r={9} />
                <path d="M-3 -4.5h6M-2 -4.5v3.2l-3.4 5.6a1 1 0 0 0 .9 1.5h9a1 1 0 0 0 .9-1.5L2 -1.3v-3.2" className="m-pin-icon" />
                {k >= 1.6 && <text y={-14} className="m-pin-label">{pl.lab.name.length > 26 ? `${pl.lab.name.slice(0, 25)}…` : pl.lab.name}</text>}
              </g>
            ))}
          </g>
        </svg>

        <div className="cmap-zoom">
          <button type="button" aria-label="Zoom in" onClick={() => zoomAt(center, 1.4)}><Plus size={16} /></button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomAt(center, 1 / 1.4)}><Minus size={16} /></button>
          <button type="button" aria-label="Show the whole floor" onClick={reset}><Maximize2 size={15} /></button>
        </div>

        {picked && (
          <div className="cmap-card" role="dialog" aria-label={picked.num ?? picked.n ?? 'Room'}>
            <button type="button" className="cmap-card-x" aria-label="Close" onClick={() => { setPicked(null); onFocus(undefined); }}><X size={15} /></button>
            <small>{TYPE_LABEL[picked.t] ?? 'Room'} · Block {picked.b} · {data.floorNames[floor]}</small>
            <strong>{picked.num ?? picked.n}</strong>
            {picked.n && picked.n !== picked.num && !/^Unlabeled/i.test(picked.n) && <span className="cmap-card-name">{picked.n}</span>}
            {pickedLabs.map((pl) => (
              <Link key={pl.lab.id} to="/labs/$slug" params={{ slug: pl.lab.slug }} className="cmap-card-lab">{pl.lab.name}<ArrowUpRight size={14} /></Link>
            ))}
          </div>
        )}
      </div>
      <p className="cmap-credit">Floor plans: SDU Map by Adilet Batyrbayev. Blocks F, G and I.</p>
    </div>
  );
}
