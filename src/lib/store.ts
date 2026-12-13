import { get, set, del } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import type { Project } from './types';
import { PALETTE } from './config';
import { parseDataFiles } from './data';

/**
 * Local, browser-only store (IndexedDB). A backend can replace this module
 * later without touching the UI: everything goes through these functions.
 */

let projects: Project[] = [];
let colorIdx: Record<string, number> = {};
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Bump when the bundled demo data changes, so stored copies are refreshed. */
const DEMO_VERSION = 2;

const DEMOS = [
  { id: 'demo-fern-hill', name: 'Fern Hill Hall', slug: 'fern-hill-hall', location: { lat: 42.3097, lng: -71.1151, label: 'Jamaica Plain, Boston, MA' } },
  { id: 'demo-ash-street', name: 'Ash Street Studio', slug: 'ash-street-studio', location: { lat: 42.377, lng: -71.1225, label: 'Cambridge, MA' } },
];

const base = import.meta.env.BASE_URL;

async function seedDemos(): Promise<Project[]> {
  const out: Project[] = [];
  for (const [i, d] of DEMOS.entries()) {
    const [s, m] = await Promise.all(
      ['sources', 'materials'].map((k) => fetch(`${base}demo/${d.slug}.${k}.csv`).then((r) => r.text())),
    );
    const data = parseDataFiles([s, m]);
    out.push({
      id: d.id,
      name: d.name,
      createdAt: Date.now() - i * 1000,
      location: d.location,
      ifcName: `${d.slug}.ifc`,
      ifcUrl: `${base}demo/${d.slug}.ifc`,
      thumb: `${base}demo/${d.slug}.png`,
      ...data,
    });
  }
  return out;
}

export async function init() {
  if (loaded) return;
  colorIdx = (await get('colors')) ?? {};
  let stored = (await get<Project[]>('projects')) ?? null;
  if (!stored) {
    stored = await seedDemos();
    await set('projects', stored);
    await set('demoVersion', DEMO_VERSION);
  } else if ((await get('demoVersion')) !== DEMO_VERSION) {
    // replace bundled demos in place; the user's own projects are untouched
    const fresh = new Map((await seedDemos()).map((p) => [p.id, p]));
    stored = stored.map((p) => fresh.get(p.id) ?? p);
    await set('projects', stored);
    await set('demoVersion', DEMO_VERSION);
  }
  projects = stored;
  assignColors();
  loaded = true;
  emit();
}

function assignColors() {
  let changed = false;
  let next = Object.keys(colorIdx).length;
  for (const p of projects)
    for (const s of [...p.sources].sort((a, b) => a.source_id.localeCompare(b.source_id))) {
      if (s.type === 'yard') continue;
      if (!(s.source_id in colorIdx)) {
        colorIdx[s.source_id] = next++;
        changed = true;
      }
    }
  if (changed) set('colors', colorIdx);
}

export function sourceColor(sourceId: string | undefined): string {
  if (!sourceId || !(sourceId in colorIdx)) return '#999';
  return PALETTE[colorIdx[sourceId] % PALETTE.length];
}

async function persist() {
  assignColors();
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

export async function createProject(name: string, location?: Project['location']) {
  const p: Project = { id: crypto.randomUUID(), name, createdAt: Date.now(), location, sources: [], materials: [] };
  projects = [p, ...projects];
  await persist();
  return p;
}

export async function updateProject(id: string, patch: Partial<Project>) {
  projects = projects.map((p) => (p.id === id ? { ...p, ...patch } : p));
  await persist();
}

export async function deleteProject(id: string) {
  projects = projects.filter((p) => p.id !== id);
  await del(`ifc:${id}`);
  await persist();
}

export async function saveIfc(id: string, name: string, buf: ArrayBuffer) {
  await set(`ifc:${id}`, buf);
  await updateProject(id, { ifcName: name, ifcUrl: undefined, hasIfc: true, modelStats: undefined });
}

export async function loadIfc(p: Project): Promise<ArrayBuffer | null> {
  if (p.hasIfc) {
    const b = await get<ArrayBuffer>(`ifc:${p.id}`);
    if (b) return b;
  }
  if (p.ifcUrl) return fetch(p.ifcUrl).then((r) => r.arrayBuffer());
  return null;
}

export async function resetDemos() {
  await del('projects');
  await del('colors');
  await del('demoVersion');
  loaded = false;
  colorIdx = {};
  await init();
}
