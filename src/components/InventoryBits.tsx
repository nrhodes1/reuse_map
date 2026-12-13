import { useRef, useState } from 'react';
import type { Contact, Material } from '../lib/types';
import { division } from '../lib/config';
import { fmt } from '../lib/data';
import { sourceColor } from '../lib/store';
import { materialState, useInventory, type Tone } from '../lib/inventory/store';
import { addPhoto, usePhoto } from '../lib/inventory/photos';
import { go } from '../lib/nav';
import { Dot, Icon, Modal } from './ui';
import ConnectDialog from './ConnectDialog';

export function StatusPill({ tone, label }: { tone: Tone; label: string }) {
  return (
    <span className={`pill tone-${tone}`}>
      <i />
      {label}
    </span>
  );
}

/** Photo, or a tile with the MasterFormat division when there isn't one. */
export function Thumb({ m, size = 52 }: { m: Material; size?: number }) {
  const url = usePhoto(m.photos[0]);
  const color = sourceColor(m.source_id);
  return (
    <span className="thumb-tile" style={{ width: size, height: size, ['--c' as string]: color }}>
      {url ? <img src={url} alt="" loading="lazy" /> : <b>{division(m.masterformat)?.code ?? '—'}</b>}
    </span>
  );
}

export function MaterialRow({ m, installed }: { m: Material; installed: Set<string> }) {
  const inv = useInventory();
  const st = materialState(inv, m, installed);
  const d = division(m.masterformat);
  return (
    <button className="inv-row" onClick={() => go(`/inventory/m/${encodeURIComponent(m.material_id)}`)}>
      <Thumb m={m} />
      <span className="grow">
        <span className="inv-row-title">
          <b className="mono">{m.material_id}</b> {m.name}
        </span>
        <span className="muted small">
          {[
            `${fmt.num(m.quantity)} ${m.unit ?? ''}`.trim(),
            st.tone === 'part' ? `${fmt.num(st.left)} left` : '',
            m.raw.condition,
            d?.name,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <StatusPill tone={st.tone} label={st.label} />
    </button>
  );
}

export function Photo({ src, onClick }: { src: string; onClick?: () => void }) {
  const url = usePhoto(src);
  return url ? <img src={url} alt="" loading="lazy" onClick={onClick} /> : <span className="photo-wait" />;
}

/** Add / remove photos. On phones the picker offers the camera. */
export function PhotoPicker({ value, onChange, big }: { value: string[]; onChange: (v: string[]) => void; big?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const refs = [];
    for (const f of Array.from(files)) refs.push(await addPhoto(f));
    setBusy(false);
    onChange([...value, ...refs]);
  };
  return (
    <div className={`photos-edit ${big && !value.length ? 'big' : ''}`}>
      {value.map((p) => (
        <span key={p} className="photo-cell">
          <Photo src={p} />
          <button type="button" className="x" onClick={() => onChange(value.filter((x) => x !== p))} aria-label="Remove photo">
            <Icon name="close" size={14} />
          </button>
        </span>
      ))}
      <button type="button" className="photo-add" onClick={() => input.current?.click()} disabled={busy}>
        <Icon name="camera" size={big && !value.length ? 30 : 22} />
        {big && !value.length && <span>{busy ? 'Adding…' : 'Add photos'}</span>}
      </button>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
    </div>
  );
}

export function ContactCard({ c }: { c: Contact }) {
  return (
    <div className="contact">
      <b>{c.name || c.organization}</b>
      <span className="muted small">{[c.role, c.name ? c.organization : ''].filter(Boolean).join(' · ')}</span>
      <span className="contact-links">
        {c.phone && (
          <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>
            <Icon name="phone" size={14} /> {c.phone}
          </a>
        )}
        {c.email && (
          <a href={`mailto:${c.email}`}>
            <Icon name="mail" size={14} /> {c.email}
          </a>
        )}
      </span>
    </div>
  );
}

export function SyncPill() {
  const inv = useInventory();
  const [open, setOpen] = useState(false);
  const text =
    inv.status === 'local'
      ? 'This device only'
      : inv.status === 'syncing'
        ? 'Syncing…'
        : inv.status === 'offline'
          ? `Offline${inv.pending ? ` · ${inv.pending} waiting` : ''}`
          : inv.status === 'error'
            ? 'Sync problem'
            : inv.pending
              ? `${inv.pending} waiting`
              : 'Synced';
  return (
    <>
      <button className={`sync sync-${inv.status}`} onClick={() => setOpen(true)} title={inv.error ?? 'Google Sheet'}>
        <i />
        {text}
      </button>
      {open && <ConnectDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** "+ Material" from the Inventory list: first choose where it's from. */
export function PickSource({ onClose }: { onClose: () => void }) {
  const inv = useInventory();
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const list = inv.sources.filter((s) => s.type !== 'depot' && (!needle || `${s.name} ${s.source_id} ${s.address ?? ''}`.toLowerCase().includes(needle)));
  return (
    <Modal title="Material from…" onClose={onClose}>
      {inv.sources.length > 6 && <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sources" />}
      <div className="pick-list">
        {list.map((s) => (
          <button key={s.source_id} className="pick-row" onClick={() => go(`/inventory/s/${encodeURIComponent(s.source_id)}/new`)}>
            <Dot color={sourceColor(s.source_id)} size={12} />
            <span className="grow">
              <b>{s.name}</b>
              <span className="muted small">{s.address}</span>
            </span>
            <span className="mono muted">{s.source_id}</span>
          </button>
        ))}
        {!list.length && <div className="muted small">No match</div>}
      </div>
      <button className="inv-add-inline" onClick={() => go('/inventory/new')}>
        <Icon name="plus" size={14} /> New source
      </button>
    </Modal>
  );
}
