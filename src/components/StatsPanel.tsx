import { useMemo } from 'react';
import type { Project } from '../lib/types';
import { fmt, totals } from '../lib/data';
import { sourceColor } from '../lib/store';
import { Icon, Stat } from './ui';

interface Props {
  project: Project;
  volumeShare: number | null;
  reusedElements: number;
  onClose: () => void;
}

export default function StatsPanel({ project, volumeShare, reusedElements, onClose }: Props) {
  const t = useMemo(() => totals(project), [project]);
  const maxDiv = Math.max(1, ...t.byDivision.map((d) => d.avoidedKg));
  const name = (id: string) => project.sources.find((s) => s.source_id === id)?.name ?? id;
  return (
    <aside className="stats-panel">
      <div className="info-head">
        <h3>Summary</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>
      {volumeShare != null && (
        <div className="hero">
          <b>{fmt.pct(volumeShare)}</b>
          <span>reused by volume · {reusedElements} elements</span>
        </div>
      )}
      <div className="eyebrow">Reclaimed mass by source</div>
      <div className="share" title="Share of reclaimed mass by source">
        {t.bySource.map((s) => (
          <div key={s.source_id} style={{ flex: s.massKg || 1, background: sourceColor(s.source_id) }} title={`${name(s.source_id)} · ${fmt.kg(s.massKg)}`} />
        ))}
      </div>
      <div className="stat-grid">
        <Stat label="CO₂e avoided" value={fmt.kg(t.avoidedKg)} />
        <Stat label="CO₂e transport" value={fmt.kg(t.transportKg)} />
        <Stat label="net CO₂e saved" value={fmt.kg(t.netKg)} big />
        <Stat label="cost saved" value={fmt.money(t.costSaved)} big />
        <Stat label="materials" value={String(t.materials)} />
        <Stat label="sources" value={String(t.sources)} />
        <Stat label="avg. distance" value={fmt.km(t.avgDistanceKm)} />
        <Stat label="reclaimed" value={fmt.kg(t.massKg)} />
      </div>
      <div className="eyebrow mt">CO₂e avoided by division</div>
      <div className="bars">
        {t.byDivision.map((d) => (
          <div key={d.code} className="bar-row">
            <span className="code">{d.code}</span>
            <span className="name">{d.name}</span>
            <span className="track">
              <span style={{ width: `${(d.avoidedKg / maxDiv) * 100}%` }} />
            </span>
            <span className="val">{fmt.kg(d.avoidedKg)}</span>
          </div>
        ))}
      </div>
    </aside>
  );
}
