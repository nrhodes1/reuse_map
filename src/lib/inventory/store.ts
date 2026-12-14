import { del, get, set } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import type { Allocation, Contact, Material, ModelVersion, Row, Source } from '../types';
import { normalizeRow, parseCsv, splitPhotos, toAllocation, toContact, toMaterial, toSource } from '../data';
import { ensureColors } from '../colors';
import { INVENTORY_URL } from '../config';
import { toast } from '../../components/ui';
import { cleanRow, emptyRows, KEY, TABLES, type InventoryBackend, type Op, type Rows, type Table } from './backend';
import { sheetsBackend } from './sheets';
import { dropLocalPhoto, getLocalPhoto, isLocal } from './photos';
import { nextMaterialId, rid, suggestCode } from './ids';

/**
 * The shared Inventory: sources, their contacts, material families and the
 * quantities reserved for projects. Everything is saved on the device first
 * and queued; sync() sends the queue to the backend whenever it can, so
 * logging on site works without signal.
 */

export type SyncStatus = 'local' | 'syncing' | 'synced' | 'offline' | 'error';

interface State {
  rows: Rows;
  outbox: Op[];
  url: string | null;
  status: SyncStatus;
  error?: string;
  lastSync?: number;
}

export interface Inventory extends State {
  sources: Source[];
  contacts: Contact[];
  materials: Material[];
  allocations: Allocation[];
  models: ModelVersion[];
  source: Map<string, Source>;
  material: Map<string, Material>;
  pending: number;
}

/** Bump when the bundled demo inventory changes. */
const DEMO_VERSION = 1;
const DEMO = 'yes';

let state: State = { rows: emptyRows(), outbox: [], url: null, status: 'local' };
let snap: Inventory | null = null;
const listeners = new Set<() => void>();

function derive(s: State): Inventory {
  const byNewest = (a: Row, b: Row) => (b.created_at ?? '').localeCompare(a.created_at ?? '');
  const sources = [...s.rows.sources].sort(byNewest).map(toSource).filter((x) => x.source_id);
  const materials = s.rows.materials.map(toMaterial).filter((x) => x.material_id).sort((a, b) => a.material_id.localeCompare(b.material_id, undefined, { numeric: true }));
  ensureColors(sources.filter((x) => x.type !== 'depot').map((x) => x.source_id));
  return {
    ...s,
    sources,
    contacts: s.rows.contacts.map(toContact),
    materials,
    allocations: s.rows.allocations.map(toAllocation).filter((a) => a.material_id && a.quantity > 0),
    models: s.rows.models.map(toModel).filter((m) => m.project_id && m.file_id),
    source: new Map(sources.map((x) => [x.source_id, x])),
    material: new Map(materials.map((x) => [x.material_id, x])),
    pending: s.outbox.length,
  };
}

function commit(patch: Partial<State>, save = true) {
  state = { ...state, ...patch };
  snap = derive(state);
  listeners.forEach((l) => l());
  if (save) {
    set('inv:rows', state.rows);
    set('inv:outbox', state.outbox);
  }
}

export function useInventory(): Inventory {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => snap ?? (snap = derive(state)),
  );
}
export const inventory = () => snap ?? (snap = derive(state));

// ---- start-up ---------------------------------------------------------------------

let started = false;

export async function initInventory(legacy: Rows) {
  if (started) return;
  started = true;
  const url = localStorage.getItem('inventoryUrl') || INVENTORY_URL || null;
  state = {
    ...state,
    rows: { ...emptyRows(), ...(await get<Rows>('inv:rows')) },
    outbox: (await get<Op[]>('inv:outbox')) ?? [],
    url,
    status: url ? 'synced' : 'local',
  };
  if ((await get('inv:demoVersion')) !== DEMO_VERSION && !(await get('inv:noDemo'))) await seedDemo();
  commit({});
  for (const t of TABLES) for (const r of legacy[t]) if (!find(t, r[KEY[t]])) upsert(t, r);

  if (url) sync();
  window.addEventListener('online', () => sync());
  setInterval(() => document.visibilityState === 'visible' && sync(), 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sync());
}

async function seedDemo() {
  const base = import.meta.env.BASE_URL;
  const demo = emptyRows();
  await Promise.all(
    TABLES.map(async (t) => {
      const text = await fetch(`${base}demo/inventory.${t}.csv`).then((r) => r.text());
      demo[t] = parseCsv(text).map((r) => cleanRow({ ...normalizeRow(r), demo: DEMO }));
    }),
  );
  const rows = emptyRows();
  for (const t of TABLES) {
    const keys = new Set(demo[t].map((r) => r[KEY[t]]));
    rows[t] = [...state.rows[t].filter((r) => r.demo !== DEMO && !keys.has(r[KEY[t]])), ...demo[t]];
  }
  state = { ...state, rows };
  await set('inv:demoVersion', DEMO_VERSION);
}

export async function removeDemo() {
  const rows = emptyRows();
  for (const t of TABLES) rows[t] = state.rows[t].filter((r) => r.demo !== DEMO);
  await set('inv:noDemo', true);
  commit({ rows });
}

export async function restoreDemo() {
  await del('inv:noDemo');
  await seedDemo();
  commit({});
}

export const isDemo = (r?: Row) => r?.demo === DEMO;

// ---- edits ---------------------------------------------------------------------------

const find = (t: Table, key: string) => state.rows[t].find((r) => r[KEY[t]] === key);
export const rowOf = find;

function queue(outbox: Op[], op: Op): Op[] {
  const prev = outbox.find((o) => o.table === op.table && o.key === op.key);
  if (prev?.create && op.op === 'delete') return outbox.filter((o) => o !== prev); // never sent
  if (prev?.create) op = { ...op, create: true };
  return [...outbox.filter((o) => o !== prev), op];
}

export function upsert(table: Table, row: Row) {
  const key = row[KEY[table]];
  if (!key) throw new Error(`Missing ${KEY[table]}`);
  const prev = find(table, key);
  const now = new Date().toISOString();
  const next = cleanRow({
    ...row,
    uid: prev ? prev.uid : row.uid || rid(),
    created_at: prev?.created_at ?? row.created_at ?? now,
    updated_at: now,
  });
  const list = prev ? state.rows[table].map((r) => (r === prev ? next : r)) : [...state.rows[table], next];
  const outbox = isDemo(next) ? state.outbox : queue(state.outbox, { op: 'upsert', table, key, row: next, create: !prev });
  commit({ rows: { ...state.rows, [table]: list }, outbox });
  scheduleSync();
  return next;
}

export function remove(table: Table, key: string) {
  const prev = find(table, key);
  if (!prev) return;
  const outbox = isDemo(prev) ? state.outbox : queue(state.outbox, { op: 'delete', table, key });
  commit({ rows: { ...state.rows, [table]: state.rows[table].filter((r) => r !== prev) }, outbox });
  scheduleSync();
}

/** Save a source with its contacts; contacts left out of the list are removed. */
export function saveSource(row: Row, contacts: Row[]) {
  const s = upsert('sources', row);
  const keep = new Set<string>();
  for (const c of contacts) {
    if (!c.name?.trim() && !c.phone?.trim() && !c.email?.trim()) continue;
    const id = c.contact_id || `c-${rid()}`;
    keep.add(id);
    upsert('contacts', { ...c, contact_id: id, source_id: s.source_id, ...(isDemo(s) ? { demo: DEMO } : {}) });
  }
  for (const c of state.rows.contacts) if (c.source_id === s.source_id && !keep.has(c.contact_id)) remove('contacts', c.contact_id);
  return s;
}

export function deleteSource(code: string) {
  for (const m of state.rows.materials.filter((m) => m.source_id === code)) deleteMaterial(m.material_id);
  for (const c of state.rows.contacts.filter((c) => c.source_id === code)) remove('contacts', c.contact_id);
  remove('sources', code);
}

export function deleteMaterial(id: string) {
  for (const a of state.rows.allocations.filter((a) => a.material_id === id)) remove('allocations', a.allocation_id);
  remove('materials', id);
}

export function sourceCodes() {
  return new Set(state.rows.sources.map((s) => s.source_id));
}
export function newSourceCode(name: string) {
  return suggestCode(name, sourceCodes());
}
export function newMaterialId(code: string) {
  return nextMaterialId(code, state.rows.materials.map((m) => m.material_id));
}

/** Set how much of a material a project has; 0 removes the reservation. */
export function reserve(materialId: string, project: { id: string; name: string }, quantity: number) {
  const prev = state.rows.allocations.find((a) => a.material_id === materialId && a.project_id === project.id);
  if (quantity <= 0) {
    if (prev) remove('allocations', prev.allocation_id);
    return;
  }
  const m = find('materials', materialId);
  upsert('allocations', {
    ...(prev ?? {}),
    allocation_id: prev?.allocation_id ?? `a-${rid()}`,
    material_id: materialId,
    project_id: project.id,
    project_name: project.name,
    quantity: String(quantity),
    ...(isDemo(m) ? { demo: DEMO } : {}),
  });
}

export function dropProjectAllocations(projectId: string) {
  for (const a of state.rows.allocations.filter((a) => a.project_id === projectId)) remove('allocations', a.allocation_id);
}

// ---- connection -------------------------------------------------------------------------

const backend = (): InventoryBackend | null => (state.url ? sheetsBackend(state.url) : null);

/** The newest model the Revit add-in sent for a project. */
export function latestModel(inv: Inventory, projectId: string): ModelVersion | null {
  return inv.models.filter((m) => m.project_id === projectId).sort((a, b) => b.version - a.version)[0] ?? null;
}

export async function downloadModel(m: ModelVersion): Promise<ArrayBuffer> {
  const be = backend();
  if (!be) throw new Error('Inventory isn’t connected to a Sheet');
  return be.downloadModel(m.file_id);
}

function toModel(r: Row): ModelVersion {
  return {
    model_id: r.model_id ?? '',
    project_id: r.project_id ?? '',
    version: Number(r.version) || 0,
    file_id: r.file_id ?? '',
    file_name: r.file_name ?? '',
    size: Number(r.size) || 0,
    tagged: Number(r.tagged) || 0,
    uploaded_at: r.uploaded_at ?? '',
    uploaded_by: r.uploaded_by ?? '',
    revit_file: r.revit_file ?? '',
  };
}

/** Check a URL answers, then use it. Pending local changes are sent to it. */
export async function connect(url: string) {
  await sheetsBackend(url).pull();
  localStorage.setItem('inventoryUrl', url);
  commit({ url, status: 'synced', error: undefined }, false);
  await sync();
}

export function disconnect() {
  localStorage.removeItem('inventoryUrl');
  commit({ url: null, status: 'local', error: undefined }, false);
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function scheduleSync(ms = 1500) {
  clearTimeout(timer);
  if (state.url) timer = setTimeout(sync, ms);
}

let running: Promise<void> | null = null;
let again = false;

export function sync(): Promise<void> {
  if (!state.url) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = run().finally(() => {
    running = null;
    if (again) {
      again = false;
      scheduleSync(300);
    }
  });
  return running;
}

async function run() {
  const be = backend();
  if (!be) return;
  if (!navigator.onLine) return commit({ status: 'offline' }, false);
  commit({ status: 'syncing', error: undefined }, false);
  try {
    await uploadPhotos(be);
    const remote = await be.pull();
    resolveClashes(remote);
    const sending = state.outbox;
    if (sending.length) await be.push(sending.map(({ create: _c, ...o }) => o));
    const sent = new Set(sending);
    const outbox = state.outbox.filter((o) => !sent.has(o));
    let rows = remote;
    for (const op of [...sending, ...outbox]) rows = applyOp(rows, op);
    // keep demo rows on this device, unless the sheet has a record with the same key
    for (const t of TABLES) {
      const keys = new Set(rows[t].map((r) => r[KEY[t]]));
      rows[t] = [...rows[t], ...state.rows[t].filter((r) => isDemo(r) && !keys.has(r[KEY[t]]))];
    }
    commit({ rows, outbox, status: 'synced', lastSync: Date.now() });
  } catch (e) {
    console.warn('sync failed', e);
    commit({ status: navigator.onLine ? 'error' : 'offline', error: e instanceof Error ? e.message : String(e) }, false);
  }
}

function applyOp(rows: Rows, op: Op): Rows {
  const k = KEY[op.table];
  const list = rows[op.table].filter((r) => r[k] !== op.key);
  return { ...rows, [op.table]: op.op === 'upsert' && op.row ? [...list, op.row] : list };
}

async function uploadPhotos(be: InventoryBackend) {
  for (const t of ['sources', 'materials'] as const)
    for (const row of state.rows[t]) {
      const refs = splitPhotos(row.photos);
      if (isDemo(row) || !refs.some(isLocal)) continue;
      const out: string[] = [];
      for (const [i, ref] of refs.entries()) {
        if (!isLocal(ref)) {
          out.push(ref);
          continue;
        }
        const blob = await getLocalPhoto(ref);
        if (!blob) continue;
        out.push(await be.uploadPhoto(blob, `${row[KEY[t]]}-${Date.now()}-${i + 1}.jpg`));
      }
      const current = find(t, row[KEY[t]]);
      if (current) upsert(t, { ...current, photos: out.join(' ') });
      refs.filter(isLocal).forEach(dropLocalPhoto);
    }
}

/**
 * Two people logging offline can pick the same next ID. Whoever syncs second
 * gets their record renumbered and is told to relabel it.
 */
function resolveClashes(remote: Rows) {
  const clash = (t: Table, o: Op) => {
    if (!o.create || o.op !== 'upsert' || o.table !== t) return false;
    const r = remote[t].find((x) => x[KEY[t]] === o.key);
    return !!r && !!r.uid && r.uid !== o.row?.uid;
  };
  const norm = (v?: string) => (v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const o of state.outbox.filter((o) => clash('sources', o))) {
    const theirs = remote.sources.find((x) => x.source_id === o.key)!;
    if (norm(theirs.name) === norm(o.row?.name)) {
      // the same building, logged on two devices: keep theirs, add our materials to it
      state = { ...state, outbox: state.outbox.filter((x) => x !== o) };
      continue;
    }
    const taken = new Set([...remote.sources, ...state.rows.sources].map((s) => s.source_id));
    const code = suggestCode(o.key, taken);
    renameSource(o.key, code, remote);
    toast(`Source ${o.key} was taken: now ${code}. Relabel its materials.`, true);
  }
  for (const o of state.outbox.filter((o) => clash('materials', o))) {
    const code = o.row?.source_id ?? o.key.split('-')[0];
    const id = nextMaterialId(code, [...remote.materials, ...state.rows.materials].map((m) => m.material_id));
    renameMaterial(o.key, id);
    toast(`${o.key} was already used: relabel it ${id}`, true);
  }
}

function renameMaterial(from: string, to: string, sourceId?: string) {
  const row = find('materials', from);
  if (!row) return;
  const allocs = state.rows.allocations.filter((a) => a.material_id === from);
  remove('materials', from);
  upsert('materials', { ...row, material_id: to, ...(sourceId ? { source_id: sourceId } : {}) });
  for (const a of allocs) upsert('allocations', { ...a, material_id: to });
}

function renameSource(from: string, to: string, remote: Rows) {
  const row = find('sources', from);
  if (!row) return;
  remove('sources', from);
  upsert('sources', { ...row, source_id: to });
  for (const c of state.rows.contacts.filter((c) => c.source_id === from)) upsert('contacts', { ...c, source_id: to });
  for (const m of state.rows.materials.filter((m) => m.source_id === from && !remote.materials.some((r) => r.material_id === m.material_id && r.uid === m.uid))) {
    const id = nextMaterialId(to, [...remote.materials, ...state.rows.materials].map((x) => x.material_id));
    renameMaterial(m.material_id, id, to);
  }
}

// ---- reading helpers ---------------------------------------------------------------------

export function reservedOf(inv: Inventory, materialId: string, exceptProject?: string) {
  return inv.allocations.filter((a) => a.material_id === materialId && a.project_id !== exceptProject).reduce((s, a) => s + a.quantity, 0);
}

export type Tone = 'in_building' | 'available' | 'part' | 'reserved' | 'installed';

/** Where a material family stands, for the status pill. */
export function materialState(inv: Inventory, m: Material, installed: Set<string>) {
  const reserved = reservedOf(inv, m.material_id);
  const left = Math.max(0, m.quantity - reserved);
  let tone: Tone;
  if (installed.has(m.material_id)) tone = 'installed';
  else if (reserved > 0 && left <= 1e-9) tone = 'reserved';
  else if (reserved > 0) tone = 'part';
  else tone = m.raw.status === 'in_building' ? 'in_building' : 'available';
  const label = { in_building: 'In building', available: 'Available', part: 'Part reserved', reserved: 'Reserved', installed: 'Installed' }[tone];
  return { reserved, left, tone, label };
}
