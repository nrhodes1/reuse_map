import { useMemo, useState } from 'react';
import type { Tab } from './Sidebar';
import type { Project } from '../lib/types';
import { createProject, deleteProject, resetDemos, sourceColor } from '../lib/store';
import { materialState, useInventory } from '../lib/inventory/store';
import InventoryList, { installedSet } from './InventoryList';
import SourcesGrid from './SourcesGrid';
import { PickSource } from './InventoryBits';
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
  const [picking, setPicking] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  const all = useMemo(() => {
    let materials = 0, net = 0, saved = 0;
    const sources = new Set<string>();
    for (const p of projects) {
      const t = totals(p);
      materials += t.materials;
      net += t.netKg;
      saved += t.costSaved;
      p.materials.forEach((m) => sources.add(m.source_id));
    }
    return { materials, net, saved, sources: sources.size };
  }, [projects]);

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

  const invStats = useMemo(() => {
    const n = { available: 0, building: 0, reserved: 0 };
    for (const m of inv.materials) {
      const st = materialState(inv, m, installed);
      if (st.tone === 'in_building') n.building++;
      else if (st.left > 0) n.available++;
      else n.reserved++;
    }
    const stocked = new Set(inv.materials.filter((m) => materialState(inv, m, installed).left > 0).map((m) => m.source_id));
    return {
      ...n,
      sources: inv.sources.filter((s) => s.type !== 'depot').length,
      depots: inv.sources.filter((s) => s.type === 'depot').length,
      withStock: stocked.size,
      contacts: inv.contacts.length,
      materials: inv.materials.length,
    };
  }, [inv, installed]);

  return (
    <div className="portfolio">
      <header className="topbar side-hide">
        <div className="brand">Reuse Tool</div>
        <div className="seg">
          <button className={view === 'projects' ? 'on' : ''} onClick={() => go('/')}>
            Projects
          </button>
          <button className={view === 'inventory' ? 'on' : ''} onClick={() => go('/inventory')}>
            Inventory
          </button>
          <button className={view === 'sources' ? 'on' : ''} onClick={() => go('/sources')}>
            Sources
          </button>
        </div>
        <div className="spacer" />
        {/* top right is kept for the profile button */}
      </header>

      {view === 'sources' ? (
        <section className="hero-stats">
          <div><b>{invStats.sources}</b><span>Buildings</span></div>
          <div><b>{invStats.depots}</b><span>Depots</span></div>
          <div><b>{invStats.withStock}</b><span>With stock</span></div>
          <div><b>{invStats.contacts}</b><span>Contacts</span></div>
        </section>
      ) : view === 'inventory' ? (
        <section className="hero-stats">
          <div><b>{invStats.materials}</b><span>Materials</span></div>
          <div><b>{invStats.available}</b><span>Available</span></div>
          <div><b>{invStats.building}</b><span>In building</span></div>
          <div><b>{invStats.reserved}</b><span>Reserved</span></div>
        </section>
      ) : (
        <section className="hero-stats">
          <div><b>{projects.length}</b><span>Projects</span></div>
          <div><b>{all.materials}</b><span>Reused materials</span></div>
          <div><b>{all.sources}</b><span>Sources</span></div>
          <div><b>{fmt.kg(all.net)}</b><span>CO₂e saved</span></div>
          <div><b>{fmt.money(all.saved)}</b><span>Cost saved</span></div>
        </section>
      )}

      <div className="page-actions">
        {view === 'inventory' ? (
          <button className="btn primary" onClick={() => setPicking(true)} disabled={!inv.sources.some((s) => s.type !== 'depot')}>
            <Icon name="plus" /> Material
          </button>
        ) : view === 'sources' ? (
          <button className="btn primary" onClick={() => go('/inventory/new')}>
            <Icon name="plus" /> Source
          </button>
        ) : view === 'projects' ? (
          <button className="btn primary" onClick={() => setCreating(true)}>
            <Icon name="plus" /> Project
          </button>
        ) : null}
      </div>

      {view === 'inventory' ? (
        <InventoryList projects={projects} />
      ) : view === 'sources' ? (
        <SourcesGrid projects={projects} />
      ) : view === 'projects' ? (
        <section className="grid">
          {projects.map((p) => (
            <Card key={p.id} p={p} />
          ))}
          <button className="card new" onClick={() => setCreating(true)}>
            <Icon name="plus" size={28} />
          </button>
        </section>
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
      {picking && <PickSource onClose={() => setPicking(false)} />}
    </div>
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
          <h3>{p.name}</h3>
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
