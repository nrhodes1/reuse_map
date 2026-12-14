import { useEffect, useState } from 'react';
import type { Material, Project } from '../lib/types';
import type { IfcElement } from '../lib/ifc';
import { fmt, humanize, metricsFor } from '../lib/data';
import { division, MATERIAL_FIELDS, SOURCE_FIELDS } from '../lib/config';
import { sourceColor } from '../lib/store';
import { materialLink, qrDataUrl } from '../lib/print';
import { Dot, Icon, Stat } from './ui';
import { Photo } from './InventoryBits';
import { go } from '../lib/nav';
import { projectStatus } from '../lib/resolve';

interface Props {
  project: Project;
  material: Material | null;
  element: IfcElement | null;
  /** other reused materials on the same element (e.g. a layered wall) */
  siblings: string[];
  onSelect: (materialId: string) => void;
  onClose: () => void;
  onShowMap: () => void;
  onPassport: () => void;
}

export default function InfoPanel({ project, material: m, element, siblings, onSelect, onClose, onShowMap, onPassport }: Props) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => setQr(null), [m?.material_id]);

  if (!m) {
    if (!element) return null;
    return (
      <aside className="info">
        <div className="info-head">
          <div>
            <div className="eyebrow">{element.cls.replace(/^IFC/, '').toLowerCase()}</div>
            <h3>{element.name || 'Element'}</h3>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="muted">Not reused</div>
        {element.materials.length > 0 && (
          <ul className="plain mt">
            {element.materials.map((x, i) => (
              <li key={i}>{x.name}</li>
            ))}
          </ul>
        )}
      </aside>
    );
  }

  const src = project.sources.find((s) => s.source_id === m.source_id);
  const depot = project.sources.find((s) => s.source_id === m.via_depot_id);
  const x = metricsFor(m, project);
  const color = sourceColor(m.source_id);
  const div = division(m.masterformat);
  const fromSame = project.materials.filter((o) => o.source_id === m.source_id && o.material_id !== m.material_id);
  const extra = Object.entries(m.raw).filter(([k, v]) => v && !MATERIAL_FIELDS.includes(k) && k !== 'demo');
  const srcExtra = src ? Object.entries(src.raw).filter(([k, v]) => v && !SOURCE_FIELDS.includes(k) && k !== 'demo') : [];

  return (
    <aside className="info">
      <div className="info-bar" style={{ background: color }} />
      <div className="info-head">
        <div>
          <div className="eyebrow">{m.material_id}</div>
          <h3>{m.name}</h3>
          <ProjectStatus project={project} m={m} />
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>

      {siblings.length > 1 && (
        <div className="tabs">
          {siblings.map((s) => (
            <button key={s} className={s === m.material_id ? 'on' : ''} onClick={() => onSelect(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {element && <div className="muted small">{element.name}</div>}

      <button className="source-line" onClick={onShowMap} title="Show on map">
        <Dot color={color} size={12} />
        <span className="grow">
          <b>{src?.name ?? m.source_id}</b>
          <span className="muted">
            {src?.address}
            {depot ? ` → ${depot.name}` : ''}
          </span>
        </span>
        <Icon name="pin" />
      </button>

      <div className="stat-grid">
        <Stat label="travelled" value={fmt.km(x.distanceKm)} />
        <Stat label={`CO₂e transport · ${m.transport_mode ?? '—'}`} value={fmt.kg(x.transportKg)} />
        <Stat label="CO₂e avoided" value={fmt.kg(x.avoidedKg)} />
        <Stat label="saved" value={fmt.money(x.costSaved)} />
      </div>

      <dl className="facts">
        {div && (
          <>
            <dt>MasterFormat</dt>
            <dd>
              {m.masterformat} · {div.name}
            </dd>
          </>
        )}
        <dt>Quantity</dt>
        <dd>
          {fmt.num(m.quantity)} {m.unit} {m.mass_kg ? `· ${fmt.kg(m.mass_kg)}` : ''}
        </dd>
        {m.raw.collected_date && (
          <>
            <dt>Collected</dt>
            <dd>
              {m.raw.collected_date}
              {m.raw.collected_by ? ` · ${m.raw.collected_by}` : ''}
            </dd>
          </>
        )}
        {m.raw.condition && (
          <>
            <dt>Condition</dt>
            <dd>{m.raw.condition}</dd>
          </>
        )}
        {m.cost_per_unit > 0 && (
          <>
            <dt>Cost / unit</dt>
            <dd>
              ${fmt.num(m.cost_per_unit)} <span className="muted">vs ${fmt.num(m.new_cost_per_unit)} new</span>
            </dd>
          </>
        )}
        {src?.raw.year_built && (
          <>
            <dt>Source built</dt>
            <dd>{src.raw.year_built}</dd>
          </>
        )}
        {extra.map(([k, v]) => (
          <FactRow key={k} k={k} v={v} />
        ))}
        {srcExtra.map(([k, v]) => (
          <FactRow key={`s-${k}`} k={k} v={v} />
        ))}
        {m.raw.notes && (
          <>
            <dt>Notes</dt>
            <dd>{m.raw.notes}</dd>
          </>
        )}
      </dl>

      {m.photos.length > 0 && (
        <div className="gallery small">
          {m.photos.map((p) => (
            <Photo key={p} src={p} />
          ))}
        </div>
      )}

      {fromSame.length > 0 && (
        <div className="mt">
          <div className="eyebrow">Same source</div>
          <div className="chips">
            {fromSame.map((o) => (
              <button key={o.material_id} className="chip" onClick={() => onSelect(o.material_id)}>
                <Dot color={color} size={8} /> {o.material_id}
              </button>
            ))}
          </div>
        </div>
      )}

      {qr && (
        <div className="qr">
          <img src={qr} alt="QR code" />
          <a className="btn" href={qr} download={`${m.material_id}-qr.png`}>
            <Icon name="upload" size={16} /> PNG
          </a>
        </div>
      )}

      <div className="info-actions">
        <button className="btn" onClick={onPassport}>
          <Icon name="doc" size={16} /> Passport
        </button>
        <button className="btn" onClick={() => go(`/inventory/m/${encodeURIComponent(m.material_id)}`)} title="Inventory record">
          <Icon name="box" size={16} /> Record
        </button>
        <button className="btn" onClick={async () => setQr(qr ? null : await qrDataUrl(materialLink(project, m.material_id)))}>
          <Icon name="qr" size={16} /> QR
        </button>
      </div>
    </aside>
  );
}

function FactRow({ k, v }: { k: string; v: string }) {
  const isUrl = /^https?:\/\//.test(v);
  return (
    <>
      <dt>{humanize(k)}</dt>
      <dd>
        {isUrl ? (
          <a href={v} target="_blank" rel="noreferrer">
            Link
          </a>
        ) : (
          v
        )}
      </dd>
    </>
  );
}

function ProjectStatus({ project, m }: { project: Project; m: Material }) {
  const st = projectStatus(project, m);
  return (
    <span className={`pill tone-${st.tone} info-status`}>
      <i />
      {st.label}
    </span>
  );
}
