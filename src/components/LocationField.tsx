import { useState } from 'react';
import type { Project } from '../lib/types';

type Loc = Project['location'];

/** Address search (OpenStreetMap Nominatim) or "lat, lng" typed directly. */
export default function LocationField({ value, onChange }: { value: Loc; onChange: (l: Loc) => void }) {
  const [q, setQ] = useState(value?.label ?? '');
  const [results, setResults] = useState<{ label: string; lat: number; lng: number }[]>([]);
  const [busy, setBusy] = useState(false);

  const search = async () => {
    const ll = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (ll) {
      onChange({ lat: +ll[1], lng: +ll[2], label: q.trim() });
      setResults([]);
      return;
    }
    if (!q.trim()) return;
    setBusy(true);
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`);
      const j: { display_name: string; lat: string; lon: string }[] = await r.json();
      setResults(j.map((x) => ({ label: x.display_name, lat: +x.lat, lng: +x.lon })));
    } catch {
      setResults([]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <label>
      <span>Location</span>
      <div className="row gap">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (value) onChange(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              search();
            }
          }}
          placeholder="Address or lat, lng"
        />
        <button type="button" className="btn" onClick={search} disabled={busy}>
          {busy ? '…' : 'Find'}
        </button>
      </div>
      {value && <div className="hint ok">● {value.lat.toFixed(4)}, {value.lng.toFixed(4)}</div>}
      {results.length > 0 && (
        <div className="results">
          {results.map((r) => (
            <button
              type="button"
              key={r.label}
              onClick={() => {
                const short = r.label.split(',').slice(0, 3).join(',');
                onChange({ lat: r.lat, lng: r.lng, label: short });
                setQ(short);
                setResults([]);
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
    </label>
  );
}
