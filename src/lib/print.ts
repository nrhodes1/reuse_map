import QRCode from 'qrcode';
import type { Material, Project } from './types';
import { fmt, humanize, metricsFor, totals } from './data';
import { division, MATERIAL_FIELDS } from './config';
import { sourceColor } from './store';
import { arc } from '../components/MapView';
import { renderMapImage } from './mapImage';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function materialLink(project: Project, materialId: string) {
  const u = new URL(window.location.href);
  u.hash = `#/p/${project.id}/m/${encodeURIComponent(materialId)}`;
  return u.toString();
}

/** Link a QR label opens: the material's Inventory record. */
export function inventoryLink(materialId: string) {
  const u = new URL(window.location.href);
  u.hash = `#/inventory/m/${encodeURIComponent(materialId)}`;
  return u.toString();
}

export function qrDataUrl(text: string) {
  return QRCode.toDataURL(text, { margin: 1, width: 480, color: { dark: '#111111', light: '#ffffff' } });
}

const CSS = `
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#111;font-size:11px;line-height:1.4}
.page{width:210mm;min-height:297mm;padding:14mm;margin:0 auto}
.k{color:#888;font-size:9px;text-transform:uppercase;letter-spacing:.06em}
h1{font-size:34px;line-height:1;margin:4px 0 6px;font-weight:700;letter-spacing:-.02em}
h2{font-size:15px;margin:0;font-weight:500}
.bar{height:10px;border-radius:5px;margin:12px 0 16px}
.row{display:flex;gap:14px}.grow{flex:1}
img.shot{width:100%;border:1px solid #eee;border-radius:8px;display:block}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0}
.stat b{display:block;font-size:22px;font-weight:700;letter-spacing:-.02em}
table{width:100%;border-collapse:collapse;margin-top:10px}
td,th{text-align:left;padding:5px 6px 5px 0;border-bottom:1px solid #eee;vertical-align:top}
th{font-weight:500;color:#888;font-size:9px;text-transform:uppercase;letter-spacing:.05em}
td.n,th.n{text-align:right}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:-1px}
.foot{margin-top:18px;color:#aaa;font-size:9px;display:flex;justify-content:space-between}
@page{size:A4;margin:0}@media print{.noprint{display:none}}
.noprint{position:fixed;top:12px;right:12px}
.wait{height:60vh;display:grid;place-items:center;color:#888;font-size:14px}
.cap{color:#aaa;font-size:8px;margin-top:3px;text-align:right}
.bds{display:grid;grid-template-columns:1fr 1fr;gap:14px 22px;margin:18px 0 6px}
.bd-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:5px}
.bd-head b{font-size:13px}
.bd-bar,.bd-labels{display:flex;gap:2px}
.bd-bar{height:12px;border-radius:6px;overflow:hidden}
.bd-labels span{font-size:8px;color:#666;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-top:3px;min-width:0}
table.mats td,table.mats th{font-size:10px}
table.mats th,table.mats td.n{white-space:nowrap}
.labels{display:grid;grid-template-columns:repeat(3,1fr);gap:0;padding:10mm 8mm}
.labels-page{padding:0}
.label{display:flex;gap:3mm;align-items:center;height:34mm;padding:3mm;border:1px dashed #ccc;margin:-0.5px;break-inside:avoid;overflow:hidden}
.label img{width:27mm;height:27mm;flex:none}
.label .id{font-size:19px;font-weight:700;letter-spacing:-.01em;line-height:1.05}
.label .nm{font-size:9px;line-height:1.25;margin-top:2px;max-height:3.75em;overflow:hidden}
.label .src{font-size:8px;color:#777;margin-top:2px}
.label .bar{height:4px;border-radius:2px;margin:0 0 3px;width:14mm}
.noprint button{font:inherit;font-size:13px;padding:8px 16px;border-radius:99px;border:0;background:#111;color:#fff;cursor:pointer}
`;

const SHEET_CSS = CSS.replace('body{margin:0;', ':host{display:block;').replace('@page{size:A4;margin:0}@media print{.noprint{display:none}}', '');

const PRINT_CSS = `
#sheet{position:fixed;inset:0;z-index:1000;background:#f2f2f2;overflow:auto;-webkit-overflow-scrolling:touch}
#sheet .sheet-bar{position:sticky;top:0;z-index:1;display:flex;justify-content:space-between;gap:8px;padding:10px 12px;background:rgba(242,242,242,.92);backdrop-filter:blur(6px)}
#sheet .sheet-bar button{font:500 14px Inter,system-ui,sans-serif;padding:9px 16px;border-radius:99px;border:1px solid #ddd;background:#fff;color:#111;cursor:pointer}
#sheet .sheet-bar button.primary{background:#111;border-color:#111;color:#fff}
#sheet .sheet-host{background:#fff;width:210mm;margin:0 auto 24px;box-shadow:0 1px 8px rgba(0,0,0,.08);zoom:var(--z,1)}
@media print{
  @page{size:A4;margin:0}
  html,body{height:auto!important;overflow:visible!important;background:#fff!important}
  body>*:not(#sheet){display:none!important}
  #sheet{position:static;overflow:visible;background:#fff}
  #sheet .sheet-bar{display:none}
  #sheet .sheet-host{zoom:1;margin:0;box-shadow:none}
}`;

interface Sheet {
  fill(body: string): void;
  closed(): boolean;
}

/**
 * Show the export as a full-screen sheet inside the app. (A separate
 * window gets paused on iOS while it's in the background, so the map
 * never finished drawing.) Print hides everything but the sheet.
 */
function openWindow(title: string): Sheet {
  document.getElementById('sheet')?.remove();
  document.getElementById('sheet-style')?.remove();
  const style = document.createElement('style');
  style.id = 'sheet-style';
  style.textContent = PRINT_CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'sheet';
  root.innerHTML = `<div class="sheet-bar"><button data-a="close">Close</button><button data-a="print" class="primary" disabled>Print / Save PDF</button></div><div class="sheet-host"></div>`;
  document.body.appendChild(root);
  const host = root.querySelector('.sheet-host') as HTMLElement;
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${SHEET_CSS}</style><div class="wait">Preparing…</div>`;

  const prevTitle = document.title;
  document.title = title; // used as the PDF file name
  const fit = () => host.style.setProperty('--z', String(Math.min(1, (window.innerWidth - 16) / host.offsetWidth)));
  fit();
  window.addEventListener('resize', fit);
  let open = true;
  const close = () => {
    open = false;
    window.removeEventListener('resize', fit);
    window.removeEventListener('keydown', key);
    document.title = prevTitle;
    root.remove();
    style.remove();
  };
  const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
  window.addEventListener('keydown', key);
  root.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('button')?.dataset.a;
    if (a === 'close') close();
    if (a === 'print') window.print();
  });

  return {
    fill(body) {
      shadow.innerHTML = `<style>${SHEET_CSS}</style>${body}`;
      (root.querySelector('[data-a="print"]') as HTMLButtonElement).disabled = false;
    },
    closed: () => !open,
  };
}

function fill(w: Sheet, body: string) {
  if (!w.closed()) w.fill(body);
}

/** Resolve with the fallback if the promise takes too long. */
function within<T>(p: Promise<T>, ms: number, fallback: T) {
  return Promise.race([p.catch(() => fallback), new Promise<T>((res) => setTimeout(() => res(fallback), ms))]);
}

export async function printPassport(project: Project, m: Material, shot: string) {
  const w = openWindow(`${m.material_id} passport`);
  const src = project.sources.find((s) => s.source_id === m.source_id);
  const depot = project.sources.find((s) => s.source_id === m.via_depot_id);
  const x = metricsFor(m, project);
  const color = sourceColor(m.source_id);
  const qr = await qrDataUrl(materialLink(project, m.material_id));
  const div = division(m.masterformat);
  const extra = Object.entries(m.raw).filter(([k, v]) => v && !MATERIAL_FIELDS.includes(k) && k !== 'demo');
  const rows: [string, string][] = [
    ['Source', `${src?.name ?? m.source_id}${src?.address ? ` — ${src.address}` : ''}`],
    ...(depot ? [['Via', `${depot.name}`] as [string, string]] : []),
    ['MasterFormat', `${m.masterformat ?? ''} ${div ? `· ${div.name}` : ''}`],
    ['Quantity', `${fmt.num(m.quantity)} ${m.unit ?? ''}${m.mass_kg ? ` · ${fmt.kg(m.mass_kg)}` : ''}`],
    ['Dimensions', m.raw.dimensions ?? ''],
    ['Collected', `${m.raw.collected_date ?? ''}${m.raw.collected_by ? ` · ${m.raw.collected_by}` : ''}`],
    ['Condition', m.raw.condition ?? ''],
    ['Transport', `${m.transport_mode ?? '—'} · ${fmt.km(x.distanceKm)} · ${fmt.kg(x.transportKg)} CO₂e`],
    ['Carbon avoided', `${fmt.kg(x.avoidedKg)} CO₂e`],
    ['Cost saved', fmt.money(x.costSaved)],
    ['Source built', src?.raw.year_built ?? ''],
    ...extra.map(([k, v]) => [humanize(k), v] as [string, string]),
    ['Notes', m.raw.notes ?? ''],
  ].filter(([, v]) => String(v).trim()) as [string, string][];

  fill(
    w,
    `<div class="page">
      <div class="k">Material passport · ${esc(project.name)}</div>
      <h1>${esc(m.material_id)}</h1><h2>${esc(m.name)}</h2>
      <div class="bar" style="background:${color}"></div>
      <div class="row">
        <div class="grow"><img class="shot" src="${shot}"></div>
        <div style="width:46mm"><img src="${qr}" style="width:100%;display:block"><div class="k" style="text-align:center;margin-top:4px">Scan for record</div></div>
      </div>
      <table>${rows.map(([k, v]) => `<tr><th style="width:32mm">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
      <div class="foot"><span>Reuse Tool</span><span>${new Date().toLocaleDateString()}</span></div>
    </div>`,
  );
}

function schematicMap(project: Project, w = 520, h = 360) {
  const used = new Set(project.materials.flatMap((m) => [m.source_id, m.via_depot_id]).filter(Boolean));
  const pts = project.sources.filter((s) => used.has(s.source_id));
  const all = [...pts, ...(project.location ? [project.location] : [])];
  if (!all.length) return '';
  const k = Math.cos(((all.reduce((a, p) => a + p.lat, 0) / all.length) * Math.PI) / 180);
  const xs = all.map((p) => p.lng * k), ys = all.map((p) => p.lat);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 40;
  const s = Math.min((w - 2 * pad) / (x1 - x0 || 1), (h - 2 * pad) / (y1 - y0 || 1));
  const ox = (w - (x1 - x0) * s) / 2, oy = (h - (y1 - y0) * s) / 2;
  const P = (lat: number, lng: number) => [ox + (lng * k - x0) * s, h - (oy + (lat - y0) * s)];
  const lines = project.materials
    .map((m) => {
      const x = metricsFor(m, project);
      const seg = x.legs.slice(1).flatMap((b, i) => arc(x.legs[i], b, 24).map(([lng, lat]) => P(lat, lng)));
      return `<polyline fill="none" stroke="${sourceColor(m.source_id)}" stroke-width="2" points="${seg.map((p) => p.join(',')).join(' ')}"/>`;
    })
    .join('');
  const dots = pts
    .map((p) => {
      const [x, y] = P(p.lat, p.lng);
      const c = p.type === 'depot' ? '#111' : sourceColor(p.source_id);
      return p.type === 'depot'
        ? `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" fill="#fff" stroke="#111" stroke-width="2"/>`
        : `<circle cx="${x}" cy="${y}" r="6" fill="${c}" stroke="#fff" stroke-width="2"/><text x="${x + 9}" y="${y + 3}" font-size="9" fill="#555">${esc(p.name)}</text>`;
    })
    .join('');
  const proj = project.location
    ? (() => {
        const [x, y] = P(project.location.lat, project.location.lng);
        return `<rect x="${x - 7}" y="${y - 7}" width="14" height="14" fill="#111"/><text x="${x + 11}" y="${y + 4}" font-size="10" font-weight="700">${esc(project.name)}</text>`;
      })()
    : '';
  return `<svg width="100%" viewBox="0 0 ${w} ${h}" style="border:1px solid #eee;border-radius:8px">${lines}${dots}${proj}</svg>`;
}

interface Seg {
  value: number;
  label: string;
  color: string;
}

/** A labelled stacked bar: one segment per item, widths proportional to value. */
function breakdown(title: string, total: string, segs: Seg[]) {
  const items = segs.filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  const sum = items.reduce((a, x) => a + x.value, 0) || 1;
  const bar = items.map((x) => `<div style="flex:${x.value};background:${x.color}" title="${esc(x.label)}"></div>`).join('');
  const labels = items.map((x) => `<span style="flex:${x.value}">${x.value / sum >= 0.07 ? esc(x.label) : ''}</span>`).join('');
  return `<div class="bd"><div class="bd-head"><span class="k">${title}</span><b>${total}</b></div><div class="bd-bar">${bar}</div><div class="bd-labels">${labels}</div></div>`;
}

export async function printSummary(project: Project, shot: string, volumeShare?: number) {
  const w = openWindow(`${project.name} summary`);
  const t = totals(project);
  const stats: [string, string][] = [
    ...(volumeShare != null ? [['Reused by volume', fmt.pct(volumeShare)] as [string, string]] : []),
    ['Carbon avoided', fmt.kg(t.avoidedKg)],
    ['Transport', fmt.kg(t.transportKg)],
    ['Net CO₂e saved', fmt.kg(t.netKg)],
    ['Cost saved', fmt.money(t.costSaved)],
    ['Materials', String(t.materials)],
    ['Sources', String(t.sources)],
    ['Avg. distance', fmt.km(t.avgDistanceKm)],
  ];
  const src = new Map(project.sources.map((s) => [s.source_id, s]));
  const per = project.materials.map((m) => ({ m, x: metricsFor(m, project), color: sourceColor(m.source_id) }));
  const rows = per
    .map(({ m, x, color }) => {
      return `<tr><td style="white-space:nowrap"><span class="dot" style="background:${color}"></span>${esc(m.material_id)}</td><td>${esc(m.name)}</td><td>${esc(src.get(m.source_id)?.name ?? m.source_id)}</td><td class="n">${m.mass_kg ? fmt.kg(m.mass_kg) : '—'}</td><td class="n">${fmt.km(x.distanceKm)}</td><td class="n">${fmt.kg(x.transportKg)}</td><td class="n">${fmt.kg(x.avoidedKg)}</td><td class="n">${fmt.money(x.costSaved)}</td></tr>`;
    })
    .join('');
  const charts = [
    breakdown('Reclaimed mass · by source', fmt.kg(t.massKg), t.bySource.map((s) => ({ value: s.massKg, label: src.get(s.source_id)?.name ?? s.source_id, color: sourceColor(s.source_id) }))),
    breakdown('Carbon avoided · by material', `${fmt.kg(t.avoidedKg)} CO₂e`, per.map(({ m, x, color }) => ({ value: x.avoidedKg, label: m.material_id, color }))),
    breakdown('Transport emissions · by material', `${fmt.kg(t.transportKg)} CO₂e`, per.map(({ m, x, color }) => ({ value: x.transportKg, label: m.material_id, color }))),
    breakdown('Cost saved · by material', fmt.money(t.costSaved), per.map(({ m, x, color }) => ({ value: x.costSaved, label: m.material_id, color }))),
  ].join('');

  const mapImg = await within(renderMapImage(project), 15000, null);
  const map = mapImg
    ? `<img class="shot" src="${mapImg}"><div class="cap">© OpenStreetMap contributors · OpenFreeMap</div>`
    : schematicMap(project);

  fill(
    w,
    `<div class="page">
      <div class="k">Reuse summary${project.location?.label ? ` · ${esc(project.location.label)}` : ''}</div>
      <h1>${esc(project.name)}</h1>
      <div class="stats">${stats.map(([k, v]) => `<div class="stat"><span class="k">${k}</span><b>${v}</b></div>`).join('')}</div>
      <div class="row"><div class="grow"><img class="shot" src="${shot}"></div><div class="grow">${map}</div></div>
      <div class="bds">${charts}</div>
      <table class="mats"><tr><th>ID</th><th>Material</th><th>Source</th><th class="n">Mass</th><th class="n">Distance</th><th class="n">Transport CO₂e</th><th class="n">Avoided CO₂e</th><th class="n">Saved</th></tr>${rows}</table>
      <div class="foot"><span>Reuse Tool · distances are straight-line</span><span>${new Date().toLocaleDateString()}</span></div>
    </div>`,
  );
}

/** A sheet of QR labels, three across, to cut out and stick on. */
export async function printLabels(materials: Material[], inv: { source: Map<string, { name: string }> }) {
  const w = openWindow(materials.length === 1 ? `${materials[0].material_id} label` : 'Labels');
  const cells = await Promise.all(
    materials.map(async (m) => {
      const qr = await qrDataUrl(inventoryLink(m.material_id));
      return `<div class="label"><img src="${qr}"><div><div class="bar" style="background:${sourceColor(m.source_id)}"></div><div class="id">${esc(m.material_id)}</div><div class="nm">${esc(m.name)}</div><div class="src">${esc(inv.source.get(m.source_id)?.name ?? m.source_id)}</div></div></div>`;
    }),
  );
  fill(w, `<div class="page labels-page"><div class="labels">${cells.join('')}</div></div>`);
}
