import { get, set, del } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import type { ProjectRecord, Row } from './types';
import { loadColors, resetColors } from './colors';
import { normalizeRow } from './data';
import { emptyRows } from './inventory/backend';
import { dropProjectAllocations, initInventory, restoreDemo } from './inventory/store';

export { sourceColor } from './colors';

/**
 * Projects, stored in this browser (IndexedDB). Their materials live in the
 * shared Inventory (inventory/store.ts) and are joined in resolve.ts.
 */

let projects: ProjectRecord[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Bump when the bundled demo projects change, so stored copies are refreshed. */
const DEMO_VERSION = 3;

const DEMOS = [
  { id: 'demo-fern-hill', name: 'Fern Hill Hall', slug: 'fern-hill-hall', location: { lat: 42.3097, lng: -71.1151, label: 'Jamaica Plain, Boston, MA' } },
  { id: 'demo-ash-street', name: 'Ash Street Studio', slug: 'ash-street-studio', location: { lat: 42.377, lng: -71.1225, label: 'Cambridge, MA' } },
];

const base = import.meta.env.BASE_URL;

function seedDemos(): ProjectRecord[] {
  return DEMOS.map((d, i) => ({
    id: d.id,
    name: d.name,
    createdAt: Date.now() - i * 1000,
    location: d.location,
    ifcName: `${d.slug}.ifc`,
    ifcUrl: `${base}demo/${d.slug}.ifc`,
    thumb: `${base}demo/${d.slug}.png`,
  }));
}

/** Projects made before the Inventory carried their own sources and materials: move them over. */
function takeLegacy(list: (ProjectRecord & { sources?: { raw: Row }[]; materials?: { raw: Row; material_id: string; quantity: number }[] })[]) {
  const legacy = emptyRows();
  const out = list.map(({ sources, materials, ...p }) => {
    if (!p.id.startsWith('demo-')) {
      legacy.sources.push(...(sources ?? []).map((s) => normalizeRow(s.raw)));
      legacy.materials.push(...(materials ?? []).map((m) => normalizeRow(m.raw)));
      for (const m of materials ?? [])
        legacy.allocations.push({ allocation_id: `a-${p.id.slice(0, 8)}-${m.material_id}`, material_id: m.material_id, project_id: p.id, project_name: p.name, quantity: String(m.quantity) });
    }
    return p as ProjectRecord;
  });
  return { projects: out, legacy };
}

export async function init() {
  if (loaded) return;
  await loadColors();
  let stored = (await get<ProjectRecord[]>('projects')) ?? null;
  if (!stored) {
    stored = seedDemos();
    await set('demoVersion', DEMO_VERSION);
  } else if ((await get('demoVersion')) !== DEMO_VERSION) {
    // replace bundled demos in place; the user's own projects are untouched
    const fresh = new Map(seedDemos().map((p) => [p.id, p]));
    stored = stored.map((p) => fresh.get(p.id) ?? p);
    await resetColors();
    await set('demoVersion', DEMO_VERSION);
  }
  const { projects: clean, legacy } = takeLegacy(stored);
  projects = clean;
  await set('projects', projects);
  await initInventory(legacy);
  loaded = true;
  emit();
}

async function persist() {
  projects = [...projects];
  emit();
  await set('projects', projects);
}

export function useProjects() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => (loaded ? projects : null),
  );
}

export function getProject(id: string) {
  return projects.find((p) => p.id === id);
}

export async function createProject(name: string, location?: ProjectRecord['location']) {
  const p: ProjectRecord = { id: crypto.randomUUID(), name, createdAt: Date.now(), location };
  projects = [p, ...projects];
  await persist();
  return p;
}

export async function updateProject(id: string, patch: Partial<ProjectRecord>) {
  projects = projects.map((p) => (p.id === id ? { ...p, ...patch } : p));
  await persist();
}

export async function deleteProject(id: string) {
  projects = projects.filter((p) => p.id !== id);
  dropProjectAllocations(id);
  await del(`ifc:${id}`);
  await persist();
}

/** Store a project's model. `revit` says it came from the Revit add-in; a manual import clears it. */
export async function saveIfc(id: string, name: string, buf: ArrayBuffer, revit?: ProjectRecord['revit']) {
  await set(`ifc:${id}`, buf);
  await updateProject(id, { ifcName: name, ifcUrl: undefined, hasIfc: true, modelStats: undefined, tagged: undefined, ifcAt: Date.now(), revit });
}

export async function loadIfc(p: ProjectRecord): Promise<ArrayBuffer | null> {
  if (p.hasIfc) {
    const b = await get<ArrayBuffer>(`ifc:${p.id}`);
    if (b) return b;
  }
  if (p.ifcUrl) return fetch(p.ifcUrl).then((r) => r.arrayBuffer());
  return null;
}

export async function resetDemos() {
  projects = projects.filter((p) => !p.id.startsWith('demo-'));
  projects = [...seedDemos(), ...projects];
  await persist();
  await restoreDemo();
}
