import type { Project } from '../lib/types';
import { DEPOT_COLOR } from '../lib/colors';
import { fmt, metricsFor, splitPhotos } from '../lib/data';
import { sourceColor } from '../lib/store';
import { useInventory } from '../lib/inventory/store';
import { go } from '../lib/nav';
import { ContactCard, Photo } from './InventoryBits';
import { Dot, Icon, Stat } from './ui';

/** A source in the project's side panel: what this project takes from it, and who to call. */
export default function SourceInfo({ project, id, onSelect, onClose }: { project: Project; id: string; onSelect: (materialId: string) => void; onClose: () => void }) {
  const inv = useInventory();
  const s = project.sources.find((x) => x.source_id === id) ?? inv.source.get(id);
  if (!s) return null;
  const depot = s.type === 'depot';
  const color = depot ? DEPOT_COLOR : sourceColor(s.source_id);
  const mats = project.materials.filter((m) => m.source_id === id || m.via_depot_id === id);
  const xs = mats.map((m) => metricsFor(m, project));
  const mass = mats.reduce((a, m) => a + (m.mass_kg || 0), 0);
  const avoided = xs.reduce((a, x) => a + x.avoidedKg, 0);
  const contacts = inv.contacts.filter((c) => c.source_id === id);
  const photos = splitPhotos(s.raw.photos);
  const facts: [string, string | undefined][] = [
    ['Address', s.address],
    ['Year built', s.raw.year_built],
    ['Removal', s.raw.removal_date],
    ['Notes', s.raw.notes],
  ];

  return (
    <aside className="info">
      <div className="info-bar" style={{ background: color }} />
      <div className="info-head">
        <div>
          <div className="eyebrow">
            {depot ? 'Depot' : 'Source'} · {s.source_id}
          </div>
          <h3>{s.name}</h3>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>

      {photos.length > 0 && (
        <div className="gallery small">
          {photos.map((p) => (
            <Photo key={p} src={p} />
          ))}
        </div>
      )}

      <div className="stat-grid mt">
        <Stat label={mats.length === 1 ? 'material here' : 'materials here'} value={String(mats.length)} />
        <Stat label="reclaimed" value={fmt.kg(mass)} />
        <Stat label="CO₂e avoided" value={fmt.kg(avoided)} />
        <Stat label="travelled" value={xs.length ? fmt.km(Math.max(...xs.map((x) => x.distanceKm))) : '—'} />
      </div>

      {mats.length > 0 && (
        <div className="mt">
          {mats.map((m) => (
            <button key={m.material_id} className="list-row" onClick={() => onSelect(m.material_id)}>
              <Dot color={sourceColor(m.source_id)} size={8} />
              <span className="grow">
                <b className="mono">{m.material_id}</b> {m.name}
              </span>
              <span className="muted nowrap">
                {fmt.num(m.quantity)} {m.unit}
              </span>
            </button>
          ))}
        </div>
      )}

      <dl className="facts">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <Fact key={k} k={k} v={v!} />
          ))}
      </dl>

      {contacts.length > 0 && (
        <div className="mt">
          <div className="eyebrow">Contacts</div>
          <div className="contacts">
            {contacts.map((c) => (
              <ContactCard key={c.contact_id} c={c} />
            ))}
          </div>
        </div>
      )}

      <div className="info-actions">
        <button className="btn" onClick={() => go(`/inventory/s/${encodeURIComponent(s.source_id)}`)}>
          <Icon name="building" size={16} /> Open source
        </button>
      </div>
    </aside>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </>
  );
}
