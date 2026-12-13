import { useState } from 'react';
import type { Row } from '../lib/types';
import { splitPhotos } from '../lib/data';
import { deleteSource, isDemo, newSourceCode, rowOf, saveSource, sourceCodes, useInventory } from '../lib/inventory/store';
import { validCode } from '../lib/inventory/ids';
import { go } from '../lib/nav';
import { Icon, toast } from './ui';
import { PhotoPicker } from './InventoryBits';
import LocationField from './LocationField';

type Loc = { lat: number; lng: number; label?: string } | undefined;

export default function SourceForm({ code: editing }: { code?: string }) {
  const inv = useInventory();
  const prev = editing ? rowOf('sources', editing) : undefined;
  const [row, setRow] = useState<Row>(() => prev ?? { type: 'building' });
  const [code, setCode] = useState(prev?.source_id ?? '');
  const [codeTouched, setCodeTouched] = useState(!!prev);
  const [loc, setLoc] = useState<Loc>(prev?.lat ? { lat: +prev.lat, lng: +prev.lng, label: prev.address } : undefined);
  const [contacts, setContacts] = useState<Row[]>(() => (editing ? inv.rows.contacts.filter((c) => c.source_id === editing) : [{}]));
  const [locating, setLocating] = useState(false);
  const [err, setErr] = useState('');

  if (editing && !prev) return <div className="empty">Source not found</div>;

  const f = (k: string) => (e: { target: { value: string } }) => setRow((r) => ({ ...r, [k]: e.target.value }));
  const autoCode = !codeTouched && row.name ? newSourceCode(row.name) : code;
  const finalCode = codeTouched ? code : autoCode;
  const back = editing ? `/inventory/s/${encodeURIComponent(editing)}` : '/inventory';

  const here = () => {
    if (!navigator.geolocation) return toast('Location not available');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        const l = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) };
        let label = `${l.lat.toFixed(4)}, ${l.lng.toFixed(4)}`;
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=16&lat=${l.lat}&lon=${l.lng}`);
          const j = await r.json();
          const a = j.address ?? {};
          const street = [a.house_number, a.road].filter(Boolean).join(' ');
          const town = a.city || a.town || a.village || a.suburb || '';
          label = [street, town, a.state].filter(Boolean).join(', ') || label;
        } catch {
          /* offline: keep coordinates */
        }
        setLoc({ ...l, label });
        setRow((r) => ({ ...r, address: r.address || label }));
        setLocating(false);
      },
      () => {
        setLocating(false);
        toast('Could not get your location');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const save = () => {
    setErr('');
    if (!row.name?.trim()) return setErr('Add a name');
    const c = finalCode.trim().toUpperCase();
    if (!validCode(c)) return setErr('Code: 2–6 letters or numbers, starting with a letter');
    if (!editing && sourceCodes().has(c)) return setErr(`${c} is taken`);
    saveSource(
      {
        ...row,
        source_id: c,
        name: row.name.trim(),
        lat: loc ? String(loc.lat) : '',
        lng: loc ? String(loc.lng) : '',
        address: row.address || loc?.label || '',
      },
      contacts,
    );
    go(`/inventory/s/${encodeURIComponent(c)}`);
  };

  const setContact = (i: number, k: string, v: string) => setContacts((cs) => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)));

  return (
    <div className="inv-page">
      <header className="topbar">
        <button className="icon-btn" onClick={() => go(back)} aria-label="Cancel">
          <Icon name="close" />
        </button>
        <div className="title wide">{editing ? `Edit ${editing}` : 'New source'}</div>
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
          <div className="seg wide-seg">
            {[
              ['building', 'Building'],
              ['depot', 'Depot'],
            ].map(([v, l]) => (
              <button type="button" key={v} className={row.type === v ? 'on' : ''} onClick={() => setRow((r) => ({ ...r, type: v }))}>
                {l}
              </button>
            ))}
          </div>
          <label>
            <span>Name</span>
            <input value={row.name ?? ''} onChange={f('name')} placeholder={row.type === 'depot' ? 'Salvage depot name' : 'Building name'} autoFocus={!editing} />
          </label>
          <label>
            <span>Code</span>
            <input
              className="mono code-input"
              value={finalCode}
              disabled={!!editing}
              maxLength={6}
              onChange={(e) => {
                setCodeTouched(true);
                setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
              }}
              placeholder="ABC"
            />
            <span className="hint">{editing ? 'Codes don’t change once materials are labelled' : `Material IDs: ${finalCode || 'ABC'}-01, ${finalCode || 'ABC'}-02…`}</span>
          </label>

          <div className="row gap">
            <button type="button" className="btn" onClick={here} disabled={locating}>
              <Icon name="pin" size={16} /> {locating ? 'Locating…' : 'Use my location'}
            </button>
          </div>
          <LocationField value={loc} onChange={(l) => { setLoc(l); const label = l?.label; if (label) setRow((r) => ({ ...r, address: label })); }} />
          <label>
            <span>Address</span>
            <input value={row.address ?? ''} onChange={f('address')} placeholder="Street, town" />
          </label>
          <div className="two">
            <label>
              <span>Year built</span>
              <input value={row.year_built ?? ''} onChange={f('year_built')} inputMode="numeric" placeholder="1920" />
            </label>
            <label>
              <span>Removal date</span>
              <input value={row.removal_date ?? ''} onChange={f('removal_date')} placeholder="2026-06" />
            </label>
          </div>

          <div>
            <div className="label">Photos</div>
            <PhotoPicker value={splitPhotos(row.photos)} onChange={(p) => setRow((r) => ({ ...r, photos: p.join(' ') }))} />
          </div>

          <div>
            <div className="label">Contacts</div>
            <div className="contact-edit-list">
              {contacts.map((c, i) => (
                <div key={c.contact_id ?? i} className="contact-edit">
                  <input value={c.name ?? ''} onChange={(e) => setContact(i, 'name', e.target.value)} placeholder="Name" />
                  <input value={c.role ?? ''} onChange={(e) => setContact(i, 'role', e.target.value)} placeholder="Role" />
                  <input value={c.organization ?? ''} onChange={(e) => setContact(i, 'organization', e.target.value)} placeholder="Organization" />
                  <input value={c.phone ?? ''} onChange={(e) => setContact(i, 'phone', e.target.value)} placeholder="Phone" type="tel" />
                  <input value={c.email ?? ''} onChange={(e) => setContact(i, 'email', e.target.value)} placeholder="Email" type="email" />
                  <button type="button" className="icon-btn sm" onClick={() => setContacts((cs) => cs.filter((_, j) => j !== i))} aria-label="Remove contact">
                    <Icon name="close" size={14} />
                  </button>
                </div>
              ))}
            </div>
            <button type="button" className="inv-add-inline" onClick={() => setContacts((cs) => [...cs, {}])}>
              <Icon name="plus" size={14} /> Contact
            </button>
          </div>

          <label>
            <span>Notes</span>
            <textarea value={row.notes ?? ''} onChange={f('notes')} rows={3} />
          </label>
          {err && <div className="error">{err}</div>}
          <button type="submit" className="btn primary block">
            Save
          </button>
          {editing && (
            <button
              type="button"
              className="link left danger"
              onClick={() => {
                const n = inv.materials.filter((m) => m.source_id === editing).length;
                if (confirm(`Delete ${prev!.name}${n ? ` and its ${n} materials` : ''}?${isDemo(prev) ? '' : ' This removes them from the shared Inventory.'}`)) {
                  deleteSource(editing);
                  go('/inventory');
                }
              }}
            >
              Delete source
            </button>
          )}
        </form>
      </main>
    </div>
  );
}
