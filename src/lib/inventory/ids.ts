const STOP = new Set(['THE', 'OF', 'AND', 'A', 'AN', 'AT', 'ON', 'FOR', 'IN']);

/** "Clark's Cove Mill" → "CCM"; adds a number if the code is taken. */
export function suggestCode(name: string, taken: Set<string>): string {
  const words = name
    .toUpperCase()
    .replace(/['’]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !STOP.has(w));
  let base = words.length >= 2 ? words.slice(0, 4).map((w) => w[0]).join('') : (words[0] ?? '').slice(0, 3);
  if (base.length < 2) base = `${base}SRC`.slice(0, 3);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
}

export const validCode = (c: string) => /^[A-Z][A-Z0-9]{1,5}$/.test(c);

/** Next free ID for a source: CCM-01, CCM-02… */
export function nextMaterialId(code: string, ids: Iterable<string>) {
  let max = 0;
  const pre = `${code}-`;
  for (const id of ids)
    if (id.startsWith(pre)) {
      const n = Number(id.slice(pre.length));
      if (Number.isInteger(n)) max = Math.max(max, n);
    }
  return `${code}-${String(max + 1).padStart(2, '0')}`;
}

export const rid = () => Math.random().toString(36).slice(2, 10);
