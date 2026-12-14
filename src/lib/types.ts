export type Row = Record<string, string>;

export interface Source {
  /** Short code, e.g. "CCM". Material IDs start with it. */
  source_id: string;
  name: string;
  type: 'building' | 'depot' | string;
  address?: string;
  lat: number;
  lng: number;
  raw: Row;
}

export interface Contact {
  contact_id: string;
  source_id: string;
  name: string;
  role?: string;
  organization?: string;
  phone?: string;
  email?: string;
  raw: Row;
}

export interface Material {
  material_id: string;
  name: string;
  source_id: string;
  via_depot_id?: string;
  masterformat?: string;
  quantity: number;
  unit?: string;
  mass_kg: number;
  cost_per_unit: number;
  new_cost_per_unit: number;
  new_carbon_per_unit: number;
  transport_mode?: string;
  /** Photo references: URLs, or local:<id> until uploaded. */
  photos: string[];
  raw: Row;
}

/** A quantity of one material family set aside for a project. */
export interface Allocation {
  allocation_id: string;
  material_id: string;
  project_id: string;
  project_name: string;
  quantity: number;
  raw: Row;
}

/** A model the Revit add-in sent for a project. */
export interface ModelVersion {
  model_id: string;
  project_id: string;
  version: number;
  file_id: string;
  file_name: string;
  size: number;
  tagged: number;
  uploaded_at: string;
  uploaded_by: string;
  revit_file: string;
}

export interface LatLng {
  lat: number;
  lng: number;
}

/** What's stored for a project. Its materials come from the Inventory. */
export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  location?: LatLng & { label?: string };
  ifcName?: string;
  /** For bundled demo projects the model is fetched, not stored. */
  ifcUrl?: string;
  hasIfc?: boolean;
  thumb?: string;
  /** Inventory IDs found in the model at its last load. */
  tagged?: string[];
  /** Design phase: PD, SD, DD, CD, CA or Done. */
  phase?: string;
  /** People on the project (free text until accounts arrive). */
  team?: TeamMember[];
  /** When the current model was set (import or Revit), ms since epoch. */
  ifcAt?: number;
  /** Set when the current model came from the Revit add-in. */
  revit?: { model_id: string; version: number; uploaded_at: string; uploaded_by?: string; revit_file?: string };
  /** Cached counts from the last model load, for the portfolio. */
  modelStats?: { elements: number; reusedElements: number; volumeShare: number };
}

export interface TeamMember {
  name: string;
  role?: string;
}

/** A project with its share of the Inventory resolved. */
export interface Project extends ProjectRecord {
  sources: Source[];
  materials: Material[];
}

/** Metrics derived for one reused material within a project. */
export interface MaterialMetrics {
  distanceKm: number;
  transportKg: number;
  avoidedKg: number;
  costSaved: number;
  legs: LatLng[];
}
