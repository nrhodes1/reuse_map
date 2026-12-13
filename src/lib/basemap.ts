import type * as maplibregl from 'maplibre-gl';

/**
 * Basemap: OpenFreeMap "Positron" (https://openfreemap.org), free with no
 * API key and no usage limits, using OpenStreetMap data. The style is
 * converted to greyscale so the source colours stand out.
 */
export const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

function grey(r: number, g: number, b: number, a = 1) {
  // luminance, lifted slightly towards white to keep the map quiet
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const v = Math.round(y + (255 - y) * 0.12);
  return a < 1 ? `rgba(${v},${v},${v},${a})` : `rgb(${v},${v},${v})`;
}

function hslToRgb(h: number, s: number, l: number) {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/** Returns a greyscale version of a CSS colour string, or null if it isn't one. */
export function toGrey(c: string): string | null {
  const s = c.trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((x) => x + x).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return grey(n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1);
  }
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (m) return grey(+m[1], +m[2], +m[3], m[4] ? parseAlpha(m[4]) : 1);
  m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (m) {
    const [r, g, b] = hslToRgb(+m[1], +m[2], +m[3]);
    return grey(r, g, b, m[4] ? parseAlpha(m[4]) : 1);
  }
  return null;
}

const parseAlpha = (a: string) => (a.endsWith('%') ? parseFloat(a) / 100 : parseFloat(a));

/** Replace every colour string inside a paint value (including expressions). */
function walk(v: unknown): unknown {
  if (typeof v === 'string') return toGrey(v) ?? v;
  if (Array.isArray(v)) return v.map(walk);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  return v;
}

/**
 * Adds the greyscale basemap underneath the map's existing layers.
 * Fails quietly: without tiles the map stays white with routes and pins.
 */
export async function addBasemap(map: maplibregl.Map, beforeLayer: string): Promise<{ font: string[] } | null> {
  try {
    const res = await fetch(BASEMAP_STYLE_URL);
    if (!res.ok) return null;
    const style = (await res.json()) as maplibregl.StyleSpecification;
    if (!map.getStyle()) return null;
    if (style.glyphs) map.setGlyphs(style.glyphs);
    if (typeof style.sprite === 'string') map.setSprite(style.sprite);
    for (const [id, src] of Object.entries(style.sources)) if (!map.getSource(id)) map.addSource(id, src);
    for (const layer of style.layers) {
      if (layer.type === 'background') continue;
      const l = { ...layer } as maplibregl.LayerSpecification & { paint?: Record<string, unknown> };
      if (l.paint) l.paint = walk(l.paint) as Record<string, unknown>;
      if (!map.getLayer(l.id)) map.addLayer(l, map.getLayer(beforeLayer) ? beforeLayer : undefined);
    }
    // a font the basemap's glyph server is known to serve, for our own labels
    const sym = style.layers.find((l) => l.type === 'symbol' && Array.isArray(l.layout?.['text-font']));
    const font = (sym?.type === 'symbol' && (sym.layout?.['text-font'] as string[])) || ['Noto Sans Regular'];
    return { font: typeof font[0] === 'string' ? font : ['Noto Sans Regular'] };
  } catch (e) {
    console.warn('Basemap unavailable', e);
    return null;
  }
}
