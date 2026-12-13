import { del, get, set } from 'idb-keyval';
import { PALETTE } from './config';

/** Source colours, assigned once and kept, so a source looks the same everywhere. */
let colorIdx: Record<string, number> = {};

export async function loadColors() {
  colorIdx = (await get('colors')) ?? {};
}

export function ensureColors(ids: string[]) {
  let next = Object.keys(colorIdx).length;
  let changed = false;
  for (const id of [...ids].sort())
    if (!(id in colorIdx)) {
      colorIdx[id] = next++;
      changed = true;
    }
  if (changed) set('colors', colorIdx);
}

export async function resetColors() {
  colorIdx = {};
  await del('colors');
}

export function sourceColor(sourceId: string | undefined): string {
  if (!sourceId || !(sourceId in colorIdx)) return '#999';
  return PALETTE[colorIdx[sourceId] % PALETTE.length];
}

export const DEPOT_COLOR = '#111';
