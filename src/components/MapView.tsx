import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { LatLng } from '../lib/types';

export interface MapPoint {
  key: string;
  name: string;
  lat: number;
  lng: number;
  kind: 'project' | 'source' | 'yard';
  color?: string;
}
export interface MapRoute {
  key: string;
  color: string;
  coords: LatLng[];
  /** selection key this route belongs to (material ID, source ID...) */
  group: string;
}

interface Props {
  points: MapPoint[];
  routes: MapRoute[];
  curved: boolean;
  active?: string | null;
  /** point keys to keep bright while something is active */
  activePoints?: string[] | null;
  onPoint?: (p: MapPoint) => void;
  onRoute?: (group: string) => void;
  /** Change this value to re-fit the view. */
  fitKey?: string;
  /** When set, the view eases to these coordinates. */
  focus?: LatLng[] | null;
  /** Space kept clear on the right, e.g. for a floating panel. */
  padRight?: number;
}

maplibregl.setWorkerUrl(workerUrl);

const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    base: {
      type: 'raster',
      tiles: ['a', 'b', 'c', 'd'].map((s) => `https://${s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png`),
      tileSize: 256,
      attribution: '© OpenStreetMap © CARTO',
    },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#ffffff' } },
    { id: 'base', type: 'raster', source: 'base', paint: { 'raster-saturation': -1, 'raster-opacity': 0.85 } },
  ],
};

export function arc(a: LatLng, b: LatLng, curved: boolean, n = 48): [number, number][] {
  if (!curved) return [[a.lng, a.lat], [b.lng, b.lat]];
  const k = Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const dx = (b.lng - a.lng) * k;
  const dy = b.lat - a.lat;
  const mx = (a.lng + b.lng) / 2;
  const my = (a.lat + b.lat) / 2;
  // control point offset perpendicular to the chord
  const cx = mx + (-dy * 0.22) / k;
  const cy = my + dx * 0.22;
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([u * u * a.lng + 2 * u * t * cx + t * t * b.lng, u * u * a.lat + 2 * u * t * cy + t * t * b.lat]);
  }
  return out;
}

function routesGeoJSON(routes: MapRoute[], curved: boolean, active?: string | null) {
  const features = routes.flatMap((r) =>
    r.coords.slice(1).map((c, i) => ({
      type: 'Feature' as const,
      properties: { color: r.color, group: r.group, on: active == null || active === r.group ? 1 : 0, sel: active === r.group ? 1 : 0 },
      geometry: { type: 'LineString' as const, coordinates: arc(r.coords[i], c, curved) },
    })),
  );
  return { type: 'FeatureCollection' as const, features };
}

export default function MapView({ points, routes, curved, active, activePoints, onPoint, onRoute, fitKey, focus, padRight = 0 }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const ready = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const cb = useRef({ onPoint, onRoute });
  cb.current = { onPoint, onRoute };

  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current!,
      style: STYLE,
      center: [-122.6, 45.5],
      zoom: 5,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    m.on('load', () => {
      m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'routes-hit',
        type: 'line',
        source: 'routes',
        paint: { 'line-width': 14, 'line-opacity': 0 },
      });
      m.addLayer({
        id: 'routes',
        type: 'line',
        source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'sel'] },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['==', ['get', 'sel'], 1], 4.5, 2.5],
          'line-opacity': ['case', ['==', ['get', 'on'], 1], 0.95, 0.15],
        },
      });
      m.on('click', 'routes-hit', (e: maplibregl.MapLayerMouseEvent) => {
        const g = e.features?.[0]?.properties?.group;
        if (g) cb.current.onRoute?.(g);
      });
      m.on('mouseenter', 'routes-hit', () => (m.getCanvas().style.cursor = 'pointer'));
      m.on('mouseleave', 'routes-hit', () => (m.getCanvas().style.cursor = ''));
      ready.current = true;
      pending.current?.();
      pending.current = null;
    });
    map.current = m;
    return () => {
      ready.current = false;
      m.remove();
    };
  }, []);

  // routes
  useEffect(() => {
    const m = map.current!;
    const apply = () => {
      (m.getSource("routes") as maplibregl.GeoJSONSource | undefined)?.setData(routesGeoJSON(routes, curved, active));
    };
    if (ready.current) apply();
    else pending.current = apply;
  }, [routes, curved, active]);

  // markers
  useEffect(() => {
    const m = map.current!;
    markers.current.forEach((mk) => mk.remove());
    markers.current = [...points]
      .sort((a, b) => (a.kind === 'project' ? 1 : 0) - (b.kind === 'project' ? 1 : 0))
      .map((p) => {
        const d = document.createElement('button');
        d.className = `pin pin-${p.kind}`;
        d.title = p.name;
        if (p.color) d.style.setProperty('--c', p.color);
        const bright = activePoints ?? (active ? [active] : null);
        if (bright && p.kind !== 'project' && !bright.includes(p.key)) d.classList.add('dim');
        const label = document.createElement('span');
        label.textContent = p.name;
        d.appendChild(label);
        d.addEventListener('click', (e) => {
          e.stopPropagation();
          cb.current.onPoint?.(p);
        });
        return new maplibregl.Marker({ element: d }).setLngLat([p.lng, p.lat]).addTo(m);
      });
  }, [points, active, activePoints]);

  // fit
  const fitTo = (coords: LatLng[], duration: number) => {
    const m = map.current!;
    if (!coords.length || !el.current) return;
    m.resize();
    const b = new maplibregl.LngLatBounds();
    coords.forEach((p) => b.extend([p.lng, p.lat]));
    const w = el.current.clientWidth;
    const base = Math.min(70, w / 8);
    const h = el.current.clientHeight;
    const wide = window.innerWidth > 760;
    const right = wide ? Math.min(padRight, w / 2) : 0;
    const bottom = !wide && padRight ? h * 0.5 : 0;
    m.fitBounds(b, { padding: { top: base, bottom: base + bottom, left: base, right: base + right }, maxZoom: 11, duration });
  };
  const focusKey = focus?.map((p) => `${p.lat},${p.lng}`).join('|') ?? '';
  const lastFit = useRef('');
  useEffect(() => {
    const viewChanged = !lastFit.current.startsWith(`${fitKey}#`);
    lastFit.current = `${fitKey}#${focusKey}`;
    // wait a frame so a newly shown pane has its final size
    const r = requestAnimationFrame(() => {
      if (focus?.length) fitTo(focus, viewChanged ? 0 : 700);
      else if (viewChanged) fitTo(points, 0);
    });
    return () => cancelAnimationFrame(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, focusKey]);

  useEffect(() => {
    const ro = new ResizeObserver(() => map.current?.resize());
    ro.observe(el.current!);
    return () => ro.disconnect();
  }, []);

  return <div ref={el} className="map" />;
}
