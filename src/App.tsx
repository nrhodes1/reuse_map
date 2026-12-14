import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { init, useProjects } from './lib/store';
import { useInventory } from './lib/inventory/store';
import { resolveProject } from './lib/resolve';
import Portfolio from './components/Portfolio';
import { SourcePage, MaterialPage } from './components/InventoryPages';
import SourceForm from './components/SourceForm';
import MaterialForm from './components/MaterialForm';
const ProjectView = lazy(() => import('./components/ProjectView'));
import { Toaster } from './components/ui';
import Sidebar from './components/Sidebar';

function useHash() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const f = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHash();
  const records = useProjects();
  const inv = useInventory();
  useEffect(() => {
    init();
  }, []);
  const projects = useMemo(() => records?.map((p) => resolveProject(p, inv)) ?? null, [records, inv]);

  if (!projects) return <div className="splash">Reuse Tool</div>;

  const path = hash.replace(/^#/, '').split('?')[0] || '/';
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  let page: React.ReactNode;

  if (parts[0] === 'p') {
    const project = projects.find((p) => p.id === parts[1]);
    page = project ? (
      <Suspense fallback={<div className="splash">{project.name}</div>}>
        <ProjectView key={project.id} project={project} initialMaterial={parts[2] === 'm' ? parts[3] : null} />
      </Suspense>
    ) : null;
  } else if (parts[0] === 'inventory' && parts[1] === 'new') {
    page = <SourceForm key="new" />;
  } else if (parts[0] === 'inventory' && parts[1] === 's' && parts[2]) {
    if (parts[3] === 'edit') page = <SourceForm key={`e-${parts[2]}`} code={parts[2]} />;
    else if (parts[3] === 'new') page = <MaterialForm key={`n-${parts[2]}`} sourceId={parts[2]} />;
    else page = <SourcePage code={parts[2]} projects={projects} />;
  } else if (parts[0] === 'inventory' && parts[1] === 'm' && parts[2]) {
    if (parts[3] === 'edit') page = <MaterialForm key={`e-${parts[2]}`} materialId={parts[2]} />;
    else page = <MaterialPage id={parts[2]} projects={projects} />;
  }

  const tab =
    parts[0] === 'map'
      ? 'map'
      : parts[0] === 'sources' || (parts[0] === 'inventory' && (parts[1] === 'new' || (parts[1] === 's' && parts[3] !== 'new')))
        ? 'sources'
        : parts[0] === 'inventory'
          ? 'inventory'
          : 'projects';
  // The 3D model wants the room: the sidebar shrinks to icons there.
  const inModel = parts[0] === 'p' && !!page;
  return (
    <div className={`shell${inModel ? ' shell-rail' : ''}`}>
      <Sidebar tab={tab} rail={inModel} />
      <div className="main">{page ?? <Portfolio projects={projects} tab={tab} />}</div>
      <Toaster />
    </div>
  );
}
