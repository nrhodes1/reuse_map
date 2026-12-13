import { useRef, useState } from 'react';
import type { Project } from '../lib/types';
import { fetchGoogleSheet, parseDataFiles, TEMPLATE_MATERIALS, TEMPLATE_SOURCES } from '../lib/data';
import { saveIfc, updateProject } from '../lib/store';
import { Icon, Modal, toast } from './ui';

const blobUrl = (text: string) => URL.createObjectURL(new Blob([text], { type: 'text/csv' }));

export default function ImportDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [ifc, setIfc] = useState<File | null>(null);
  const [csvs, setCsvs] = useState<File[]>([]);
  const [sheet, setSheet] = useState(project.sheetUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [over, setOver] = useState<string | null>(null);
  const ifcIn = useRef<HTMLInputElement>(null);
  const csvIn = useRef<HTMLInputElement>(null);

  const take = (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (/\.ifc$/i.test(f.name)) setIfc(f);
      else if (/\.(csv|tsv|txt)$/i.test(f.name)) setCsvs((c) => [...c.filter((x) => x.name !== f.name), f]);
    }
  };

  const run = async () => {
    setBusy(true);
    setErr('');
    try {
      let data: { sources: Project['sources']; materials: Project['materials'] } | null = null;
      if (csvs.length) data = parseDataFiles(await Promise.all(csvs.map((f) => f.text())));
      else if (sheet.trim() && (sheet.trim() !== project.sheetUrl || !ifc)) data = await fetchGoogleSheet(sheet.trim());
      if (data) {
        if (!data.materials.length) throw new Error('No materials found. Check the column headers.');
        await updateProject(project.id, { ...data, sheetUrl: csvs.length ? undefined : sheet.trim() || undefined });
      }
      if (ifc) await saveIfc(project.id, ifc.name, await ifc.arrayBuffer());
      if (!data && !ifc) throw new Error('Add a model or data');
      if (data) toast(`${data.materials.length} materials · ${data.sources.length} sources`);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const zone = (key: string, children: React.ReactNode, onClick: () => void) => (
    <div
      className={`drop ${over === key ? 'over' : ''}`}
      onClick={onClick}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(key);
      }}
      onDragLeave={() => setOver(null)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(null);
        take(e.dataTransfer.files);
      }}
    >
      {children}
    </div>
  );

  return (
    <Modal title="Import" onClose={onClose} wide>
      <div className="import">
        <section>
          <div className="step">1 · Model</div>
          {zone(
            'ifc',
            ifc ? (
              <b>{ifc.name}</b>
            ) : (
              <>
                <Icon name="download" size={26} />
                <span>.ifc</span>
                {project.ifcName && <span className="muted small">Current: {project.ifcName}</span>}
              </>
            ),
            () => ifcIn.current?.click(),
          )}
          <input ref={ifcIn} type="file" accept=".ifc" hidden onChange={(e) => e.target.files && take(e.target.files)} />
        </section>
        <section>
          <div className="step">2 · Data</div>
          {zone(
            'csv',
            csvs.length ? (
              <>
                {csvs.map((f) => (
                  <b key={f.name}>{f.name}</b>
                ))}
              </>
            ) : (
              <>
                <Icon name="download" size={26} />
                <span>Sources + Materials .csv</span>
              </>
            ),
            () => csvIn.current?.click(),
          )}
          <input ref={csvIn} type="file" accept=".csv,.tsv,.txt" multiple hidden onChange={(e) => e.target.files && take(e.target.files)} />
          <div className="or">or</div>
          <input
            className="input"
            value={sheet}
            onChange={(e) => setSheet(e.target.value)}
            placeholder="Google Sheet link"
            disabled={csvs.length > 0}
          />
          <div className="hint">
            Tabs named <b>Sources</b> and <b>Materials</b>, shared as “anyone with the link”. Templates:{' '}
            <a href={blobUrl(TEMPLATE_SOURCES)} download="sources.csv">
              sources
            </a>
            ,{' '}
            <a href={blobUrl(TEMPLATE_MATERIALS)} download="materials.csv">
              materials
            </a>
          </div>
        </section>
      </div>
      {err && <div className="error">{err}</div>}
      <div className="actions">
        <button className="btn primary" onClick={run} disabled={busy || (!ifc && !csvs.length && !sheet.trim())}>
          {busy ? 'Importing…' : 'Import'}
        </button>
      </div>
    </Modal>
  );
}
