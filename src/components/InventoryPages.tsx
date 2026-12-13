import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../lib/types';
import { division, MATERIAL_FIELDS, TRANSPORT_FACTORS } from '../lib/config';
import { fmt, humanize } from '../lib/data';
import { DEPOT_COLOR, sourceColor } from '../lib/colors';
import { materialState, reserve, useInventory } from '../lib/inventory/store';
import { go } from '../lib/nav';
import { inventoryLink, printLabels, qrDataUrl } from '../lib/print';
import { Icon, Stat } from './ui';
import { ContactCard, MaterialRow, Photo, StatusPill } from './InventoryBits';
import { installedSet } from './InventoryList';

function PageBar({ back, title, children }: { back: string; title: string; children?: React.ReactNode }) {
  return (
    <header className="topbar">
      <button className="icon-btn" onClick={() => go(back)} aria-label="Back">
        <Icon name="back" />
      </button>
      <div className="title wide">{title}</div>
      <div className="spacer" />
      {children}
    </header>
  );
}

function Missing({ what }: { what: string }) {
  return (
    <div className="inv-page">
      <PageBar back="/inventory" title="Inventory" />
      <div className="empty">{what} not found. It may not have synced yet.</div>
    </div>
  );
}

function Gallery({ photos }: { photos: string[] }) {
  const [big, setBig] = useState<string | null>(null);
  if (!photos.length) return null;
  return (
    <>
      <div className="gallery">
        {photos.map((p) => (
          <Photo key={p} src={p} onClick={() => setBig(p)} />
        ))}
      </div>
      {big && (
        <div className="lightbox" onClick={() => setBig(null)}>
          <Photo src={big} />
        </div>
      )}
    </>
  );
}

const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export function SourcePage({ code, projects }: { code: string; projects: Project[] }) {
  const inv = useInventory();
  const s = inv.source.get(code);
  const installed = useMemo(() => installedSet(projects), [projects]);
  if (!s) return <Missing what="Source" />;
  const depot = s.type === 'depot';
  const mats = inv.materials.filter((m) => (depot ? m.via_depot_id === code : m.source_id === code));
  const contacts = inv.contacts.filter((c) => c.source_id === code);
  const photos = (s.raw.photos ?? '').split(/\s+/).filter(Boolean);
  const color = depot ? DEPOT_COLOR : sourceColor(code);
  const facts = [s.raw.year_built && `Built ${s.raw.year_built}`, s.raw.removal_date && `Removal ${s.raw.removal_date}`].filter(Boolean);

  return (
    <div className="inv-page">
      <PageBar back="/inventory" title={s.name}>
        {mats.length > 0 && (
          <button className="btn" onClick={() => printLabels(mats, inv)}>
            <Icon name="qr" size={16} /> <span className="lbl">Labels</span>
          </button>
        )}
        <button className="btn" onClick={() => go(`/inventory/s/${encodeURIComponent(code)}/edit`)}>
          <Icon name="edit" size={16} /> <span className="lbl">Edit</span>
        </button>
      </PageBar>
      <main className="inv-main">
        <div className="card-bar" style={{ background: color }} />
        <div className="eyebrow">
          {depot ? 'Depot' : 'Source'} · <span className="mono">{code}</span>
        </div>
        <h1 className="inv-h1">{s.name}</h1>
        <div className="muted">
          {s.address}
          {(s.lat || s.lng) && (
            <>
              {' '}
              <a className="link" href={mapsLink(s.lat, s.lng)} target="_blank" rel="noreferrer">
                Directions
              </a>
            </>
          )}
        </div>
        {facts.length > 0 && <div className="mt-s">{facts.join(' · ')}</div>}
        {s.raw.notes && <p className="notes">{s.raw.notes}</p>}
        <Gallery photos={photos} />

        <h3 className="sec">Contacts</h3>
        {contacts.length ? (
          <div className="contacts">
            {contacts.map((c) => (
              <ContactCard key={c.contact_id} c={c} />
            ))}
          </div>
        ) : (
          <button className="inv-add-inline" onClick={() => go(`/inventory/s/${encodeURIComponent(code)}/edit`)}>
            <Icon name="plus" size={14} /> Contact
          </button>
        )}

        <h3 className="sec">
          {depot ? 'Materials passing through' : 'Materials'} <span className="muted">{mats.length || ''}</span>
        </h3>
        <div className="inv-group flat">
          {mats.map((m) => (
            <MaterialRow key={m.material_id} m={m} installed={installed} />
          ))}
          {!mats.length && <div className="muted small">None yet</div>}
        </div>
      </main>
      {!depot && (
        <div className="fab-bar">
          <button className="btn primary fab" onClick={() => go(`/inventory/s/${encodeURIComponent(code)}/new`)}>
            <Icon name="plus" /> Material
          </button>
        </div>
      )}
    </div>
  );
}

export function MaterialPage({ id, projects }: { id: string; projects: Project[] }) {
  const inv = useInventory();
  const m = inv.material.get(id);
  const installed = useMemo(() => installedSet(projects), [projects]);
  const [qr, setQr] = useState('');
  useEffect(() => {
    qrDataUrl(inventoryLink(id)).then(setQr);
  }, [id]);
  if (!m) return <Missing what={id} />;

  const s = inv.source.get(m.source_id);
  const depot = m.via_depot_id ? inv.source.get(m.via_depot_id) : undefined;
  const st = materialState(inv, m, installed);
  const d = division(m.masterformat);
  const allocs = inv.allocations.filter((a) => a.material_id === id);
  const usedIn = projects.filter((p) => p.tagged?.includes(id));
  const extra = Object.entries(m.raw).filter(([k, v]) => v && !MATERIAL_FIELDS.includes(k) && k !== 'demo');
  const unit = m.unit ?? '';

  return (
    <div className="inv-page">
      <PageBar back={`/inventory/s/${encodeURIComponent(m.source_id)}`} title={m.material_id}>
        <button className="btn" onClick={() => printLabels([m], inv)}>
          <Icon name="qr" size={16} /> <span className="lbl">Label</span>
        </button>
        <button className="btn" onClick={() => go(`/inventory/m/${encodeURIComponent(id)}/edit`)}>
          <Icon name="edit" size={16} /> <span className="lbl">Edit</span>
        </button>
      </PageBar>
      <main className="inv-main">
        <div className="card-bar" style={{ background: sourceColor(m.source_id) }} />
        <button className="eyebrow link-plain" onClick={() => go(`/inventory/s/${encodeURIComponent(m.source_id)}`)}>
          {s?.name ?? m.source_id}
        </button>
        <div className="id-big mono">{m.material_id}</div>
        <h2 className="inv-h2">{m.name}</h2>
        <div className="mt-s">
          <StatusPill tone={st.tone} label={st.label} />
        </div>
        <Gallery photos={m.photos} />

        <div className="stat-grid four mt">
          <Stat label="quantity" value={`${fmt.num(m.quantity)} ${unit}`} />
          <Stat label="available" value={`${fmt.num(st.left)} ${unit}`} />
          <Stat label="mass" value={m.mass_kg ? fmt.kg(m.mass_kg) : '—'} />
          <Stat label="condition" value={m.raw.condition || '—'} />
        </div>

        <dl className="facts">
          {d && (
            <>
              <dt>MasterFormat</dt>
              <dd>
                {m.masterformat} · {d.name}
              </dd>
            </>
          )}
          {m.raw.dimensions && (
            <>
              <dt>Dimensions</dt>
              <dd>{m.raw.dimensions}</dd>
            </>
          )}
          {(m.raw.collected_date || m.raw.collected_by) && (
            <>
              <dt>Logged</dt>
              <dd>{[m.raw.collected_date, m.raw.collected_by].filter(Boolean).join(' · ')}</dd>
            </>
          )}
          {depot && (
            <>
              <dt>Via</dt>
              <dd>{depot.name}</dd>
            </>
          )}
          {m.transport_mode && (
            <>
              <dt>Transport</dt>
              <dd>
                {m.transport_mode} <span className="muted">· {TRANSPORT_FACTORS[m.transport_mode] ?? '—'} kg CO₂e/t·km</span>
              </dd>
            </>
          )}
          {(m.cost_per_unit > 0 || m.new_cost_per_unit > 0) && (
            <>
              <dt>Cost / unit</dt>
              <dd>
                ${fmt.num(m.cost_per_unit)} <span className="muted">vs ${fmt.num(m.new_cost_per_unit)} new</span>
              </dd>
            </>
          )}
          {m.new_carbon_per_unit > 0 && (
            <>
              <dt>New CO₂e / unit</dt>
              <dd>{fmt.num(m.new_carbon_per_unit)} kg</dd>
            </>
          )}
          {extra.map(([k, v]) => (
            <FactRow key={k} k={k} v={v} />
          ))}
          {m.raw.notes && (
            <>
              <dt>Notes</dt>
              <dd>{m.raw.notes}</dd>
            </>
          )}
        </dl>

        <h3 className="sec">Reserved</h3>
        <Reservations materialId={id} unit={unit} left={st.left} projects={projects} />
        {usedIn.length > 0 && (
          <div className="muted small mt-s">
            In model:{' '}
            {usedIn.map((p, i) => (
              <span key={p.id}>
                {i > 0 && ', '}
                <a href={`#/p/${p.id}/m/${encodeURIComponent(id)}`}>{p.name}</a>
              </span>
            ))}
          </div>
        )}
        {allocs.length === 0 && usedIn.length === 0 && <div className="muted small mt-s">Not used in a project yet</div>}

        {qr && (
          <div className="qr mt">
            <img src={qr} alt="QR code" />
            <span className="muted small">Scan to open this record</span>
          </div>
        )}
      </main>
    </div>
  );
}

function Reservations({ materialId, unit, left, projects }: { materialId: string; unit: string; left: number; projects: Project[] }) {
  const inv = useInventory();
  const allocs = inv.allocations.filter((a) => a.material_id === materialId);
  const free = projects.filter((p) => !allocs.some((a) => a.project_id === p.id));
  const [pid, setPid] = useState('');
  const [qty, setQty] = useState('');
  const project = projects.find((p) => p.id === pid);

  return (
    <div className="reserve">
      {allocs.map((a) => {
        const p = projects.find((x) => x.id === a.project_id);
        return (
          <div key={a.allocation_id} className="reserve-row">
            {p ? <a href={`#/p/${p.id}`}>{p.name}</a> : <span>{a.project_name || 'Other project'}</span>}
            <span className="grow" />
            <input
              className="input qty"
              type="number"
              inputMode="decimal"
              min={0}
              defaultValue={a.quantity}
              onBlur={(e) => +e.target.value !== a.quantity && reserve(materialId, { id: a.project_id, name: a.project_name }, +e.target.value)}
              aria-label="Quantity"
            />
            <span className="muted unit">{unit}</span>
            <button className="icon-btn sm" onClick={() => reserve(materialId, { id: a.project_id, name: a.project_name }, 0)} aria-label="Remove">
              <Icon name="close" size={14} />
            </button>
          </div>
        );
      })}
      {free.length > 0 && (
        <form
          className="reserve-row add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!project) return;
            reserve(materialId, project, qty ? +qty : left);
            setPid('');
            setQty('');
          }}
        >
          <select className="input" value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Project">
            <option value="">Reserve for…</option>
            {free.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input className="input qty" type="number" inputMode="decimal" min={0} step="any" value={qty} onChange={(e) => setQty(e.target.value)} placeholder={fmt.num(left)} aria-label="Quantity" />
          <span className="muted unit">{unit}</span>
          <button className="btn" disabled={!project}>
            Reserve
          </button>
        </form>
      )}
    </div>
  );
}

function FactRow({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt>{humanize(k)}</dt>
      <dd>
        {/^https?:\/\//.test(v) ? (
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
