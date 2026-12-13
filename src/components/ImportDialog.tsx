import { useRef, useState } from 'react';
import type { Project } from '../lib/types';
import { parseDataFiles, TEMPLATE_MATERIALS, TEMPLATE_SOURCES } from '../lib/data';
import { saveIfc } from '../lib/store';
import { reserve, upsert } from '../lib/inventory/store';
import { go } from '../lib/nav';
import { Icon, Modal, toast } from './ui';

const blobUrl = (text: string) => URL.createObjectURL(new Blob([text], { type: 'text/csv' }));

export default function ImportDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [ifc, setIfc] = useState<File | null>(null);
  const [csvs, setCsvs] = useState<File[]>([]);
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
      if (!ifc && !csvs.length) throw new Error('Add a model or data');
      if (csvs.length) {
        const data = parseDataFiles(await Promise.all(csvs.map((f) => f.text())));
        if (!data.materials.length) throw new Error('No materials found. Check the column headers.');
        // CSV data goes into the Inventory, reserved in full for this project
        for (const s of data.sources) upsert('sources', s.raw);
        for (const m of data.materials) {
          upsert('materials', m.raw);
          reserve(m.material_id, project, m.quantity);
        }
        toast(`${data.materials.length} materials · ${data.sources.length} sources added to Inventory`);
      }
      if (ifc) await saveIfc(project.id, ifc.name, await ifc.arrayBuffer());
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
          <div className="step">2 · Data <span className="muted">(optional)</span></div>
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
          <div className="hint">
            Optional. Materials tagged in the model are found in the{' '}
            <a href="#/inventory" onClick={(e) => (e.preventDefault(), onClose(), go('/inventory'))}>
              Inventory
            </a>{' '}
            automatically. CSVs are added to it. Templates:{' '}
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
        <button className="btn primary" onClick={run} disabled={busy || (!ifc && !csvs.length)}>
          {busy ? 'Importing…' : 'Import'}
        </button>
      </div>
    </Modal>
  );
}
