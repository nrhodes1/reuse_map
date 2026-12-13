export type Row = Record<string, string>;

export interface Source {
  source_id: string;
  name: string;
  type: 'building' | 'yard' | string;
  address?: string;
  lat: number;
  lng: number;
  raw: Row;
}

export interface Material {
  material_id: string;
  name: string;
  source_id: string;
  via_yard_id?: string;
  masterformat?: string;
  quantity: number;
  unit?: string;
  mass_kg: number;
  cost_per_unit: number;
  new_cost_per_unit: number;
  new_carbon_per_unit: number;
  transport_mode?: string;
  raw: Row;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  location?: LatLng & { label?: string };
  ifcName?: string;
  /** For bundled demo projects the model is fetched, not stored. */
  ifcUrl?: string;
  hasIfc?: boolean;
  sheetUrl?: string;
  sources: Source[];
  materials: Material[];
  thumb?: string;
  /** Cached counts from the last model load, for the portfolio. */
  modelStats?: { elements: number; reusedElements: number; volumeShare: number };
}

/** Metrics derived for one reused material within a project. */
export interface MaterialMetrics {
  distanceKm: number;
  transportKg: number;
  avoidedKg: number;
  costSaved: number;
  legs: LatLng[];
}
