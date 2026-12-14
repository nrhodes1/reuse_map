import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../lib/types';
import { loadIfc as parseIfc, matchModel, type LoadedModel } from '../lib/ifc';
import type { StyleSpec, Viewer } from '../lib/viewer';
import { loadIfc, saveIfc, sourceColor, updateProject } from '../lib/store';
import { fmt, metricsFor, totals } from '../lib/data';
import { division } from '../lib/config';
import { printPassport, printSummary } from '../lib/print';
import { go } from '../lib/nav';
import { downloadModel, latestModel, useInventory } from '../lib/inventory/store';
import Viewer3D from './Viewer3D';
import MapView, { type MapPoint, type MapRoute } from './MapView';
import InfoPanel from './InfoPanel';
import StatsPanel from './StatsPanel';
import SourceInfo from './SourceInfo';
import DataView from './DataView';
import ProjectDetails from './ProjectDetails';
import ImportDialog from './ImportDialog';
import { Dot, Icon, toast } from './ui';

type View = '3d' | 'split' | 'map' | 'data';

/** Revit models being downloaded, so a re-render doesn't fetch twice. */
const fetching = new Set<string>();

export default function ProjectView({ project, initialMaterial }: { project: Project; initialMaterial: string | null }) {
  const [model, setModel] = useState<LoadedModel | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [view, setView] = useState<View>(initialMaterial ? 'split' : '3d');
  const [sel, setSel] = useState<string | null>(initialMaterial);
  const [selEl, setSelEl] = useState<number | null>(null);
  const [selSrc, setSelSrc] = useState<string | null>(null);
  const [ghost, setGhost] = useState(true);
  const [cut, setCut] = useState<number | null>(null);
  const [storey, setStorey] = useState<string | null>(null);
  const [tool, setTool] = useState<'cut' | 'levels' | null>(null);
  const [hiddenSrc, setHiddenSrc] = useState<Set<string>>(new Set());
  const [div, setDiv] = useState<string | null>(null);
  const [stats, setStats] = useState(false); // phones only: summary sheet
  const [dockOpen, setDockOpen] = useState(() => localStorage.getItem('dock') !== 'closed');
  const openDock = () => {
    localStorage.setItem('dock', 'open');
    setDockOpen(true);
  };
  const toggleDock = () => {
    localStorage.setItem('dock', dockOpen ? 'closed' : 'open');
    setDockOpen(!dockOpen);
  };
  const [importing, setImporting] = useState(false);
  const [exportMenu, setExportMenu] = useState(false);
  const [legendOpen, setLegendOpen] = useState(() => !window.matchMedia('(max-width: 760px)').matches);
  const viewer = useRef<Viewer | null>(null);
  const onReady = useCallback((v: Viewer | null) => (viewer.current = v), []);

  // ---- load model ----------------------------------------------------------
  const modelKey = `${project.ifcName}|${project.ifcUrl}|${project.hasIfc}|${project.ifcAt}`;
  useEffect(() => {
    let dead = false;
    setModel(null);
    setLoadErr('');
    (async () => {
      const buf = await loadIfc(project);
      if (!buf || dead) return;
      setProgress(0);
      try {
        const m = await parseIfc(buf, (p) => !dead && setProgress(p));
        if (dead) return;
        setModel(m);
        if (!project.location && m.site) updateProject(project.id, { location: { ...m.site, label: '' } });
      } catch (e) {
        console.error(e);
        setLoadErr('Could not read this IFC file');
      } finally {
        if (!dead) setProgress(null);
      }
    })();
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelKey]);

  // ---- match model to database ------------------------------------------------
  // tags in the model are matched against the whole Inventory, not only what's reserved
  const inv = useInventory();

  // ---- Revit link: take the newest model the add-in sent, unless a manual import is newer
  const latest = latestModel(inv, project.id);
  useEffect(() => {
    if (!latest || project.revit?.model_id === latest.model_id) return;
    if ((project.ifcAt ?? 0) > Date.parse(latest.uploaded_at)) return;
    if (fetching.has(latest.model_id)) return;
    fetching.add(latest.model_id);
    toast(`Getting v${latest.version} from Revit…`);
    downloadModel(latest)
      .then((buf) =>
        saveIfc(project.id, `${latest.file_name || project.name}.ifc`, buf, {
          model_id: latest.model_id,
          version: latest.version,
          uploaded_at: latest.uploaded_at,
          uploaded_by: latest.uploaded_by,
          revit_file: latest.revit_file,
        }),
      )
      .then(() => toast(`Model updated from Revit · v${latest.version}`))
      .catch((e) => toast(`Couldn’t get the Revit model: ${e instanceof Error ? e.message : e}`, true))
      .finally(() => fetching.delete(latest.model_id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest?.model_id]);

  const idKey = inv.materials.map((m) => m.material_id).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allIds = useMemo(() => idKey.split('|').filter(Boolean), [idKey]);
  const matById = useMemo(() => new Map(project.materials.map((m) => [m.material_id, m])), [project.materials]);
  const match = useMemo(() => (model ? matchModel(model, allIds) : null), [model, allIds]);

  // remember what the model uses, so the project picks it up from the Inventory
  useEffect(() => {
    if (!match) return;
    const tagged = [...match.byMaterial.keys()].sort();
    if (tagged.join('|') !== (project.tagged ?? []).join('|')) updateProject(project.id, { tagged });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match]);

  const volume = useMemo(() => {
    if (!model || !match) return null;
    let all = 0, reused = 0;
    for (const e of model.elements.values()) {
      all += e.volume;
      if (match.byElement.has(e.id)) reused += e.volume;
    }
    return all ? reused / all : null;
  }, [model, match]);

  // report the match once per model/data change; cache stats + thumbnail for the portfolio
  const reported = useRef('');
  useEffect(() => {
    if (!model || !match) return;
    const key = `${modelKey}|${project.materials.length}`;
    if (reported.current === key) return;
    reported.current = key;
    const missing = project.materials.filter((m) => !match.byMaterial.has(m.material_id)).length;
    const parts = [`${match.byElement.size} elements tagged`];
    if (missing) parts.push(`${missing} records not in model`);
    if (match.unknownTags.length) parts.push(`${match.unknownTags.length} tags not in data`);
    if (project.materials.length) toast(parts.join(' · '));
    const t = setTimeout(() => {
      const patch: Partial<Project> = {
        modelStats: { elements: model.elements.size, reusedElements: match.byElement.size, volumeShare: volume ?? 0 },
      };
      if ((!project.thumb || project.thumb.startsWith('data:')) && viewer.current) {
        viewer.current.fit();
        patch.thumb = viewer.current.snapshot(800, 500);
      }
      updateProject(project.id, patch);
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, match]);

  // ---- filters + style -------------------------------------------------------
  const visibleMat = useCallback(
    (id: string) => {
      const m = matById.get(id);
      if (!m) return false;
      if (hiddenSrc.has(m.source_id)) return false;
      if (div && division(m.masterformat)?.code !== div) return false;
      return true;
    },
    [matById, hiddenSrc, div],
  );

  const style = useMemo<StyleSpec>(() => {
    const colorOf = (id: number) => {
      const ids = match?.byElement.get(id);
      const hit = ids?.find(visibleMat);
      return hit ? sourceColor(matById.get(hit)!.source_id) : null;
    };
    const focus = sel && match ? new Set(match.byMaterial.get(sel) ?? []) : null;
    const hidden = new Set<number>();
    if (storey && model) for (const e of model.elements.values()) if (e.storey !== storey) hidden.add(e.id);
    return { colorOf, focus, ghost, hidden };
  }, [match, visibleMat, matById, sel, ghost, storey, model]);

  // ---- selection ------------------------------------------------------------------
  const select = useCallback(
    (id: string | null, opts: { frame?: boolean } = {}) => {
      setSel(id);
      setSelEl(null);
      setSelSrc(null);
      if (id && opts.frame !== false && match) viewer.current?.fit(match.byMaterial.get(id), true);
    },
    [match],
  );

  const onPick = useCallback(
    (id: number | null) => {
      setSelSrc(null);
      if (id == null) {
        setSel(null);
        setSelEl(null);
        return;
      }
      const ids = match?.byElement.get(id)?.filter(visibleMat);
      setSel(ids?.length ? (ids.includes(sel ?? '') ? sel : ids[0]) : null);
      setSelEl(id);
    },
    [match, visibleMat, sel],
  );

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) {
        setSel(null);
        setSelEl(null);
        setSelSrc(null);
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [importing]);

  // frame a material coming from a QR link once the model is in
  useEffect(() => {
    if (model && initialMaterial && match) setTimeout(() => viewer.current?.fit(match.byMaterial.get(initialMaterial), true), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  // anything selected anywhere (model, map, lists) opens a collapsed side panel
  useEffect(() => {
    if (sel || selEl != null || selSrc) {
      localStorage.setItem('dock', 'open');
      setDockOpen(true);
    }
  }, [sel, selEl, selSrc]);

  // ---- map data -----------------------------------------------------------------------
  const { points, routes } = useMemo(() => {
    const points: MapPoint[] = [];
    const routes: MapRoute[] = [];
    if (project.location) points.push({ key: 'project', name: project.name, kind: 'project', ...project.location });
    const used = new Set(project.materials.flatMap((m) => [m.source_id, m.via_depot_id]));
    for (const s of project.sources)
      if (used.has(s.source_id) && (s.lat || s.lng))
        points.push({ key: s.source_id, name: s.name, kind: s.type === 'depot' ? 'depot' : 'source', lat: s.lat, lng: s.lng, color: sourceColor(s.source_id) });
    for (const m of project.materials) {
      if (!visibleMat(m.material_id)) continue;
      const x = metricsFor(m, project);
      if (x.legs.length > 1) routes.push({ key: m.material_id, group: m.material_id, tags: [m.source_id, m.via_depot_id ?? ''].filter(Boolean), color: sourceColor(m.source_id), coords: x.legs });
    }
    return { points, routes };
  }, [project, visibleMat]);

  const activePoints = useMemo(() => {
    if (selSrc) return [selSrc];
    const m = sel ? matById.get(sel) : null;
    return m ? [m.source_id, m.via_depot_id ?? ''] : null;
  }, [sel, selSrc, matById]);

  const t = useMemo(() => totals(project), [project]);
  const sourcesUsed = useMemo(() => {
    const counts = new Map<string, number>();
    project.materials.forEach((m) => counts.set(m.source_id, (counts.get(m.source_id) ?? 0) + 1));
    return [...counts.keys()].map((id) => project.sources.find((s) => s.source_id === id) ?? { source_id: id, name: id });
  }, [project]);
  const divisions = useMemo(
    () => [...new Map(project.materials.map((m) => division(m.masterformat)).filter(Boolean).map((d) => [d!.code, d!])).values()].sort((a, b) => a.code.localeCompare(b.code)),
    [project.materials],
  );

  // ---- exports ----------------------------------------------------------------------
  const passport = () => {
    const m = sel ? matById.get(sel) : null;
    if (!m) return;
    const ids = match?.byMaterial.get(m.material_id) ?? [];
    const shot = viewer.current && ids.length ? viewer.current.snapshotOf(ids) : '';
    printPassport(project, m, shot);
  };
  const summary = () => {
    setExportMenu(false);
    const shot = viewer.current ? viewer.current.snapshot(1600, 1100) : '';
    printSummary(project, shot, volume ?? undefined);
  };

  const showMap = () => {
    if (view === '3d') setView('split');
  };

  const selMaterial = sel ? matById.get(sel) ?? null : null;
  const selElement = selEl != null ? model?.elements.get(selEl) ?? null : null;
  const siblings = selEl != null ? (match?.byElement.get(selEl) ?? []).filter(visibleMat) : [];
  const empty = !project.ifcUrl && !project.hasIfc && !project.materials.length;
  const show3d = view === '3d' || view === 'split';
  const showMapPane = view === 'map' || view === 'split';

  return (
    <div className="project">
      <header className="topbar">
        <button className="icon-btn" onClick={() => go('/')} aria-label="Projects">
          <Icon name="back" />
        </button>
        <ProjectDetails project={project} />
        <div className="seg view-seg">
          {(['3d', 'split', 'map', 'data'] as View[]).map((v) => (
            <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
              {{ '3d': '3D', split: 'Split', map: 'Map', data: 'Data' }[v]}
            </button>
          ))}
        </div>
        <div className="spacer" />
        <button className="btn" onClick={() => setImporting(true)}>
          <Icon name="download" size={16} /> <span className="lbl">Import</span>
        </button>
        <div className="menu-wrap">
          <button className="btn" onClick={() => setExportMenu(!exportMenu)} disabled={!project.materials.length}>
            <Icon name="upload" size={16} /> <span className="lbl">Export</span>
          </button>
          {exportMenu && (
            <div className="menu right" onMouseLeave={() => setExportMenu(false)}>
              <button onClick={summary}>Summary sheet</button>
              <button
                disabled={!sel}
                onClick={() => {
                  setExportMenu(false);
                  passport();
                }}
              >
                Passport {sel ? `· ${sel}` : '(select a material)'}
              </button>
            </div>
          )}
        </div>
        {progress != null && (
          <div className="progress">
            <span style={{ width: `${Math.max(progress, 0.03) * 100}%` }} />
          </div>
        )}
      </header>

      {empty ? (
        <div className="empty-state">
          <button className="drop big" onClick={() => setImporting(true)}>
            <Icon name="download" size={32} />
            <b>Import model + data</b>
            <span className="muted">.ifc · .csv · Google Sheet</span>
          </button>
        </div>
      ) : (
        <main className={`stage view-${view}`}>
          <section className="pane pane-3d" hidden={!show3d}>
            <Viewer3D model={model} style={style} cut={cut} onPick={onPick} onReady={onReady} />
            {!model && progress == null && (
              <div className="pane-empty">
                {loadErr || (
                  <button className="btn" onClick={() => setImporting(true)}>
                    <Icon name="download" size={16} /> Add model
                  </button>
                )}
              </div>
            )}

            <div className="tools">
              <button className="tool" aria-label="Fit to view" data-tip="Fit to view" onClick={() => viewer.current?.fit(undefined, true)}>
                <Icon name="fit" />
              </button>
              <button className={`tool ${ghost ? 'on' : ''}`} aria-label="Ghost other elements" data-tip="Ghost other elements" onClick={() => setGhost(!ghost)}>
                <Icon name="ghost" />
              </button>
              <button
                className={`tool ${cut != null ? 'on' : ''}`}
                aria-label="Section cut"
                data-tip="Section cut"
                onClick={() => {
                  if (tool === 'cut') {
                    setTool(null);
                    setCut(null);
                  } else {
                    setTool('cut');
                    setCut(cut ?? 0.45);
                  }
                }}
              >
                <Icon name="cut" />
              </button>
              <button className={`tool ${storey ? 'on' : ''}`} aria-label="Levels" data-tip="Levels" onClick={() => setTool(tool === 'levels' ? null : 'levels')}>
                <Icon name="levels" />
              </button>
              <button className={`tool mobile-only ${stats ? 'on' : ''}`} aria-label="Summary" data-tip="Summary" onClick={() => setStats(!stats)}>
                <Icon name="stats" />
              </button>
              {tool === 'cut' && cut != null && (
                <div className="pop cut-pop">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.005}
                    value={cut}
                    onChange={(e) => setCut(+e.target.value)}
                    aria-label="Cut height"
                  />
                </div>
              )}
              {tool === 'levels' && model && (
                <div className="pop levels-pop">
                  <button className={!storey ? 'on' : ''} onClick={() => setStorey(null)}>
                    All
                  </button>
                  {[...model.storeys].reverse().map((s) => (
                    <button key={s.name} className={storey === s.name ? 'on' : ''} onClick={() => setStorey(storey === s.name ? null : s.name)}>
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className={`legend ${legendOpen ? '' : 'closed'}`}>
              <button className="legend-toggle" onClick={() => setLegendOpen(!legendOpen)} aria-label="Sources">
                <span className="legend-label">Sources</span>
                {sourcesUsed.map((s) => (
                  <Dot key={s.source_id} color={hiddenSrc.has(s.source_id) ? '#ddd' : sourceColor(s.source_id)} size={9} />
                ))}
                <Icon name={legendOpen ? 'close' : 'filter'} size={14} />
              </button>
              {legendOpen && divisions.length > 1 && (
                <select value={div ?? ''} onChange={(e) => setDiv(e.target.value || null)} aria-label="MasterFormat division">
                  <option value="">All divisions</option>
                  {divisions.map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.code} {d.name}
                    </option>
                  ))}
                </select>
              )}
              {legendOpen && sourcesUsed.map((s) => {
                const off = hiddenSrc.has(s.source_id);
                return (
                  <button
                    key={s.source_id}
                    className={`legend-row ${off ? 'off' : ''}`}
                    onClick={() => {
                      const n = new Set(hiddenSrc);
                      if (off) n.delete(s.source_id);
                      else n.add(s.source_id);
                      setHiddenSrc(n);
                    }}
                    onDoubleClick={() => setHiddenSrc(new Set(sourcesUsed.map((x) => x.source_id).filter((x) => x !== s.source_id)))}
                    title="Click to toggle · double-click to isolate"
                  >
                    <Dot color={sourceColor(s.source_id)} />
                    {s.name}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="pane pane-map" hidden={!showMapPane}>
            {view === 'map' && (
              <div className="sourcing">
                <div className="sourcing-totals">
                  <div><b>{fmt.km(t.avgDistanceKm)}</b><span>avg. distance</span></div>
                  <div><b>{fmt.kg(t.transportKg)}</b><span>CO₂e transport</span></div>
                  <div><b>{fmt.kg(t.netKg)}</b><span>net CO₂e saved</span></div>
                </div>
                <div className="sourcing-list">
                  {[...project.materials]
                    .filter((m) => visibleMat(m.material_id))
                    .map((m) => ({ m, x: metricsFor(m, project) }))
                    .sort((a, b) => b.x.distanceKm - a.x.distanceKm)
                    .map(({ m, x }) => (
                      <button key={m.material_id} className={`src-row ${sel === m.material_id ? 'sel' : ''}`} onClick={() => select(sel === m.material_id ? null : m.material_id, { frame: false })}>
                        <Dot color={sourceColor(m.source_id)} />
                        <span className="grow">
                          <b>{m.name}</b>
                          <span className="muted">
                            {m.material_id} · {m.transport_mode ?? '—'}
                            {m.via_depot_id ? ' · via depot' : ''}
                          </span>
                        </span>
                        <span className="nums">
                          <b>{fmt.km(x.distanceKm)}</b>
                          <span className="muted">{fmt.kg(x.transportKg)}</span>
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            )}
            {showMapPane && (
              <MapView
                points={points}
                routes={routes}
                active={sel ?? selSrc}
                activePoints={activePoints}
                fitKey={`${project.id}-${view}-${points.length}`}
                focus={selMaterial ? metricsFor(selMaterial, project).legs : null}
                onPoint={(p) => {
                  if (p.kind === 'project') return;
                  select(null);
                  setSelSrc(p.key);
                }}
                onRoute={(g) => select(g)}
              />
            )}
          </section>

          {view === 'data' && (
            <section className="pane pane-data">
              <DataView
                project={project}
                selected={sel}
                inModel={match ? new Set(match.byMaterial.keys()) : null}
                onSelect={(id) => {
                  select(id, { frame: false });
                  openDock();
                }}
                selectedSource={selSrc}
                onSelectSource={(id) => {
                  select(null);
                  setSelSrc(id);
                  openDock();
                }}
              />
            </section>
          )}

          <aside className={`dock${dockOpen ? '' : ' closed'}${selMaterial || selElement || selSrc ? ' has-sel' : ''}${stats ? ' summary-open' : ''}`}>
            <button className="dock-handle" onClick={toggleDock} aria-label={dockOpen ? 'Collapse panel' : 'Expand panel'} data-tip={dockOpen ? 'Collapse panel' : 'Expand panel'}>
              <Icon name="chevron" size={14} />
              {!dockOpen && selMaterial && <Dot color={sourceColor(selMaterial.source_id)} size={8} />}
            </button>
            <div className="dock-body">
          {selMaterial || selElement ? (
            <InfoPanel
              project={project}
              material={selMaterial}
              element={selElement}
              siblings={siblings}
              onSelect={(id) => {
                setSel(id);
                if (!siblings.includes(id)) select(id);
              }}
              onClose={() => {
                setSel(null);
                setSelEl(null);
              }}
              onShowMap={showMap}
              onPassport={passport}
            />
          ) : selSrc ? (
            <SourceInfo project={project} id={selSrc} onSelect={(id) => select(id, { frame: false })} onClose={() => setSelSrc(null)} />
          ) : (
            <StatsPanel project={project} volumeShare={volume} reusedElements={match?.byElement.size ?? 0} onClose={() => setStats(false)} />
          )}
            </div>
          </aside>
        </main>
      )}

      {importing && <ImportDialog project={project} onClose={() => setImporting(false)} />}
    </div>
  );
}
