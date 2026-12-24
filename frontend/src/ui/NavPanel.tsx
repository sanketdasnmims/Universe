import { useMemo, useState } from 'react';
import type { BodyRecord, Kind } from '../core/catalog';
import { KIND_LABEL } from '../core/catalog';
import type { Mission } from '../mission/Mission';
import { patch, useStore } from '../state/store';

const GROUPS: { label: string; test: (b: BodyRecord) => boolean }[] = [
  { label: 'Solar System', test: (b) => b.system === 'sol' && b.kind !== 'station' },
  { label: 'Stars and planets', test: (b) => b.system !== 'sol' && ['star', 'planet', 'neutron_star'].includes(b.kind) },
  { label: 'Black holes', test: (b) => b.kind === 'black_hole' },
  { label: 'Nebulae', test: (b) => b.kind === 'nebula' },
  { label: 'Galaxies', test: (b) => b.kind === 'galaxy' },
];

export function NavPanel({ mission }: { mission: Mission }) {
  const { bodies, targetId, visited } = useStore();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(0);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (b: BodyRecord) => b.name.toLowerCase().includes(needle) || KIND_LABEL[b.kind as Kind].toLowerCase().includes(needle);
    return bodies.filter((b) => (needle ? b.kind !== 'station' && matches(b) : GROUPS[group].test(b)));
  }, [bodies, query, group]);

  return (
    <aside className="nav" aria-label="Destinations">
      <header>
        <h2>Where to?</h2>
        <button onClick={() => patch({ navOpen: false })}>Close</button>
      </header>
      <input id="nav-search" type="search" placeholder="Search planets, galaxies, black holes" aria-label="Search destinations" value={query} onChange={(e) => setQuery(e.target.value)} />
      {!query && (
        <div className="tabs" role="group" aria-label="Kinds of destination">
          {GROUPS.map((g, i) => <button key={g.label} aria-pressed={i === group} onClick={() => setGroup(i)}>{g.label}</button>)}
        </div>
      )}
      <ul>
        {shown.map((b) => (
          <li key={b.id}>
            <button aria-pressed={b.id === targetId} onClick={() => mission.select(b.id)} onDoubleClick={() => { mission.select(b.id); mission.engage(); }}>
              <b>{b.name}</b>
              <span>{KIND_LABEL[b.kind]}{visited.includes(b.id) ? ', visited' : ''}</span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="empty">Nothing by that name. Try “Saturn” or “galaxy”.</li>}
      </ul>
    </aside>
  );
}
