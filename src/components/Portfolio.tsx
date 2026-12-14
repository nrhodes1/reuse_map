import { useMemo, useState } from 'react';
import type { Tab } from './Sidebar';
import type { Project } from '../lib/types';
import { createProject, deleteProject, resetDemos, sourceColor } from '../lib/store';
import { materialState, useInventory } from '../lib/inventory/store';
import InventoryList, { installedSet } from './InventoryList';
import SourcesGrid from './SourcesGrid';
import Toolbar, { Filter } from './Toolbar';
import { PHASES } from '../lib/config';
import { fmt, metricsFor, totals } from '../lib/data';
import { go } from '../lib/nav';
import { Dot, Icon, Modal } from './ui';
import MapView, { type MapPoint, type MapRoute } from './MapView';
import LocationField from './LocationField';

export default function Portfolio({ projects, tab }: { projects: Project[]; tab: Tab }) {
  const view = tab;
  const inv = useInventory();
  const installed = useMemo(() => installedSet(projects), [projects]);
  const [creating, setCreating] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  const { points, routes } = useMemo(() => {
    const points: MapPoint[] = [];
    const routes: MapRoute[] = [];
    const seen = new Set<string>();
    for (const p of projects) {
      if (p.location) points.push({ key: `p:${p.id}`, name: p.name, kind: 'project', ...p.location });
      const used = new Set(p.materials.flatMap((m) => [m.source_id, m.via_depot_id]));
      for (const s of p.sources)
        if (used.has(s.source_id) && !seen.has(s.source_id) && (s.lat || s.lng)) {
          seen.add(s.source_id);
          points.push({ key: s.source_id, name: s.name, kind: s.type === 'depot' ? 'depot' : 'source', lat: s.lat, lng: s.lng, color: sourceColor(s.source_id) });
        }
      for (const m of p.materials) {
        const x = metricsFor(m, p);
        if (x.legs.length > 1) routes.push({ key: `${p.id}:${m.material_id}`, group: m.source_id, color: sourceColor(m.source_id), coords: x.legs });
      }
    }
    // Inventory sources with material still available
    for (const s of inv.sources) {
      if (seen.has(s.source_id) || s.type === 'depot' || !(s.lat || s.lng)) continue;
      const stock = inv.materials.some((m) => m.source_id === s.source_id && materialState(inv, m, installed).left > 0);
      if (stock) points.push({ key: s.source_id, name: s.name, kind: 'stock', lat: s.lat, lng: s.lng, color: sourceColor(s.source_id) });
    }
    return { points, routes };
  }, [projects, inv, installed]);

  const activeInfo = useMemo(() => {
    if (!active) return null;
    const src = inv.source.get(active);
    const uses = projects
      .map((p) => ({ p, mats: p.materials.filter((m) => m.source_id === active || m.via_depot_id === active) }))
      .filter((u) => u.mats.length);
    const stock = inv.materials
      .filter((m) => m.source_id === active)
      .map((m) => ({ m, left: materialState(inv, m, installed).left }))
      .filter((x) => x.left > 0);
    return src ? { src, uses, stock } : null;
  }, [active, projects, inv, installed]);

  return (
    <div className="portfolio">
      <header className="topbar side-hide">
        <div className="brand">Reuse Tool</div>
        <div className="seg">
          <button className={view === 'projects' ? 'on' : ''} onClick={() => go('/')}>
            Projects
          </button>
          <button className={view === 'sources' ? 'on' : ''} onClick={() => go('/sources')}>
            Sources
          </button>
          <button className={view === 'inventory' ? 'on' : ''} onClick={() => go('/inventory')}>
            Inventory
          </button>
        </div>
        <div className="spacer" />
        {/* top right is kept for the profile button */}
      </header>

      {view === 'inventory' ? (
        <InventoryList projects={projects} />
      ) : view === 'sources' ? (
        <SourcesGrid projects={projects} />
      ) : view === 'projects' ? (
        <ProjectsGrid projects={projects} onNew={() => setCreating(true)} />
      ) : (
        <section className="portfolio-map">
          <MapView
            points={points}
            routes={routes}
            active={active}
            fitKey={`pf-${projects.length}`}
            onPoint={(pt) => (pt.kind === 'project' ? go(`/p/${pt.key.slice(2)}`) : setActive(active === pt.key ? null : pt.key))}
            onRoute={(g) => setActive(active === g ? null : g)}
          />
          {activeInfo && (
            <div className="float-card">
              <div className="card-bar" style={{ background: activeInfo.src.type === 'depot' ? '#111' : sourceColor(activeInfo.src.source_id) }} />
              <div className="row between">
                <div>
                  <div className="eyebrow">{activeInfo.src.type === 'depot' ? 'Depot' : 'Source'}</div>
                  <h3>{activeInfo.src.name}</h3>
                  <div className="muted">{activeInfo.src.address}</div>
                </div>
                <button className="icon-btn" onClick={() => setActive(null)} aria-label="Close">
                  <Icon name="close" />
                </button>
              </div>
              {activeInfo.uses.map(({ p, mats }) => (
                <button key={p.id} className="list-row" onClick={() => go(`/p/${p.id}`)}>
                  <span className="sq" />
                  <span className="grow">{p.name}</span>
                  <span className="muted">{mats.map((m) => m.material_id).join(', ')}</span>
                </button>
              ))}
              {activeInfo.stock.length > 0 && <div className="eyebrow mt">Available</div>}
              {activeInfo.stock.map(({ m, left }) => (
                <button key={m.material_id} className="list-row" onClick={() => go(`/inventory/m/${encodeURIComponent(m.material_id)}`)}>
                  <Dot color={sourceColor(m.source_id)} size={8} />
                  <span className="grow">
                    <b className="mono">{m.material_id}</b> {m.name}
                  </span>
                  <span className="muted nowrap">
                    {fmt.num(left)} {m.unit}
                  </span>
                </button>
              ))}
              <button className="btn mt" onClick={() => go(`/inventory/s/${encodeURIComponent(activeInfo.src.source_id)}`)}>
                Open source
              </button>
            </div>
          )}
        </section>
      )}

      {view === 'projects' && (
        <footer className="foot side-hide-full">
          <button className="link" onClick={() => confirm('Restore the demo projects and demo Inventory? Your own projects and records stay.') && resetDemos()}>
            Reset demo
          </button>
        </footer>
      )}

      {creating && <NewProject onClose={() => setCreating(false)} />}
    </div>
  );
}

function ProjectsGrid({ projects, onNew }: { projects: Project[]; onNew: () => void }) {
  const inv = useInventory();
  const [q, setQ] = useState('');
  const [src, setSrc] = useState('');
  const [model, setModel] = useState<'' | 'yes' | 'no'>('');
  const used = useMemo(() => {
    const ids = new Set(projects.flatMap((p) => p.materials.map((m) => m.source_id)));
    return inv.sources.filter((s) => ids.has(s.source_id));
  }, [projects, inv.sources]);
  const needle = q.trim().toLowerCase();
  const list = projects.filter((p) => {
    if (needle && !`${p.name} ${p.location?.label ?? ''} ${p.ifcName ?? ''}`.toLowerCase().includes(needle)) return false;
    if (src && !p.materials.some((m) => m.source_id === src)) return false;
    const has = !!(p.ifcUrl || p.hasIfc);
    if (model && (model === 'yes') !== has) return false;
    return true;
  });
  const filtered = !!(needle || src || model);
  return (
    <>
      <Toolbar add="Project" onAdd={onNew} q={q} setQ={setQ}>
        <Filter value={src} onChange={setSrc} label="Source" options={[['', 'Any source'], ...used.map((s): [string, string] => [s.source_id, s.name])]} />
        <Filter value={model} onChange={setModel} label="Model" options={[['', 'Any model'], ['yes', 'With model'], ['no', 'No model yet']]} />
      </Toolbar>
      <section className="grid">
        {list.map((p) => (
          <Card key={p.id} p={p} />
        ))}
        {!filtered && (
          <button className="card new" onClick={onNew}>
            <Icon name="plus" size={28} />
          </button>
        )}
      </section>
      {filtered && !list.length && <div className="empty">Nothing matches</div>}
    </>
  );
}

function Card({ p }: { p: Project }) {
  const t = useMemo(() => totals(p), [p]);
  const [menu, setMenu] = useState(false);
  const srcIds = [...new Set(p.materials.map((m) => m.source_id))];
  return (
    <div className="card" onClick={() => go(`/p/${p.id}`)}>
      <div className="thumb">
        {p.thumb ? <img src={p.thumb} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} /> : null}
        {!p.ifcUrl && !p.hasIfc && <span className="muted">No model yet</span>}
      </div>
      <div className="card-body">
        <div className="row between">
          <div className="row gap card-title">
            <h3>{p.name}</h3>
            {p.phase && <span className="pd-phase" title={PHASES.find(([k]) => k === p.phase)?.[1]}>{p.phase}</span>}
          </div>
          <button
            className="icon-btn sm"
            onClick={(e) => {
              e.stopPropagation();
              setMenu(!menu);
            }}
            aria-label="More"
          >
            <Icon name="more" />
          </button>
          {menu && (
            <div className="menu" onClick={(e) => e.stopPropagation()} onMouseLeave={() => setMenu(false)}>
              <button
                onClick={() => {
                  if (confirm(`Delete ${p.name}?`)) deleteProject(p.id);
                  setMenu(false);
                }}
              >
                Delete
              </button>
            </div>
          )}
        </div>
        <div className="muted">{p.location?.label ?? ' '}</div>
        <div className="row between mt">
          <div className="dots">
            {srcIds.map((s) => (
              <Dot key={s} color={sourceColor(s)} />
            ))}
          </div>
          <div className="card-stats">
            <span><b>{t.materials}</b> materials</span>
            <span><b>{fmt.kg(t.netKg)}</b> CO₂e</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function NewProject({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [loc, setLoc] = useState<Project['location']>();
  const submit = async () => {
    if (!name.trim()) return;
    const p = await createProject(name.trim(), loc);
    onClose();
    go(`/p/${p.id}`);
  };
  return (
    <Modal title="New project" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label>
          <span>Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" />
        </label>
        <LocationField value={loc} onChange={setLoc} />
        <div className="hint">Leave location empty to use the model's site location.</div>
        <div className="actions">
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            Create
          </button>
        </div>
      </form>
    </Modal>
  );
}
