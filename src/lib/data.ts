import Papa from 'papaparse';
import type { LatLng, Material, MaterialMetrics, Project, Row, Source } from './types';
import { TRANSPORT_FACTORS, division } from './config';

const num = (v: string | undefined) => {
  if (v == null) return 0;
  const n = parseFloat(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const normKey = (k: string) => k.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export function parseCsv(text: string): Row[] {
  const res = Papa.parse<Row>(text.trim(), { header: true, skipEmptyLines: true, transformHeader: normKey });
  return res.data.filter((r) => Object.values(r).some((v) => String(v ?? '').trim()));
}

export function toSource(r: Row): Source {
  return {
    source_id: (r.source_id ?? '').trim(),
    name: r.name ?? r.source_name ?? '',
    type: (r.type ?? 'building').trim().toLowerCase(),
    address: r.address,
    lat: num(r.lat ?? r.latitude),
    lng: num(r.lng ?? r.lon ?? r.longitude),
    raw: r,
  };
}

export function toMaterial(r: Row): Material {
  return {
    material_id: (r.material_id ?? r.reuse_id ?? '').trim(),
    name: r.name ?? r.material_name ?? '',
    source_id: (r.source_id ?? '').trim(),
    via_yard_id: r.via_yard_id?.trim() || undefined,
    masterformat: r.masterformat,
    quantity: num(r.quantity),
    unit: r.unit,
    mass_kg: num(r.mass_kg),
    cost_per_unit: num(r.cost_per_unit),
    new_cost_per_unit: num(r.new_cost_per_unit),
    new_carbon_per_unit: num(r.new_carbon_per_unit),
    transport_mode: r.transport_mode?.trim().toLowerCase(),
    raw: r,
  };
}

export type SheetKind = 'sources' | 'materials' | 'unknown';
export function detectKind(rows: Row[]): SheetKind {
  const keys = new Set(Object.keys(rows[0] ?? {}));
  if (keys.has('material_id') || keys.has('reuse_id')) return 'materials';
  if (keys.has('source_id') && (keys.has('lat') || keys.has('latitude'))) return 'sources';
  return 'unknown';
}

export function parseDataFiles(texts: string[]): { sources: Source[]; materials: Material[] } {
  const sources: Source[] = [];
  const materials: Material[] = [];
  for (const t of texts) {
    const rows = parseCsv(t);
    const kind = detectKind(rows);
    if (kind === 'sources') sources.push(...rows.map(toSource));
    else if (kind === 'materials') materials.push(...rows.map(toMaterial));
  }
  return { sources: sources.filter((s) => s.source_id), materials: materials.filter((m) => m.material_id) };
}

/** Reads the "Sources" and "Materials" tabs of a Google Sheet shared as "anyone with the link". */
export async function fetchGoogleSheet(url: string) {
  const id = url.match(/\/d\/([a-zA-Z0-9_-]{20,})/)?.[1];
  if (!id) throw new Error('Not a Google Sheets link');
  const tab = async (name: string) => {
    const r = await fetch(
      `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(name)}`,
    );
    if (!r.ok) throw new Error(`Could not read the ${name} tab`);
    return r.text();
  };
  const [s, m] = await Promise.all([tab('Sources'), tab('Materials')]);
  return parseDataFiles([s, m]);
}

// ---- geography & metrics ------------------------------------------------

export function haversineKm(a: LatLng, b: LatLng) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function metricsFor(m: Material, project: Project): MaterialMetrics {
  const byId = new Map(project.sources.map((s) => [s.source_id, s]));
  const src = byId.get(m.source_id);
  const yard = m.via_yard_id ? byId.get(m.via_yard_id) : undefined;
  const legs: LatLng[] = [];
  if (src) legs.push(src);
  if (yard) legs.push(yard);
  if (project.location) legs.push(project.location);
  let distanceKm = 0;
  for (let i = 1; i < legs.length; i++) distanceKm += haversineKm(legs[i - 1], legs[i]);
  const factor = TRANSPORT_FACTORS[m.transport_mode ?? 'truck'] ?? TRANSPORT_FACTORS.truck;
  return {
    distanceKm,
    transportKg: distanceKm * (m.mass_kg / 1000) * factor,
    avoidedKg: m.new_carbon_per_unit * m.quantity,
    costSaved: (m.new_cost_per_unit - m.cost_per_unit) * m.quantity,
    legs,
  };
}

export interface ProjectTotals {
  materials: number;
  sources: number;
  distanceKm: number;
  avgDistanceKm: number;
  transportKg: number;
  avoidedKg: number;
  netKg: number;
  costSaved: number;
  massKg: number;
  byDivision: { code: string; name: string; count: number; avoidedKg: number }[];
  bySource: { source_id: string; massKg: number; count: number }[];
}

export function totals(project: Project, materials = project.materials): ProjectTotals {
  let distanceKm = 0, transportKg = 0, avoidedKg = 0, costSaved = 0, massKg = 0, massDist = 0;
  const divs = new Map<string, { code: string; name: string; count: number; avoidedKg: number }>();
  const srcs = new Map<string, { source_id: string; massKg: number; count: number }>();
  for (const m of materials) {
    const x = metricsFor(m, project);
    distanceKm += x.distanceKm;
    transportKg += x.transportKg;
    avoidedKg += x.avoidedKg;
    costSaved += x.costSaved;
    massKg += m.mass_kg;
    massDist += m.mass_kg * x.distanceKm;
    const d = division(m.masterformat) ?? { code: '—', name: 'Unclassified' };
    const e = divs.get(d.code) ?? { ...d, count: 0, avoidedKg: 0 };
    e.count++;
    e.avoidedKg += x.avoidedKg;
    divs.set(d.code, e);
    const s = srcs.get(m.source_id) ?? { source_id: m.source_id, massKg: 0, count: 0 };
    s.massKg += m.mass_kg;
    s.count++;
    srcs.set(m.source_id, s);
  }
  return {
    materials: materials.length,
    sources: new Set(materials.map((m) => m.source_id)).size,
    distanceKm,
    avgDistanceKm: massKg ? massDist / massKg : 0,
    transportKg,
    avoidedKg,
    netKg: avoidedKg - transportKg,
    costSaved,
    massKg,
    byDivision: [...divs.values()].sort((a, b) => a.code.localeCompare(b.code)),
    bySource: [...srcs.values()].sort((a, b) => b.massKg - a.massKg),
  };
}

// ---- formatting -------------------------------------------------------------

export const fmt = {
  kg(v: number) {
    const a = Math.abs(v);
    if (a >= 1000) return `${(v / 1000).toFixed(a >= 10000 ? 0 : 1)} t`;
    return `${Math.round(v)} kg`;
  },
  km(v: number) {
    return `${Math.round(v).toLocaleString()} km`;
  },
  money(v: number) {
    const a = Math.abs(v);
    const s = a >= 10000 ? `${Math.round(a / 1000)}k` : Math.round(a).toLocaleString();
    return `${v < 0 ? '−' : ''}$${s}`;
  },
  pct(v: number) {
    return `${Math.round(v * 100)}%`;
  },
  num(v: number) {
    return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  },
};

export const humanize = (k: string) =>
  k.replace(/_id$/, '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export const TEMPLATE_SOURCES =
  'source_id,name,type,address,lat,lng,year_built,contact,notes\nS01,Example Warehouse,building,"City, ST",45.5,-122.6,1920,,\nY01,Example Salvage Yard,yard,"City, ST",45.6,-122.7,,,\n';
export const TEMPLATE_MATERIALS =
  'material_id,name,source_id,via_yard_id,masterformat,quantity,unit,mass_kg,cost_per_unit,new_cost_per_unit,new_carbon_per_unit,transport_mode,collected_date,collected_by,condition,notes\nRU-001,Reclaimed Timber,S01,Y01,06 13 00,5,m³,2600,1300,1650,150,truck,2025-01-01,,,\n';
