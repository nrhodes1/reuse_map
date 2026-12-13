import QRCode from 'qrcode';
import type { Material, Project } from './types';
import { fmt, humanize, metricsFor, totals } from './data';
import { division, MATERIAL_FIELDS } from './config';
import { sourceColor } from './store';
import { arc } from '../components/MapView';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function materialLink(project: Project, materialId: string) {
  const u = new URL(window.location.href);
  u.hash = `#/p/${project.id}/m/${encodeURIComponent(materialId)}`;
  return u.toString();
}

export function qrDataUrl(text: string) {
  return QRCode.toDataURL(text, { margin: 1, width: 480, color: { dark: '#111111', light: '#ffffff' } });
}

const CSS = `
*{box-sizing:border-box}body{margin:0;font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#111;font-size:11px;line-height:1.4}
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
.noprint button{font:inherit;font-size:13px;padding:8px 16px;border-radius:99px;border:0;background:#111;color:#fff;cursor:pointer}
`;

function open(title: string, body: string) {
  const w = window.open('', '_blank');
  if (!w) return alert('Allow pop-ups to export.');
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>` +
      `<div class="noprint"><button onclick="print()">Print / Save PDF</button></div>${body}</body></html>`,
  );
  w.document.close();
}

export async function printPassport(project: Project, m: Material, shot: string) {
  const src = project.sources.find((s) => s.source_id === m.source_id);
  const yard = project.sources.find((s) => s.source_id === m.via_yard_id);
  const x = metricsFor(m, project);
  const color = sourceColor(m.source_id);
  const qr = await qrDataUrl(materialLink(project, m.material_id));
  const div = division(m.masterformat);
  const extra = Object.entries(m.raw).filter(([k, v]) => v && !MATERIAL_FIELDS.includes(k) && k !== 'dimensions');
  const rows: [string, string][] = [
    ['Source', `${src?.name ?? m.source_id}${src?.address ? ` — ${src.address}` : ''}`],
    ...(yard ? [['Via', `${yard.name}`] as [string, string]] : []),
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

  open(
    `${m.material_id} passport`,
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
  const used = new Set(project.materials.flatMap((m) => [m.source_id, m.via_yard_id]).filter(Boolean));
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
      const seg = x.legs.slice(1).flatMap((b, i) => arc(x.legs[i], b, true, 24).map(([lng, lat]) => P(lat, lng)));
      return `<polyline fill="none" stroke="${sourceColor(m.source_id)}" stroke-width="2" points="${seg.map((p) => p.join(',')).join(' ')}"/>`;
    })
    .join('');
  const dots = pts
    .map((p) => {
      const [x, y] = P(p.lat, p.lng);
      const c = p.type === 'yard' ? '#111' : sourceColor(p.source_id);
      return p.type === 'yard'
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

export function printSummary(project: Project, shot: string, volumeShare?: number) {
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
  const rows = project.materials
    .map((m) => {
      const x = metricsFor(m, project);
      return `<tr><td style="white-space:nowrap"><span class="dot" style="background:${sourceColor(m.source_id)}"></span>${esc(m.material_id)}</td><td>${esc(m.name)}</td><td>${esc(src.get(m.source_id)?.name ?? m.source_id)}</td><td class="n">${fmt.km(x.distanceKm)}</td><td class="n">${fmt.kg(x.transportKg)}</td><td class="n">${fmt.kg(x.avoidedKg)}</td><td class="n">${fmt.money(x.costSaved)}</td></tr>`;
    })
    .join('');
  open(
    `${project.name} summary`,
    `<div class="page">
      <div class="k">Reuse summary${project.location?.label ? ` · ${esc(project.location.label)}` : ''}</div>
      <h1>${esc(project.name)}</h1>
      <div class="bar" style="display:flex;overflow:hidden">${t.bySource
        .map((s) => `<div style="flex:${s.massKg || 1};background:${sourceColor(s.source_id)}"></div>`)
        .join('')}</div>
      <div class="stats">${stats.map(([k, v]) => `<div class="stat"><span class="k">${k}</span><b>${v}</b></div>`).join('')}</div>
      <div class="row"><div class="grow"><img class="shot" src="${shot}"></div><div class="grow">${schematicMap(project)}</div></div>
      <table><tr><th>ID</th><th>Material</th><th>Source</th><th class="n">Distance</th><th class="n">Transport CO₂e</th><th class="n">Avoided CO₂e</th><th class="n">Saved</th></tr>${rows}</table>
      <div class="foot"><span>Reuse Tool · distances are straight-line</span><span>${new Date().toLocaleDateString()}</span></div>
    </div>`,
  );
}
