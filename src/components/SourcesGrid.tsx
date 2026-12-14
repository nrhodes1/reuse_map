import { useMemo, useState } from 'react';
import type { Project, Source } from '../lib/types';
import { DEPOT_COLOR, sourceColor } from '../lib/colors';
import { splitPhotos } from '../lib/data';
import { materialState, useInventory } from '../lib/inventory/store';
import { usePhoto } from '../lib/inventory/photos';
import { go } from '../lib/nav';
import { Dot, Icon } from './ui';
import { installedSet } from './InventoryList';

/** The Sources tab: every building and depot, as photo cards. */
export default function SourcesGrid({ projects }: { projects: Project[] }) {
  const inv = useInventory();
  const installed = useMemo(() => installedSet(projects), [projects]);
  const [q, setQ] = useState('');

  const cards = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return inv.sources
      .filter((s) => !needle || `${s.name} ${s.source_id} ${s.address ?? ''}`.toLowerCase().includes(needle))
      .map((s) => {
        const mats = inv.materials.filter((m) => m.source_id === s.source_id || m.via_depot_id === s.source_id);
        const available = mats.filter((m) => materialState(inv, m, installed).left > 0).length;
        return { s, count: mats.length, available };
      })
      .sort((a, b) => Number(a.s.type === 'depot') - Number(b.s.type === 'depot'));
  }, [inv, q, installed]);

  return (
    <section className="sources">
      {inv.sources.length > 8 && (
        <div className="inv-tools">
          <input className="input search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" type="search" />
        </div>
      )}
      <div className="src-grid">
        {cards.map((c) => (
          <SourceCard key={c.s.source_id} {...c} />
        ))}
        <button className="src-card new" onClick={() => go('/inventory/new')} aria-label="New source">
          <Icon name="plus" size={28} />
        </button>
      </div>
    </section>
  );
}

function SourceCard({ s, count, available }: { s: Source; count: number; available: number }) {
  const depot = s.type === 'depot';
  const color = depot ? DEPOT_COLOR : sourceColor(s.source_id);
  const url = usePhoto(splitPhotos(s.raw.photos)[0]);
  return (
    <button className="src-card" onClick={() => go(`/inventory/s/${encodeURIComponent(s.source_id)}`)}>
      <span className="src-photo" style={{ ['--c' as string]: color }}>
        {url ? <img src={url} alt="" loading="lazy" /> : <b className="mono">{s.source_id}</b>}
      </span>
      <span className="src-body">
        <span className="row gap">
          <Dot color={color} size={10} />
          <b className="grow src-name">{s.name}</b>
          {url && <span className="mono muted">{s.source_id}</span>}
        </span>
        <span className="muted small src-addr">{s.address || ' '}</span>
        <span className="src-stats">
          {depot && <span className="pill">Depot</span>}
          <span><b>{count}</b> {count === 1 ? 'material' : 'materials'}</span>
          {available > 0 && <span><b>{available}</b> available</span>}
        </span>
      </span>
    </button>
  );
}
