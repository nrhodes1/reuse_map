import { cleanRow, emptyRows, TABLES, type InventoryBackend, type Op, type Rows } from './backend';

/**
 * Google Sheet backend, through the Apps Script web app in apps-script/Code.gs.
 * Requests are "simple" (GET, or POST with a text body), so no CORS preflight.
 */
export function sheetsBackend(url: string): InventoryBackend {
  const call = async (body?: unknown) => {
    let r: Response;
    try {
      r = await fetch(url, body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
    } catch {
      throw new Error('Could not reach the Sheet');
    }
    if (!r.ok) throw new Error(`Sheet error (${r.status})`);
    let j: Record<string, unknown>;
    try {
      j = await r.json();
    } catch {
      throw new Error('That URL didn’t answer like the Reuse Tool script. Check it’s the web app URL, with access set to “Anyone”.');
    }
    if (j.error) throw new Error(String(j.error));
    return j;
  };

  return {
    label: 'Google Sheet',
    async pull() {
      const j = await call();
      if (!j.reuseTool) throw new Error('That URL didn’t answer like the Reuse Tool script.');
      const rows: Rows = emptyRows();
      for (const t of TABLES) rows[t] = ((j[t] as Record<string, unknown>[]) ?? []).map(cleanRow);
      return rows;
    },
    async push(ops: Op[]) {
      // keep requests small enough for Apps Script
      for (let i = 0; i < ops.length; i += 200) await call({ ops: ops.slice(i, i + 200) });
    },
    async uploadPhoto(blob, name) {
      const data = await toBase64(blob);
      const j = await call({ photo: { name, mime: blob.type || 'image/jpeg', data } });
      return String(j.url);
    },
  };
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] ?? '');
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
}
