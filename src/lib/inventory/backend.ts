import type { Row } from '../types';

/**
 * Where the shared Inventory lives. The Google Sheet backend implements
 * this today; a Supabase backend can implement the same four calls later
 * (see supabase/schema.sql) without touching the rest of the app.
 */
export interface InventoryBackend {
  readonly label: string;
  /** Every row of every table. */
  pull(): Promise<Rows>;
  /** Apply queued changes, in order. */
  push(ops: Op[]): Promise<void>;
  /** Store a photo and return a public URL for it. */
  uploadPhoto(blob: Blob, name: string): Promise<string>;
  /** A model the Revit add-in sent (see the models table): the IFC bytes. */
  downloadModel(fileId: string): Promise<ArrayBuffer>;
}

export type Table = 'sources' | 'contacts' | 'materials' | 'allocations' | 'models';
/** models is written only by the Revit add-in; the app reads it. */
export const TABLES: Table[] = ['sources', 'contacts', 'materials', 'allocations', 'models'];
export const KEY: Record<Table, string> = {
  sources: 'source_id',
  contacts: 'contact_id',
  materials: 'material_id',
  allocations: 'allocation_id',
  models: 'model_id',
};
export type Rows = Record<Table, Row[]>;
export const emptyRows = (): Rows => ({ sources: [], contacts: [], materials: [], allocations: [], models: [] });

export interface Op {
  op: 'upsert' | 'delete';
  table: Table;
  key: string;
  row?: Row;
  /** First save of a new record; used to catch two people picking the same ID offline. */
  create?: boolean;
}

/** Drop empty cells and make every value a string. */
export function cleanRow(r: Record<string, unknown>): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(r)) {
    if (v == null) continue;
    const s = String(v).trim();
    if (s) out[k] = s;
  }
  return out;
}
