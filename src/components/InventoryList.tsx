import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../lib/types';
import { division, MASTERFORMAT } from '../lib/config';
import { DEPOT_COLOR, sourceColor } from '../lib/colors';
import { materialState, removeDemo, useInventory, type Tone } from '../lib/inventory/store';
import { go } from '../lib/nav';
import { Dot, Icon } from './ui';
import { MaterialRow, SyncPill } from './InventoryBits';
import ConnectDialog from './ConnectDialog';

const TONES: [Tone | '', string][] = [
  ['', 'Any status'],
  ['available', 'Available'],
  ['in_building', 'In building'],
  ['part', 'Part reserved'],
  ['reserved', 'Reserved'],
  ['installed', 'Installed'],
];

export function installedSet(projects: Project[]) {
  return new Set(projects.flatMap((p) => p.tagged ?? []));
}

export default function InventoryList({ projects }: { projects: Project[] }) {
  const inv = useInventory();
  const [q, setQ] = useState('');
  const [div, setDiv] = useState('');
  const [tone, setTone] = useState<Tone | ''>('');
  const [connectUrl, setConnectUrl] = useState<string | null>(null);
  const installed = useMemo(() => installedSet(projects), [projects]);

  // setup links: #/inventory?connect=<web app URL>
  useEffect(() => {
    const m = location.hash.match(/[?&]connect=([^&]+)/);
    if (!m) return;
    history.replaceState(null, '', '#/inventory');
    const url = decodeURIComponent(m[1]);
    if (url !== inv.url) setConnectUrl(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const divisions = useMemo(
    () => [...new Set(inv.materials.map((m) => division(m.masterformat)?.code).filter(Boolean) as string[])].sort(),
    [inv.materials],
  );

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return inv.sources
      .map((s) => {
        const srcHit = !needle || `${s.name} ${s.source_id} ${s.address ?? ''}`.toLowerCase().includes(needle);
        const mats = inv.materials.filter((m) => {
          if (m.source_id !== s.source_id) return false;
          if (div && division(m.masterformat)?.code !== div) return false;
          if (tone && materialState(inv, m, installed).tone !== tone) return false;
          if (needle && !srcHit && !`${m.material_id} ${m.name} ${m.raw.notes ?? ''}`.toLowerCase().includes(needle)) return false;
          return true;
        });
        const filtered = !!(div || tone || (needle && !srcHit));
        return { s, mats, show: filtered ? mats.length > 0 : srcHit || mats.length > 0 };
      })
      .filter((g) => g.show);
  }, [inv, q, div, tone, installed]);

  const hasDemo = inv.rows.sources.some((r) => r.demo);

  return (
    <section className="inventory">
      <div className="inv-tools">
        <input className="input search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" type="search" />
        <div className="sync-slot mobile-only">
          <SyncPill />
        </div>
        <select className="input" value={div} onChange={(e) => setDiv(e.target.value)} aria-label="Division">
          <option value="">All divisions</option>
          {divisions.map((d) => (
            <option key={d} value={d}>
              {d} {MASTERFORMAT[d] ?? ''}
            </option>
          ))}
        </select>
        <select className="input" value={tone} onChange={(e) => setTone(e.target.value as Tone)} aria-label="Status">
          {TONES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <div className="spacer" />
        <div className="desktop-only side-hide">
          <SyncPill />
        </div>
      </div>

      {!inv.sources.length ? (
        <div className="inv-empty">
          <button className="drop big" onClick={() => go('/inventory/new')}>
            <Icon name="plus" size={32} />
            <b>Add a source</b>
            <span className="muted">A building or depot with materials to reclaim</span>
          </button>
        </div>
      ) : (
        <div className="inv-groups">
          {groups.map(({ s, mats }) => (
            <div key={s.source_id} className="inv-group">
              <button className="inv-src" onClick={() => go(`/inventory/s/${encodeURIComponent(s.source_id)}`)}>
                {s.type === 'depot' ? <span className="sq" style={{ background: DEPOT_COLOR }} /> : <Dot color={sourceColor(s.source_id)} size={12} />}
                <b>{s.name}</b>
                <span className="mono muted">{s.source_id}</span>
                <span className="muted grow ellipsis">{s.address}</span>
                <Icon name="chevron" size={16} />
              </button>
              {mats.map((m) => (
                <MaterialRow key={m.material_id} m={m} installed={installed} />
              ))}
              {!mats.length && s.type !== 'depot' && (
                <button className="inv-add-inline" onClick={() => go(`/inventory/s/${encodeURIComponent(s.source_id)}/new`)}>
                  <Icon name="plus" size={14} /> Material
                </button>
              )}
            </div>
          ))}
          {!groups.length && <div className="empty">Nothing matches</div>}
        </div>
      )}

      <footer className="foot row gap">
        {hasDemo && (
          <button className="link" onClick={() => confirm('Remove the demo sources and materials from this device?') && removeDemo()}>
            Remove demo data
          </button>
        )}
      </footer>
      {connectUrl && <ConnectDialog initialUrl={connectUrl} onClose={() => setConnectUrl(null)} />}
    </section>
  );
}
