import { useState } from 'react';
import type { Row } from '../lib/types';
import { CONDITIONS, MASTERFORMAT, PICKER_DIVISIONS, SECTIONS, STATUSES, TRANSPORT_FACTORS, UNITS } from '../lib/config';
import { splitPhotos } from '../lib/data';
import { sourceColor } from '../lib/colors';
import { deleteMaterial, isDemo, newMaterialId, rowOf, upsert, useInventory } from '../lib/inventory/store';
import { go } from '../lib/nav';
import { printLabels } from '../lib/print';
import { Icon } from './ui';
import { PhotoPicker } from './InventoryBits';

const today = () => new Date().toISOString().slice(0, 10);

function fresh(sourceId: string): Row {
  return {
    source_id: sourceId,
    status: 'in_building',
    unit: 'ea',
    collected_date: today(),
    collected_by: localStorage.getItem('collector') ?? '',
  };
}

export default function MaterialForm({ sourceId, materialId }: { sourceId?: string; materialId?: string }) {
  const inv = useInventory();
  const prev = materialId ? rowOf('materials', materialId) : undefined;
  const code = prev?.source_id ?? sourceId ?? '';
  const src = inv.source.get(code);
  const [row, setRow] = useState<Row>(() => prev ?? fresh(code));
  const [div, setDiv] = useState(() => (row.masterformat ?? '').slice(0, 2));
  const [saved, setSaved] = useState<string | null>(null);
  const [err, setErr] = useState('');

  if (!src) return <div className="empty">Source not found</div>;

  const set = (k: string, v: string) => setRow((r) => ({ ...r, [k]: v }));
  const f = (k: string) => (e: { target: { value: string } }) => set(k, e.target.value);
  const nextId = prev?.material_id ?? newMaterialId(code);
  const sections = SECTIONS[div] ?? [];
  const sectionName = sections.find(([c]) => c === row.masterformat)?.[1];
  const depots = inv.sources.filter((s) => s.type === 'depot');
  const back = prev ? `/inventory/m/${encodeURIComponent(prev.material_id)}` : `/inventory/s/${encodeURIComponent(code)}`;

  const pickSection = (c: string, name: string) =>
    setRow((r) => {
      const oldName = SECTIONS[div]?.find(([x]) => x === r.masterformat)?.[1];
      const keepName = r.name && r.name !== oldName;
      return { ...r, masterformat: c, name: keepName ? r.name : name };
    });

  const save = () => {
    setErr('');
    if (!row.name?.trim()) return setErr('Add a name');
    if (!(+row.quantity > 0)) return setErr('Add a quantity');
    const id = prev?.material_id ?? newMaterialId(code);
    if (row.collected_by) localStorage.setItem('collector', row.collected_by);
    upsert('materials', { ...row, material_id: id, name: row.name.trim(), ...(!prev && isDemo(rowOf('sources', code)) ? { demo: 'yes' } : {}) });
    if (prev) go(back);
    else {
      setSaved(id);
      window.scrollTo(0, 0);
    }
  };

  if (saved) {
    const m = inv.material.get(saved);
    return (
      <div className="inv-page">
        <div className="saved" style={{ ['--c' as string]: sourceColor(code) }}>
          <div className="eyebrow">Saved · write this on the material</div>
          <div className="saved-id mono">{saved}</div>
          <div className="muted">{row.name}</div>
          <div className="saved-actions">
            <button
              className="btn primary fab"
              onClick={() => {
                setRow((r) => ({ ...fresh(code), status: r.status, collected_by: r.collected_by, collected_date: r.collected_date, via_depot_id: r.via_depot_id ?? '', transport_mode: r.transport_mode ?? '' }));
                setSaved(null);
              }}
            >
              <Icon name="plus" /> Another
            </button>
            {m && (
              <button className="btn fab" onClick={() => printLabels([m], inv)}>
                <Icon name="qr" /> Label
              </button>
            )}
            <button className="btn fab" onClick={() => go(`/inventory/s/${encodeURIComponent(code)}`)}>
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="inv-page">
      <header className="topbar">
        <button className="icon-btn" onClick={() => go(back)} aria-label="Cancel">
          <Icon name="close" />
        </button>
        <div className="title wide">
          <span className="mono">{nextId}</span> <span className="muted">· {src.name}</span>
        </div>
        <div className="spacer" />
        <button className="btn primary" onClick={save}>
          Save
        </button>
      </header>
      <main className="inv-main">
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <PhotoPicker big value={splitPhotos(row.photos)} onChange={(p) => set('photos', p.join(' '))} />

          <div>
            <div className="label">Division</div>
            <div className="div-grid">
              {(div && PICKER_DIVISIONS.includes(div) ? [div] : PICKER_DIVISIONS).map((d) => (
                <button type="button" key={d} className={div === d ? 'on' : ''} onClick={() => setDiv(div === d ? '' : d)}>
                  <b>{d}</b>
                  <span>{MASTERFORMAT[d]}</span>
                </button>
              ))}
              {div && PICKER_DIVISIONS.includes(div) && (
                <button type="button" className="div-change" onClick={() => setDiv('')}>
                  Change
                </button>
              )}
            </div>
            {sections.length > 0 && (
              <div className="chips">
                {sections.map(([c, n]) => (
                  <button type="button" key={c} className={`chip ${row.masterformat === c ? 'on' : ''}`} onClick={() => pickSection(c, n)}>
                    {n}
                  </button>
                ))}
              </div>
            )}
            <input className="input mono mf-input" value={row.masterformat ?? ''} onChange={(e) => (set('masterformat', e.target.value), setDiv(e.target.value.slice(0, 2)))} placeholder="MasterFormat, e.g. 06 13 00" />
          </div>

          <label>
            <span>Name</span>
            <input value={row.name ?? ''} onChange={f('name')} placeholder={sectionName ?? 'What is it?'} />
          </label>

          <div>
            <div className="label">Quantity</div>
            <div className="row gap">
              <input className="input qty-big" type="number" inputMode="decimal" step="any" min={0} value={row.quantity ?? ''} onChange={f('quantity')} placeholder="0" />
              <div className="chips nowrap-chips">
                {UNITS.map((u) => (
                  <button type="button" key={u} className={`chip ${row.unit === u ? 'on' : ''}`} onClick={() => set('unit', u)}>
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label>
            <span>Dimensions</span>
            <input value={row.dimensions ?? ''} onChange={f('dimensions')} placeholder="e.g. 12x12 in. x 20 ft" />
          </label>

          <div className="two">
            <div>
              <div className="label">Condition</div>
              <div className="seg wide-seg">
                {CONDITIONS.map((c) => (
                  <button type="button" key={c} className={row.condition === c ? 'on' : ''} onClick={() => set('condition', row.condition === c ? '' : c)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="label">Status</div>
              <div className="seg wide-seg">
                {STATUSES.map(([v, l]) => (
                  <button type="button" key={v} className={(row.status || 'available') === v ? 'on' : ''} onClick={() => set('status', v)}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label>
            <span>Notes</span>
            <textarea value={row.notes ?? ''} onChange={f('notes')} rows={2} />
          </label>

          <details className="more" open={!!prev}>
            <summary>More</summary>
            <div className="form">
              <div className="two">
                <label>
                  <span>Logged by</span>
                  <input value={row.collected_by ?? ''} onChange={f('collected_by')} />
                </label>
                <label>
                  <span>Date</span>
                  <input type="date" value={row.collected_date ?? ''} onChange={f('collected_date')} />
                </label>
              </div>
              <label>
                <span>Est. mass (kg, total)</span>
                <input type="number" inputMode="decimal" step="any" value={row.mass_kg ?? ''} onChange={f('mass_kg')} />
              </label>
              <div className="two">
                <label>
                  <span>Via depot</span>
                  <select className="input" value={row.via_depot_id ?? ''} onChange={f('via_depot_id')}>
                    <option value="">—</option>
                    {depots.map((d) => (
                      <option key={d.source_id} value={d.source_id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Transport</span>
                  <select className="input" value={row.transport_mode ?? ''} onChange={f('transport_mode')}>
                    <option value="">—</option>
                    {Object.keys(TRANSPORT_FACTORS).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="three">
                <label>
                  <span>Cost / unit ($)</span>
                  <input type="number" inputMode="decimal" step="any" value={row.cost_per_unit ?? ''} onChange={f('cost_per_unit')} />
                </label>
                <label>
                  <span>New cost / unit ($)</span>
                  <input type="number" inputMode="decimal" step="any" value={row.new_cost_per_unit ?? ''} onChange={f('new_cost_per_unit')} />
                </label>
                <label>
                  <span>New CO₂e / unit (kg)</span>
                  <input type="number" inputMode="decimal" step="any" value={row.new_carbon_per_unit ?? ''} onChange={f('new_carbon_per_unit')} />
                </label>
              </div>
            </div>
          </details>

          {err && <div className="error">{err}</div>}
          <button type="submit" className="btn primary block">
            Save
          </button>
          {prev && (
            <button
              type="button"
              className="link left danger"
              onClick={() => {
                if (confirm(`Delete ${prev.material_id}?`)) {
                  deleteMaterial(prev.material_id);
                  go(`/inventory/s/${encodeURIComponent(code)}`);
                }
              }}
            >
              Delete material
            </button>
          )}
        </form>
      </main>
    </div>
  );
}
