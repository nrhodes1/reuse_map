import { lazy, Suspense, useEffect, useState } from 'react';
import { init, useProjects } from './lib/store';
import Portfolio from './components/Portfolio';
const ProjectView = lazy(() => import('./components/ProjectView'));
import { Toaster } from './components/ui';

function useHash() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const f = () => setHash(window.location.hash);
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return hash;
}


export default function App() {
  const hash = useHash();
  const projects = useProjects();
  useEffect(() => {
    init();
  }, []);

  if (!projects) return <div className="splash">Reuse Tool</div>;

  const m = hash.match(/^#\/p\/([^/]+)(?:\/m\/([^/?]+))?/);
  const project = m && projects.find((p) => p.id === m[1]);
  return (
    <>
      {project ? (
        <Suspense fallback={<div className="splash">{project.name}</div>}>
          <ProjectView key={project.id} project={project} initialMaterial={m[2] ? decodeURIComponent(m[2]) : null} />
        </Suspense>
      ) : (
        <Portfolio projects={projects} />
      )}
      <Toaster />
    </>
  );
}
