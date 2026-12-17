// Campus map (v35.1): our own map of blocks F, G and I (components/campus-map.tsx, floor plans from SDU Map
// by Adilet Batyrbayev, used with permission) next to the list of SITAM labs. /map?lab=slug opens that lab's room.
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { ArrowUpRight, FlaskConical, MapPin, Search, Users } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { CampusMapView, placeLabs, roomCodes, useCampusMap } from '@/components/campus-map';
import { humanError, useLabs } from '@/lib/api';

export const SDU_MAP_URL = 'https://sdumap.vercel.app';

export const Route = createFileRoute('/map')({
  head: () => ({ meta: [{ title: 'Campus map — SITAM SPACE · SDU' }] }),
  validateSearch: (s: Record<string, unknown>): { lab?: string } => (typeof s['lab'] === 'string' && s['lab'] ? { lab: s['lab'] } : {}),
  component: CampusMap,
});

function CampusMap() {
  const { lab: focus } = Route.useSearch();
  const navigate = useNavigate({ from: '/map' });
  const labs = useLabs();
  const map = useCampusMap();
  const [q, setQ] = useState('');
  const placed = useMemo(() => placeLabs(map.data, labs.data ?? []), [map.data, labs.data]);
  const onMap = useMemo(() => new Set(placed.map((p) => p.lab.id)), [placed]);
  const setFocus = (slug: string | undefined) => void navigate({ search: slug ? { lab: slug } : {}, replace: true });

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (labs.data ?? [])
      .filter((l) => !needle || `${l.name} ${l.location ?? ''}`.toLowerCase().includes(needle))
      .sort((a, b) => Number(onMap.has(b.id)) - Number(onMap.has(a.id)) || a.name.localeCompare(b.name));
  }, [labs.data, q, onMap]);

  return (
    <main className="container content-page map-page">
      <PageHero
        title="Campus map"
        text="Where the SITAM labs are in blocks I, G and F of the SDU main building. Pick a floor, then find the numbered orange rooms."
        stats={[{ label: 'Labs on the map', value: map.data && labs.data ? onMap.size : undefined }]}
        action={<a className="btn-like map-open" href={SDU_MAP_URL} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={15} />Full SDU navigator</a>}
      />
      <div className="map-layout">
        <section className="map-frame" aria-label="Campus map">
          {map.error ? <div className="map-loading">{humanError(map.error)}</div>
            : !map.data ? <div className="map-loading">Loading the map…</div>
              : <CampusMapView data={map.data} placed={placed} focus={focus} onFocus={setFocus} />}
        </section>

        <aside className="map-aside" aria-labelledby="map-labs-title">
          <h2 id="map-labs-title"><FlaskConical size={18} />Where are the labs</h2>
          <label className="map-search">
            <Search size={15} aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lab or room, e.g. F104" aria-label="Search labs or rooms" />
          </label>
          {labs.isLoading ? <p className="small-note">Loading…</p> : list.length ? (
            <ul className="map-labs">
              {list.map((l) => {
                const here = onMap.has(l.id);
                const codes = roomCodes(l.location);
                return (
                  <li key={l.id} className={l.slug === focus ? 'is-focus' : undefined}>
                    <button type="button" disabled={!here} onClick={() => setFocus(l.slug)} title={here ? 'Show on the map' : 'This room is not in blocks F, G or I yet'}>
                      <span className="map-lab-icon" aria-hidden>{l.kind === 'community' ? <Users size={15} /> : <FlaskConical size={15} />}</span>
                      <span className="map-lab-name">{l.name}</span>
                      <span className={here ? 'map-room' : 'map-room is-none'}>
                        {l.location ? <><MapPin size={12} />{codes.length ? codes.join(', ') : l.location}</> : 'Room not set'}{l.location && !here ? ' · not on the map' : ''}
                      </span>
                    </button>
                    <Link to="/labs/$slug" params={{ slug: l.slug }} className="map-lab-open" aria-label={`Open ${l.name}`}><ArrowUpRight size={15} /></Link>
                  </li>
                );
              })}
            </ul>
          ) : <p className="small-note">Nothing found.</p>}
          <p className="small-note map-note">Rooms come from each lab’s page (Location). Write the room code there, e.g. F104 or G107/1, and the lab appears on the map.</p>
        </aside>
      </div>
    </main>
  );
}
