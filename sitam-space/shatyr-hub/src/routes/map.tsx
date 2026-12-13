// Campus map (v35): the SDU Campus Navigator (sdumap.vercel.app, made by an SDU student) shown inside SITAM SPACE,
// next to the list of SITAM labs with their rooms (labs.location). /map?lab=slug highlights one lab in the list.
import { createFileRoute, Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { ExternalLink, FlaskConical, MapPin, Search, Users } from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { useLabs } from '@/lib/api';

export const SDU_MAP_URL = 'https://sdumap.vercel.app';

export const Route = createFileRoute('/map')({
  head: () => ({ meta: [{ title: 'Campus map — SITAM SPACE · SDU' }] }),
  validateSearch: (s: Record<string, unknown>): { lab?: string } => (typeof s['lab'] === 'string' && s['lab'] ? { lab: s['lab'] } : {}),
  component: CampusMap,
});

function CampusMap() {
  const { lab: focus } = Route.useSearch();
  const labs = useLabs();
  const [q, setQ] = useState('');
  const [loaded, setLoaded] = useState(false);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (labs.data ?? [])
      .filter((l) => !needle || `${l.name} ${l.location ?? ''}`.toLowerCase().includes(needle))
      .sort((a, b) => (a.slug === focus ? -1 : b.slug === focus ? 1 : 0) || (!!b.location === !!a.location ? a.name.localeCompare(b.name) : a.location ? -1 : 1));
  }, [labs.data, q, focus]);

  return (
    <main className="container content-page map-page">
      <PageHero
        title="Campus map"
        text="Find SDU buildings, rooms and the SITAM labs. The map is the SDU Campus Navigator, made by SDU students."
        action={<a className="btn-like map-open" href={SDU_MAP_URL} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Open the full map</a>}
      />
      <div className="map-layout">
        <section className="map-frame" aria-label="SDU campus map">
          {!loaded && <div className="map-loading">Loading the map…</div>}
          <iframe
            src={SDU_MAP_URL}
            title="SDU Campus Navigator"
            loading="lazy"
            allow="geolocation; fullscreen"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
          />
        </section>

        <aside className="map-aside" aria-labelledby="map-labs-title">
          <h2 id="map-labs-title"><FlaskConical size={18} />Where are the labs</h2>
          <label className="map-search">
            <Search size={15} aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lab or room, e.g. F104" aria-label="Search labs or rooms" />
          </label>
          {labs.isLoading ? <p className="small-note">Loading…</p> : list.length ? (
            <ul className="map-labs">
              {list.map((l) => (
                <li key={l.id} className={l.slug === focus ? 'is-focus' : undefined}>
                  <Link to="/labs/$slug" params={{ slug: l.slug }}>
                    <span className="map-lab-icon" aria-hidden>{l.kind === 'community' ? <Users size={15} /> : <FlaskConical size={15} />}</span>
                    <span className="map-lab-name">{l.name}</span>
                    <span className={l.location ? 'map-room' : 'map-room is-none'}>{l.location ? <><MapPin size={12} />{l.location}</> : 'Room not set'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="small-note">Nothing found.</p>}
          <p className="small-note map-note">Rooms come from each lab’s page. Search the room number on the map to find it.</p>
        </aside>
      </div>
    </main>
  );
}
