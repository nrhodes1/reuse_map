import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Project } from './types';
import { metricsFor } from './data';
import { sourceColor } from './store';
import { addBasemap } from './basemap';
import { arc } from '../components/MapView';

maplibregl.setWorkerUrl(workerUrl);

/**
 * Renders the project's sourcing map (greyscale basemap, routes, sources)
 * off-screen and returns it as a PNG data URL, for the printed summary.
 * Returns null if the map can't be drawn, so the caller can fall back.
 */
export async function renderMapImage(project: Project, width = 540, height = 380): Promise<string | null> {
  const used = new Set(project.materials.flatMap((m) => [m.source_id, m.via_depot_id]).filter(Boolean));
  const sources = project.sources.filter((s) => used.has(s.source_id) && (s.lat || s.lng));
  const coords = [...sources, ...(project.location ? [project.location] : [])];
  if (coords.length < 2) return null;

  const el = document.createElement('div');
  Object.assign(el.style, { position: 'fixed', left: '-20000px', top: '0', width: `${width}px`, height: `${height}px` });
  document.body.appendChild(el);
  let map: maplibregl.Map | null = null;
  try {
    map = new maplibregl.Map({
      container: el,
      style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#ffffff' } }] },
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      pixelRatio: 3,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    const m = map;
    await new Promise<void>((res, rej) => {
      m.once('load', () => res());
      m.once('error', (e) => rej(e.error));
      setTimeout(() => rej(new Error('map load timed out')), 8000);
    });

    const routes = project.materials.flatMap((mat) => {
      const x = metricsFor(mat, project);
      return x.legs.slice(1).map((b, i) => ({
        type: 'Feature' as const,
        properties: { color: sourceColor(mat.source_id) },
        geometry: { type: 'LineString' as const, coordinates: arc(x.legs[i], b) },
      }));
    });
    const pts = [
      ...sources.map((s) => ({
        type: 'Feature' as const,
        properties: { name: s.name, kind: s.type === 'depot' ? 'depot' : 'source', color: s.type === 'depot' ? '#ffffff' : sourceColor(s.source_id) },
        geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] },
      })),
      ...(project.location
        ? [{ type: 'Feature' as const, properties: { name: project.name, kind: 'project', color: '#111111' }, geometry: { type: 'Point' as const, coordinates: [project.location.lng, project.location.lat] } }]
        : []),
    ];
    m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: routes } });
    m.addSource('pts', { type: 'geojson', data: { type: 'FeatureCollection', features: pts } });
    m.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 2.5 } });
    m.addLayer({
      id: 'pts',
      type: 'circle',
      source: 'pts',
      paint: {
        'circle-color': ['get', 'color'],
        'circle-radius': ['match', ['get', 'kind'], 'project', 7, 'depot', 5, 6],
        'circle-stroke-color': ['match', ['get', 'kind'], 'depot', '#111111', '#ffffff'],
        'circle-stroke-width': 2,
      },
    });

    const base = await addBasemap(m, 'routes');
    if (base) {
      m.addLayer({
        id: 'labels',
        type: 'symbol',
        source: 'pts',
        layout: {
          'text-field': ['get', 'name'],
          'text-font': base.font,
          'text-size': ['match', ['get', 'kind'], 'project', 15, 13],
          'text-anchor': 'left',
          'text-offset': [0.9, 0],
          'text-optional': true,
        },
        paint: { 'text-color': '#111111', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
      });
    }

    const b = new maplibregl.LngLatBounds();
    coords.forEach((p) => b.extend([p.lng, p.lat]));
    m.fitBounds(b, { padding: { top: 30, bottom: 30, left: 30, right: 110 }, maxZoom: 12, duration: 0 });

    // wait for tiles, but never hang the export
    await Promise.race([new Promise<void>((res) => m.once('idle', () => res())), new Promise((res) => setTimeout(res, 10000))]);
    return m.getCanvas().toDataURL('image/png');
  } catch (e) {
    console.warn('Map image unavailable', e);
    return null;
  } finally {
    map?.remove();
    el.remove();
  }
}
