import type { Material, Project, ProjectRecord } from './types';
import { reservedOf, type Inventory } from './inventory/store';

/**
 * A project's materials are the Inventory quantities reserved for it, plus
 * anything tagged in its model that hasn't been reserved (counted at what's
 * left of it, or all of it if nothing is left).
 */
export function resolveProject(p: ProjectRecord, inv: Inventory): Project {
  const qty = new Map<string, number>();
  for (const a of inv.allocations) if (a.project_id === p.id) qty.set(a.material_id, (qty.get(a.material_id) ?? 0) + a.quantity);
  for (const id of p.tagged ?? [])
    if (!qty.has(id)) {
      const m = inv.material.get(id);
      if (!m) continue;
      const left = m.quantity - reservedOf(inv, id, p.id);
      qty.set(id, left > 0 ? left : m.quantity);
    }
  const materials: Material[] = [];
  for (const [id, q] of qty) {
    const m = inv.material.get(id);
    if (!m) continue;
    const k = m.quantity ? q / m.quantity : 1;
    materials.push({ ...m, quantity: q, mass_kg: m.mass_kg * k });
  }
  materials.sort((a, b) => a.material_id.localeCompare(b.material_id, undefined, { numeric: true }));
  const used = new Set(materials.flatMap((m) => [m.source_id, m.via_depot_id ?? '']));
  return { ...p, materials, sources: inv.sources.filter((s) => used.has(s.source_id)) };
}

export type ProjectTone = 'in_building' | 'reserved' | 'installed';

/**
 * Where a material stands for this project: still in its source building,
 * reserved (taken out, waiting), or installed (tagged in this project's model).
 */
export function projectStatus(p: Project, m: Material, inModel?: Set<string> | null): { tone: ProjectTone; label: string } {
  const installed = inModel ? inModel.has(m.material_id) : (p.tagged ?? []).includes(m.material_id);
  if (installed) return { tone: 'installed', label: 'Installed' };
  if (m.raw.status === 'in_building') return { tone: 'in_building', label: 'In building' };
  return { tone: 'reserved', label: 'Reserved' };
}
