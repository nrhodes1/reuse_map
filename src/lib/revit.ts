import type { ProjectRecord } from './types';

/**
 * The code the Revit add-in asks for (Reuse Tool ▸ Link): which Sheet to send
 * models to, and which project they belong to. Plain base64url JSON with a
 * version prefix; it holds no secret beyond the Sheet's web app URL.
 */
export function revitLinkCode(url: string, p: Pick<ProjectRecord, 'id' | 'name'>) {
  const json = JSON.stringify({ u: url, p: p.id, n: p.name });
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
  return `RT1.${b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export const ADDIN_URL = 'https://github.com/nrhodes1/reuse_map/tree/main/revit';
