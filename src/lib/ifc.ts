import * as WebIFC from 'web-ifc';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface IfcMaterialRef {
  id: number;
  name: string;
  /** Value of a ReuseID-like property in the material's property sets. */
  tag?: string;
  thickness?: number;
}

export interface IfcElement {
  id: number;
  name: string;
  cls: string;
  storey?: string;
  parent?: number;
  materials: IfcMaterialRef[];
  /** Element-level ReuseID property, if any (fallback when materials carry no ID). */
  tag?: string;
  volume: number;
  hasGeometry: boolean;
}

export interface LoadedModel {
  elements: Map<number, IfcElement>;
  meshes: { id: number; geometry: THREE.BufferGeometry }[];
  storeys: { name: string; elevation: number }[];
  site?: { lat: number; lng: number };
}

let apiPromise: Promise<WebIFC.IfcAPI> | null = null;
function getApi() {
  apiPromise ??= (async () => {
    const api = new WebIFC.IfcAPI();
    api.SetWasmPath(`${import.meta.env.BASE_URL}wasm/`, true);
    await api.Init(undefined, true);
    return api;
  })();
  return apiPromise;
}

const val = (x: any) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
const ref = (x: any): number | undefined => (x && typeof x === 'object' ? x.value : undefined);
const refs = (x: any): number[] => (Array.isArray(x) ? x.map(ref).filter((v): v is number => v != null) : []);

const TAG_RE = /^(reuse.?id|reuseid|reuse.?tag|provenance.?id|material.?id)$/i;

function dmsToDeg(a: any): number | undefined {
  if (!Array.isArray(a) || !a.length) return undefined;
  const p = a.map((v: any) => Number(val(v)) || 0);
  const sign = p.some((v: number) => v < 0) ? -1 : 1;
  const [d, m = 0, s = 0, u = 0] = p.map(Math.abs);
  return sign * (d + m / 60 + (s + u / 1e6) / 3600);
}

export async function loadIfc(buf: ArrayBuffer, onProgress?: (p: number) => void): Promise<LoadedModel> {
  const api = await getApi();
  const modelID = api.OpenModel(new Uint8Array(buf), { COORDINATE_TO_ORIGIN: true });
  try {
    const line = (id: number) => api.GetLine(modelID, id, false);
    const ids = (type: number) => {
      const v = api.GetLineIDsWithType(modelID, type);
      const out: number[] = [];
      for (let i = 0; i < v.size(); i++) out.push(v.get(i));
      return out;
    };

    // ---- materials -------------------------------------------------------
    const matCache = new Map<number, IfcMaterialRef>();
    const matTags = new Map<number, string>();
    for (const id of ids(WebIFC.IFCMATERIALPROPERTIES)) {
      const mp = line(id);
      const mat = ref(mp.Material);
      for (const pid of refs(mp.Properties)) {
        const p = line(pid);
        if (TAG_RE.test(String(val(p.Name) ?? '')) && val(p.NominalValue)) matTags.set(mat!, String(val(p.NominalValue)));
      }
    }
    const material = (id: number): IfcMaterialRef => {
      let m = matCache.get(id);
      if (!m) {
        m = { id, name: String(val(line(id).Name) ?? 'Material'), tag: matTags.get(id) };
        matCache.set(id, m);
      }
      return m;
    };
    /** Resolve any IfcMaterialSelect into a flat list of materials. */
    const resolve = (id: number): IfcMaterialRef[] => {
      const l = line(id);
      switch (l.type) {
        case WebIFC.IFCMATERIAL:
          return [material(id)];
        case WebIFC.IFCMATERIALLAYERSETUSAGE:
          return resolve(ref(l.ForLayerSet)!);
        case WebIFC.IFCMATERIALLAYERSET:
          return refs(l.MaterialLayers).flatMap(resolve);
        case WebIFC.IFCMATERIALLAYER: {
          const mid = ref(l.Material);
          return mid ? [{ ...material(mid), thickness: Number(val(l.LayerThickness)) }] : [];
        }
        case WebIFC.IFCMATERIALPROFILESETUSAGE:
          return resolve(ref(l.ForProfileSet)!);
        case WebIFC.IFCMATERIALPROFILESET:
          return refs(l.MaterialProfiles).flatMap(resolve);
        case WebIFC.IFCMATERIALPROFILE:
          return ref(l.Material) ? [material(ref(l.Material)!)] : [];
        case WebIFC.IFCMATERIALCONSTITUENTSET:
          return refs(l.MaterialConstituents).flatMap(resolve);
        case WebIFC.IFCMATERIALCONSTITUENT:
          return ref(l.Material) ? [material(ref(l.Material)!)] : [];
        case WebIFC.IFCMATERIALLIST:
          return refs(l.Materials).flatMap(resolve);
        default:
          return [];
      }
    };
    const elMats = new Map<number, IfcMaterialRef[]>();
    for (const id of ids(WebIFC.IFCRELASSOCIATESMATERIAL)) {
      const r = line(id);
      const mats = resolve(ref(r.RelatingMaterial)!);
      for (const o of refs(r.RelatedObjects)) elMats.set(o, [...(elMats.get(o) ?? []), ...mats]);
    }
    // type-level materials (Revit sometimes associates materials with the type)
    for (const id of ids(WebIFC.IFCRELDEFINESBYTYPE)) {
      const r = line(id);
      const tm = elMats.get(ref(r.RelatingType)!);
      if (tm) for (const o of refs(r.RelatedObjects)) if (!elMats.has(o)) elMats.set(o, tm);
    }

    // element-level ReuseID properties
    const elTags = new Map<number, string>();
    for (const id of ids(WebIFC.IFCRELDEFINESBYPROPERTIES)) {
      const r = line(id);
      const pset = line(ref(r.RelatingPropertyDefinition)!);
      if (pset.type !== WebIFC.IFCPROPERTYSET) continue;
      for (const pid of refs(pset.HasProperties)) {
        const p = line(pid);
        if (TAG_RE.test(String(val(p.Name) ?? '')) && val(p.NominalValue))
          for (const o of refs(r.RelatedObjects)) elTags.set(o, String(val(p.NominalValue)));
      }
    }

    // ---- spatial structure ----------------------------------------------
    const storeyOf = new Map<number, string>();
    const storeys: LoadedModel['storeys'] = [];
    for (const id of ids(WebIFC.IFCBUILDINGSTOREY)) {
      const s = line(id);
      storeys.push({ name: String(val(s.Name) ?? `Level ${storeys.length + 1}`), elevation: Number(val(s.Elevation) ?? 0) });
    }
    storeys.sort((a, b) => a.elevation - b.elevation);
    for (const id of ids(WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE)) {
      const r = line(id);
      const s = line(ref(r.RelatingStructure)!);
      if (s.type !== WebIFC.IFCBUILDINGSTOREY) continue;
      for (const o of refs(r.RelatedElements)) storeyOf.set(o, String(val(s.Name)));
    }
    const parentOf = new Map<number, number>();
    for (const id of ids(WebIFC.IFCRELAGGREGATES)) {
      const r = line(id);
      for (const o of refs(r.RelatedObjects)) parentOf.set(o, ref(r.RelatingObject)!);
    }
    // openings filled by doors/windows aren't contained directly
    const storeyFor = (id: number): string | undefined => {
      let cur: number | undefined = id;
      for (let i = 0; cur != null && i < 8; i++) {
        if (storeyOf.has(cur)) return storeyOf.get(cur);
        cur = parentOf.get(cur);
      }
      return undefined;
    };

    let site: LoadedModel['site'];
    for (const id of ids(WebIFC.IFCSITE)) {
      const s = line(id);
      const lat = dmsToDeg(s.RefLatitude);
      const lng = dmsToDeg(s.RefLongitude);
      if (lat != null && lng != null && (lat || lng)) site = { lat, lng };
    }

    // ---- geometry ---------------------------------------------------------
    const elements = new Map<number, IfcElement>();
    const meshes: LoadedModel['meshes'] = [];
    const getEl = (id: number): IfcElement => {
      let e = elements.get(id);
      if (!e) {
        const l = line(id);
        e = {
          id,
          name: String(val(l.Name) ?? ''),
          cls: api.GetNameFromTypeCode(l.type),
          storey: storeyFor(id),
          parent: parentOf.get(id),
          materials: elMats.get(id) ?? [],
          tag: elTags.get(id),
          volume: 0,
          hasGeometry: false,
        };
        elements.set(id, e);
      }
      return e;
    };

    const m4 = new THREE.Matrix4();
    api.StreamAllMeshes(modelID, (mesh, index, total) => {
      const el = getEl(mesh.expressID);
      if (/IFCOPENINGELEMENT|IFCSPACE/.test(el.cls)) return;
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < mesh.geometries.size(); i++) {
        const pg = mesh.geometries.get(i);
        if (pg.color.w < 0.05) continue;
        const g = api.GetGeometry(modelID, pg.geometryExpressID);
        const v = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize());
        const idx = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
        const pos = new Float32Array(v.length / 2);
        const nor = new Float32Array(v.length / 2);
        for (let k = 0, j = 0; k < v.length; k += 6, j += 3) {
          pos[j] = v[k]; pos[j + 1] = v[k + 1]; pos[j + 2] = v[k + 2];
          nor[j] = v[k + 3]; nor[j + 1] = v[k + 4]; nor[j + 2] = v[k + 5];
        }
        const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        bg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        bg.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
        bg.applyMatrix4(m4.fromArray(pg.flatTransformation));
        parts.push(bg);
        g.delete();
      }
      if (!parts.length) return;
      const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts, false)!;
      parts.length > 1 && parts.forEach((p) => p.dispose());
      el.volume += volumeOf(geometry);
      el.hasGeometry = true;
      meshes.push({ id: mesh.expressID, geometry });
      onProgress?.((index + 1) / total);
    });

    return { elements, meshes, storeys, site };
  } finally {
    api.CloseModel(modelID);
  }
}

function volumeOf(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position');
  const ix = g.getIndex();
  if (!ix) return 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < ix.count; i += 3) {
    a.fromBufferAttribute(p, ix.getX(i));
    b.fromBufferAttribute(p, ix.getX(i + 1));
    c.fromBufferAttribute(p, ix.getX(i + 2));
    v += a.dot(b.cross(c)) / 6;
  }
  return Math.abs(v);
}

// ---- matching IFC materials to database records ----------------------------

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface Match {
  /** expressID -> reuse material IDs found on that element */
  byElement: Map<number, string[]>;
  /** reuse material ID -> expressIDs */
  byMaterial: Map<string, number[]>;
  /** IDs tagged in the model but missing from the database */
  unknownTags: string[];
}

export function matchModel(model: LoadedModel, materialIds: string[]): Match {
  const ids = [...materialIds].sort((a, b) => b.length - a.length);
  const lower = new Map(ids.map((i) => [i.toLowerCase(), i]));
  const res = ids.map((id) => [id, new RegExp(`(^|[^A-Za-z0-9])${esc(id)}($|[^A-Za-z0-9])`, 'i')] as const);
  const unknown = new Set<string>();
  const cache = new Map<number, string | null>();

  const idForMaterial = (m: IfcMaterialRef): string | null => {
    if (cache.has(m.id)) return cache.get(m.id)!;
    let hit: string | null = null;
    if (m.tag) {
      hit = lower.get(m.tag.trim().toLowerCase()) ?? null;
      if (!hit) unknown.add(m.tag.trim());
    }
    if (!hit) hit = res.find(([, re]) => re.test(m.name))?.[0] ?? null;
    cache.set(m.id, hit);
    return hit;
  };

  const byElement = new Map<number, string[]>();
  const byMaterial = new Map<string, number[]>();
  for (const el of model.elements.values()) {
    if (!el.hasGeometry) continue;
    let found = el.materials.map(idForMaterial).filter((x): x is string => !!x);
    if (!found.length && el.tag) {
      const hit = lower.get(el.tag.trim().toLowerCase());
      if (hit) found = [hit];
      else unknown.add(el.tag.trim());
    }
    found = [...new Set(found)];
    if (!found.length) continue;
    byElement.set(el.id, found);
    for (const f of found) byMaterial.set(f, [...(byMaterial.get(f) ?? []), el.id]);
  }
  return { byElement, byMaterial, unknownTags: [...unknown] };
}
