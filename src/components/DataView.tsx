import { useMemo } from 'react';
import type { Project } from '../lib/types';
import { fmt, humanize, metricsFor } from '../lib/data';
import { sourceColor } from '../lib/store';
import { Dot } from './ui';
import { projectStatus } from '../lib/resolve';

interface Props {
  project: Project;
  selected: string | null;
  inModel: Set<string> | null;
  onSelect: (id: string) => void;
  selectedSource: string | null;
  onSelectSource: (id: string) => void;
}

const HIDE = new Set(['material_id', 'name', 'source_id', 'uid', 'photos', 'demo', 'created_at', 'updated_at', 'status']);

export default function DataView({ project, selected, inModel, onSelect, selectedSource, onSelectSource }: Props) {
  const cols = useMemo(() => {
    const keys: string[] = [];
    for (const m of project.materials) for (const k of Object.keys(m.raw)) if (!HIDE.has(k) && !keys.includes(k)) keys.push(k);
    return keys;
  }, [project.materials]);
  const scols = useMemo(() => {
    const keys: string[] = [];
    for (const s of project.sources) for (const k of Object.keys(s.raw)) if (!HIDE.has(k) && k !== 'source_id' && !keys.includes(k)) keys.push(k);
    keys.unshift('source_id', 'name');
    return [...new Set(keys)];
  }, [project.sources]);
  const srcName = (id?: string) => project.sources.find((s) => s.source_id === id)?.name ?? id ?? '';

  if (!project.materials.length) return <div className="empty">No data yet</div>;

  return (
    <div className="data">
      <h3 className="data-title">Materials</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Material</th>
              <th>Source</th>
              <th>Status</th>
              <th className="n">km</th>
              <th className="n">CO₂e transport</th>
              <th className="n">CO₂e avoided</th>
              <th className="n">Saved</th>
              {cols.map((c) => (
                <th key={c}>{humanize(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {project.materials.map((m) => {
              const x = metricsFor(m, project);
              const st = projectStatus(project, m, inModel);
              return (
                <tr key={m.material_id} className={selected === m.material_id ? 'sel' : ''} onClick={() => onSelect(m.material_id)}>
                  <td className="nowrap">
                    <Dot color={sourceColor(m.source_id)} /> <b>{m.material_id}</b>
                  </td>
                  <td className="nowrap">{m.name}</td>
                  <td className="nowrap">{srcName(m.source_id)}</td>
                  <td className="nowrap">
                    <span className={`pill tone-${st.tone}`}>
                      <i />
                      {st.label}
                    </span>
                  </td>
                  <td className="n">{Math.round(x.distanceKm)}</td>
                  <td className="n">{fmt.kg(x.transportKg)}</td>
                  <td className="n">{fmt.kg(x.avoidedKg)}</td>
                  <td className="n">{fmt.money(x.costSaved)}</td>
                  {cols.map((c) => (
                    <td key={c} className="nowrap">
                      {c === 'via_depot_id' ? srcName(m.raw[c]) : c === 'quantity' ? fmt.num(m.quantity) : c === 'mass_kg' ? fmt.num(Math.round(m.mass_kg)) : m.raw[c]}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="data-title">Sources</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {scols.map((c) => (
                <th key={c}>{c === 'source_id' ? 'Code' : c === 'name' ? 'Source' : humanize(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {project.sources.map((s) => (
              <tr key={s.source_id} className={selectedSource === s.source_id ? 'sel' : ''} onClick={() => onSelectSource(s.source_id)}>
                {scols.map((c, i) => (
                  <td key={c} className="nowrap">
                    {i === 0 && <Dot color={s.type === 'depot' ? '#111' : sourceColor(s.source_id)} />} {c === 'name' ? <b>{s.name}</b> : s.raw[c]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
