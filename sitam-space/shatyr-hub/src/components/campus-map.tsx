// Campus map (v35.4): blocks F, G and I of the SDU main building, drawn from SDU Map's floor plans
// (SDU Map by Adilet Batyrbayev, used with permission; data: public/campus/sdu-map.json, built by
// scripts/build-campus-map.cjs).
// Layout: floor tabs → a small overview of the whole floor (where the three blocks are, the main entrance) →
// one clear, flat panel per block (I · G · F) zoomed to its wing. SITAM labs are numbered orange rooms and
// listed under the panel; the Technopark is teal; every other room is grey with its number.
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, ArrowUpRight, Car, DoorOpen, Footprints, X, type LucideIcon } from 'lucide-react';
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
const ENTRANCE_INFO: Record<string, { name: string; hint: string; icon: LucideIcon }> = {
  'Entrance 1 · stairs': { name: 'Stairs', hint: 'Down the stairs from the street', icon: Footprints },
  'Entrance 2 · lift': { name: 'Lift', hint: 'By lift from the floors above', icon: ArrowUpDown },
  'Entrance 3 · basement drive-in': { name: 'Drive-in', hint: 'Basement drive-in for deliveries', icon: Car },
  'Entrance corridor': { name: 'Corridor', hint: 'From the main corridor of the building', icon: DoorOpen },
};
const entranceInfo = (n: string) => ENTRANCE_INFO[n] ?? { name: n, hint: '', icon: DoorOpen };
const BLOCK_ORDER = ['I', 'G', 'F'];
const FLOOR_LABEL: Record<string, string> = { '0': 'Ground floor', '1': 'Floor 1', '2': 'Floor 2', '3': 'Floor 3', '4': 'Floor 4' };
const FLOOR_SHORT: Record<string, string> = { '0': 'Ground', '1': '1', '2': '2', '3': '3', '4': '4' };
const SERVICE = new Set(['storage', 'tech', 'wc']);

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

type Entry = { no: number; poi: Poi; labs: Placed[] };

/** One block of one floor: a flat, zoomed plan + the numbered list of its labs. */
function BlockPanel({ id, F, floorName, entries, techno, focus, picked, onPick, isEntranceBlock, showMain }: {
  id: string; F: Floor; floorName: string; entries: Entry[]; techno: Set<string>; focus?: string | undefined;
  picked: string | null; onPick: (poiId: string | null) => void; isEntranceBlock: boolean; showMain: boolean;
}) {
  // the wing of the block, widened to take in any of our labs outside it
  const [x, y, w, h] = useMemo(() => {
    let [x0, y0, w0, h0] = F.blocks[id]!; let x1 = x0 + w0, y1 = y0 + h0;
    for (const e of entries) { x0 = Math.min(x0, e.poi.x - 12); y0 = Math.min(y0, e.poi.y - 12); x1 = Math.max(x1, e.poi.x + 12); y1 = Math.max(y1, e.poi.y + 12); }
    return [x0, y0, x1 - x0, y1 - y0] as const;
  }, [F, id, entries]);
  const poiById = useMemo(() => new Map(F.pois.map((p) => [p.id, p])), [F]);
  const labRoom = new Map(entries.map((e) => [e.poi.id, e]));
  const u = Math.max(w, h) / 100;                                    // 1 % of the panel, for text and strokes
  const clip = `clip-${id}`;
  const pickedEntry = picked ? entries.find((e) => e.poi.id === picked) : undefined;
  const pickedPoi = picked ? poiById.get(picked) : undefined;
  const inPanel = pickedPoi && pickedPoi.b === id;

  const hasTechno = F.pois.some((p) => p.b === id && techno.has(p.id));
  // Technopark spaces that are not one of our labs: lettered A, B, C…
  const facilities = F.pois.filter((p) => p.b === id && techno.has(p.id) && !labRoom.has(p.id))
    .sort((a, b) => a.x - b.x || a.y - b.y).map((p, i) => ({ poi: p, letter: String.fromCharCode(65 + i), name: technoName(p) }));
  const zone = hasTechno ? (() => {
    const pts = F.pois.filter((p) => p.b === id && techno.has(p.id));
    return { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: Math.min(...pts.map((p) => p.y)) };
  })() : null;
  if (!entries.length && !hasTechno) {
    return (
      <section className="bmap is-empty" id={`block-${id}`} aria-label={`Block ${id}, ${floorName}`}>
        <header className="bmap-head"><strong>Block {id}</strong><span>{floorName}</span></header>
        <p className="bmap-empty">No SITAM labs in block {id} on this floor.</p>
      </section>
    );
  }

  return (
    <section className={entries.some((e) => e.labs.some((l) => l.lab.slug === focus)) ? 'bmap is-focus' : 'bmap'} id={`block-${id}`} aria-label={`Block ${id}, ${floorName}`}>
      <header className="bmap-head">
        <strong>Block {id}{hasTechno ? ' · Technopark' : ''}</strong>
        <span>{entries.length ? `${entries.length} ${entries.length === 1 ? 'lab' : 'labs'}` : 'No SITAM labs here'}</span>
      </header>
      {hasTechno && (
        <div className="bmap-techno">
          <strong>SDU Technopark</strong>
          <span>The basement (ground floor) of block F: workshops, a CNC machine, an electronics zone and labs.{isEntranceBlock ? ' Come in by the stairs, the lift or the basement drive-in (green pins).' : ''}</span>
        </div>
      )}
      <svg className="bmap-svg" viewBox={`${x} ${y} ${w} ${h}`} style={{ aspectRatio: `${w} / ${h}` }} role="img" aria-label={`Plan of block ${id}`}>
        <defs><clipPath id={clip}><rect x={x} y={y} width={w} height={h} rx={u * 2} /></clipPath></defs>
        <g clipPath={`url(#${clip})`}>
          <rect x={x} y={y} width={w} height={h} className="b-bg" />
          <path d={F.plate} className="b-plate" fillRule="evenodd" style={{ strokeWidth: u * 0.45 }} />
          {F.rooms.map((r) => {
            const p = poiById.get(r.id); if (!p) return null;
            const cls = labRoom.has(r.id) ? 'b-room is-lab' : techno.has(r.id) ? 'b-room is-techno' : SERVICE.has(p.t) ? 'b-room is-service' : 'b-room';
            return <path key={r.id} d={r.d} className={picked === r.id ? `${cls} is-picked` : cls} style={{ strokeWidth: u * (labRoom.has(r.id) ? 0.5 : 0.3) }}
              onClick={() => onPick(picked === r.id ? null : r.id)} />;
          })}
          {/* room numbers */}
          {F.pois.map((p) => {
            if (!p.num || SERVICE.has(p.t) || labRoom.has(p.id) || techno.has(p.id) || p.x < x || p.x > x + w || p.y < y || p.y > y + h) return null;
            const side = Math.sqrt(p.area || 0) / 0.3;
            if (side < 7) return null;
            return <text key={p.id} x={p.x} y={p.y} className={techno.has(p.id) ? 'b-num is-techno' : 'b-num'} fontSize={Math.max(u * 1.9, Math.min(u * 2.8, side / 3.2))}>{p.num}</text>;
          })}
          {/* numbered lab badges */}
          {entries.map((e) => (
            <g key={e.poi.id} className={e.labs.some((l) => l.lab.slug === focus) || picked === e.poi.id ? 'b-badge is-on' : 'b-badge'} transform={`translate(${e.poi.x} ${e.poi.y})`}
              onClick={() => onPick(picked === e.poi.id ? null : e.poi.id)} role="button" aria-label={`${e.no}. ${e.labs.map((l) => l.lab.name).join(', ')}`}>
              <circle r={u * 3.4} style={{ strokeWidth: u * 0.7 }} />
              <text fontSize={u * 3.6} dy={u * 1.25}>{e.no}</text>
            </g>
          ))}
          {/* Technopark spaces: letters */}
          {facilities.map((f) => (
            <g key={f.poi.id} className={picked === f.poi.id ? 'b-letter is-on' : 'b-letter'} transform={`translate(${f.poi.x} ${f.poi.y})`} onClick={() => onPick(picked === f.poi.id ? null : f.poi.id)} role="button" aria-label={`${f.letter}. ${f.name}`}>
              <rect x={-u * 2.8} y={-u * 2.8} width={u * 5.6} height={u * 5.6} rx={u * 1.2} style={{ strokeWidth: u * 0.5 }} />
              <text fontSize={u * 3.4} dy={u * 1.2}>{f.letter}</text>
            </g>
          ))}
          {zone && (
            <text x={zone.x} y={zone.y - u * 7} className="b-zone" fontSize={u * 3.6}>SDU TECHNOPARK</text>
          )}
          {/* entrances (ground floor): numbered */}
          {isEntranceBlock && F.entrances.map((e, i) => (
            <g key={e.id} className="b-entrance" transform={`translate(${e.x} ${e.y})`}>
              <title>{`${i + 1}. ${entranceInfo(e.n).name}`}</title>
              <path d={`M0 ${u * 0.6} C ${-u * 1.6} ${-u * 1.4} ${-u * 3.4} ${-u * 2.6} ${-u * 3.4} ${-u * 5} A ${u * 3.4} ${u * 3.4} 0 1 1 ${u * 3.4} ${-u * 5} C ${u * 3.4} ${-u * 2.6} ${u * 1.6} ${-u * 1.4} 0 ${u * 0.6} Z`} style={{ strokeWidth: u * 0.5 }} />
              <text y={-u * 5} fontSize={u * 3.4} dy={u * 1.2}>{i + 1}</text>
            </g>
          ))}
        </g>
      </svg>
      {showMain && (
        <div className="bmap-main-exit">
          <DoorOpen size={20} aria-hidden />
          <span><strong>Main entrance &amp; exit</strong><small>Blocks A–C · follow the main corridor to the right of block F</small></span>
        </div>
      )}
      {entries.length > 0 && (
        <ol className="bmap-list">
          {hasTechno && <li className="bmap-list-h">SITAM labs</li>}
          {entries.map((e) => (
            <li key={e.poi.id} className={picked === e.poi.id || e.labs.some((l) => l.lab.slug === focus) ? 'is-on' : undefined}>
              <button type="button" className="bmap-no" onClick={() => onPick(picked === e.poi.id ? null : e.poi.id)} aria-label={`Show room ${e.poi.num ?? ''}`}>{e.no}</button>
              <span className="bmap-labs">
                {e.labs.map((l) => <Link key={l.lab.id} to="/labs/$slug" params={{ slug: l.lab.slug }}>{l.lab.name}</Link>)}
              </span>
              <span className="bmap-room">{e.labs[0]!.code}</span>
            </li>
          ))}
        </ol>
      )}
      {facilities.length > 0 && (
        <div className="bmap-sub">
          <h4>Technopark spaces</h4>
          <ol className="bmap-list is-techno">
            {facilities.map((f) => (
              <li key={f.poi.id} className={picked === f.poi.id ? 'is-on' : undefined}>
                <button type="button" className="bmap-no is-techno" onClick={() => onPick(picked === f.poi.id ? null : f.poi.id)} aria-label={`Show ${f.name}`}>{f.letter}</button>
                <span className="bmap-labs"><span>{f.name}</span></span>
                <span className="bmap-room">{f.poi.num ?? ''}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {isEntranceBlock && F.entrances.length > 0 && (
        <div className="bmap-sub">
          <h4>Ways in</h4>
          <ul className="bmap-exits">
            {F.entrances.map((e, i) => {
              const info = entranceInfo(e.n); const Icon = info.icon;
              return (
                <li key={e.id}>
                  <span className="bmap-exit-no">{i + 1}</span>
                  <Icon size={17} aria-hidden />
                  <span><strong>{info.name}</strong>{info.hint && <small>{info.hint}</small>}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {inPanel && !pickedEntry && pickedPoi && (
        <div className="bmap-picked">
          <span>{techno.has(pickedPoi.id)
            ? <><strong>{technoName(pickedPoi)}</strong>{pickedPoi.num ? ` · ${pickedPoi.num}` : ''} · SDU Technopark</>
            : <><strong>{pickedPoi.num ?? 'Room'}</strong>{pickedPoi.n && pickedPoi.n !== pickedPoi.num && !/^Unlabeled/i.test(pickedPoi.n) ? ` · ${pickedPoi.n}` : ''}</>}</span>
          <button type="button" aria-label="Close" onClick={() => onPick(null)}><X size={14} /></button>
        </div>
      )}
      {inPanel && pickedEntry && (
        <div className="bmap-picked is-lab">
          <span><strong>{pickedEntry.labs[0]!.code}</strong> · {pickedEntry.labs.map((l) => l.lab.name).join(', ')}</span>
          <Link to="/labs/$slug" params={{ slug: pickedEntry.labs[0]!.lab.slug }}>Open<ArrowUpRight size={13} /></Link>
        </div>
      )}
    </section>
  );
}

/** The whole floor, small: where the three blocks are and where the main entrance is. */
function Overview({ data, F, blocks, counts, onBlock }: { data: MapData; F: Floor; blocks: string[]; counts: Record<string, number>; onBlock: (b: string) => void }) {
  const [bx, by, bw, bh] = F.box;
  const u = bw / 100;
  return (
    <svg className="omap" viewBox={`${bx - u * 2} ${by} ${bw + u * 18} ${bh}`} role="img" aria-label="Where the blocks are on this floor">
      <path d={F.plate} className="o-plate" fillRule="evenodd" style={{ strokeWidth: u * 0.25 }} />
      {blocks.map((b) => {
        const [x, y, w, h] = F.blocks[b]!;
        return (
          <g key={b} className={counts[b] ? 'o-block has-labs' : 'o-block'} onClick={() => onBlock(b)} role="button" aria-label={`Go to block ${b}`}>
            <rect x={x} y={y} width={w} height={h} rx={u * 1.2} style={{ strokeWidth: u * 0.45 }} />
            <text x={x + w / 2} y={y + h / 2} fontSize={u * 4.2} dy={u * 1.4}>{b}</text>
          </g>
        );
      })}
      {data.blocks.filter((b) => b.dim).map((b) => <text key={b.id} x={b.x} y={b.y} className="o-dim" fontSize={u * 3}>{b.id}</text>)}
      <g className="o-exit" transform={`translate(${bx + bw - u * 4} ${by + bh * 0.42}) scale(1.6)`}>
        <rect x={0} y={-u * 3.2} width={u * 11} height={u * 6.4} rx={u * 3.2} />
        <path d={`M${u * 2.2} 0h${u * 6}M${u * 6.2} ${-u * 1.8}l${u * 2} ${u * 1.8}-${u * 2} ${u * 1.8}`} style={{ strokeWidth: u * 0.7 }} />
        <text x={u * 5.5} y={u * 7} fontSize={u * 2.8}>Exit A–C</text>
      </g>
    </svg>
  );
}

export function CampusMapView({ data, placed, focus, onFocus }: { data: MapData; placed: Placed[]; focus?: string | undefined; onFocus: (slug: string | undefined) => void }) {
  const floors = Object.keys(data.floors);
  const focusPlace = focus ? placed.find((p) => p.lab.slug === focus) : undefined;
  const [floor, setFloor] = useState<string>(focusPlace?.floor ?? (floors.includes('1') ? '1' : floors[0]!));
  const [picked, setPicked] = useState<string | null>(focusPlace?.poi.id ?? null);
  const rootRef = useRef<HTMLDivElement>(null);
  const F = data.floors[floor]!;

  // a lab chosen in the list or by link: its floor, its room, its panel
  useEffect(() => {
    if (!focusPlace) return;
    setFloor(focusPlace.floor); setPicked(focusPlace.poi.id);
    const t = setTimeout(() => rootRef.current?.querySelector(`#block-${focusPlace.poi.b}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
    return () => clearTimeout(t);
  }, [focusPlace?.lab.slug, focusPlace?.poi.id]);

  const blocks = BLOCK_ORDER.filter((b) => F.blocks[b]);
  const techno = useMemo(() => new Set(F.pois.filter((p) => p.z === 'technopark').map((p) => p.id)), [F]);
  // numbered entries per block (one number per room, labs grouped)
  const entriesBy = useMemo(() => {
    const out: Record<string, Entry[]> = {};
    let no = 0;
    for (const b of blocks) {
      const byRoom = new Map<string, Placed[]>();
      for (const p of placed) if (p.floor === floor && p.poi.b === b) byRoom.set(p.poi.id, [...(byRoom.get(p.poi.id) ?? []), p]);
      out[b] = [...byRoom.values()].sort((a, c) => a[0]!.poi.x - c[0]!.poi.x || a[0]!.poi.y - c[0]!.poi.y).map((labs) => ({ no: ++no, poi: labs[0]!.poi, labs }));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, floor, blocks.join()]);
  const counts = Object.fromEntries(blocks.map((b) => [b, entriesBy[b]?.length ?? 0]));
  const labsPerFloor = (f: string) => new Set(placed.filter((p) => p.floor === f).map((p) => p.lab.id)).size;
  const pick = (id: string | null) => { setPicked(id); if (!id) onFocus(undefined); };

  return (
    <div className="cmap2" ref={rootRef}>
      <div className="cmap-bar">
        <div className="cmap-floors" role="tablist" aria-label="Floor">
          {floors.map((f) => (
            <button key={f} type="button" role="tab" aria-selected={f === floor} className={f === floor ? 'is-on' : ''}
              onClick={() => { setFloor(f); pick(null); }} title={FLOOR_LABEL[f]}>
              {FLOOR_SHORT[f] ?? f}{labsPerFloor(f) > 0 && <span className="cmap-count">{labsPerFloor(f)}</span>}
            </button>
          ))}
        </div>
        <div className="cmap-legend" aria-label="Legend">
          {PLACE_KINDS.map((p) => <span key={p.id}><i className={`lg-${p.id}`} />{p.label}</span>)}
        </div>
      </div>

      <div className="cmap-over">
        <div className="cmap-over-text">
          <strong>{FLOOR_LABEL[floor]}</strong>
          <span>{floor === '0' ? 'Basement level. SDU Technopark is in block F, with its own entrances.' : 'Main entrance → blocks A–C, to the right of block F.'}</span>
        </div>
        <Overview data={data} F={F} blocks={blocks} counts={counts}
          onBlock={(b) => rootRef.current?.querySelector(`#block-${b}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })} />
      </div>

      <div className={techno.size ? 'bmap-grid has-techno' : 'bmap-grid'}>
        {blocks.map((b) => (
          <BlockPanel key={`${floor}-${b}`} id={b} F={F} floorName={FLOOR_LABEL[floor] ?? floor} entries={entriesBy[b] ?? []} techno={techno}
            focus={focus} picked={picked} onPick={pick} isEntranceBlock={floor === '0' && b === 'F'} showMain={floor !== '0' && b === 'F'} />
        ))}
      </div>
      {floor === '0' && (
        <p className="cmap-note"><DoorOpen size={14} />The Technopark is the basement of block F. Green pins on the plan are the ways in.</p>
      )}
    </div>
  );
}
