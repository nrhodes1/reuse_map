import { useState } from 'react';
import code from '../../apps-script/Code.gs?raw';
import { connect, disconnect, removeDemo, sync, useInventory } from '../lib/inventory/store';
import { Modal, toast } from './ui';

export function setupLink(url: string) {
  return `${location.origin}${location.pathname}#/inventory?connect=${encodeURIComponent(url)}`;
}

export default function ConnectDialog({ onClose, initialUrl = '' }: { onClose: () => void; initialUrl?: string }) {
  const inv = useInventory();
  const [url, setUrl] = useState(initialUrl);
  const [dropDemo, setDropDemo] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const hasDemo = inv.rows.sources.some((r) => r.demo);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`);
    } catch {
      prompt(`Copy ${what.toLowerCase()}:`, text);
    }
  };

  if (inv.url) {
    return (
      <Modal title="Google Sheet" onClose={onClose}>
        <div className="form">
          <div className={`sync sync-${inv.status} static`}>
            <i />
            {inv.status === 'error' ? inv.error : inv.status === 'offline' ? 'Offline' : inv.status === 'syncing' ? 'Syncing…' : 'Connected'}
            {inv.pending ? ` · ${inv.pending} waiting` : ''}
          </div>
          {inv.lastSync && <div className="hint">Last synced {new Date(inv.lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>}
          <div className="hint">Send teammates the setup link: it connects their phone or laptop to this Inventory.</div>
          <div className="row gap wrap">
            <button className="btn primary" onClick={() => copy(setupLink(inv.url!), 'Setup link')}>
              Copy setup link
            </button>
            <button className="btn" onClick={() => sync()} disabled={inv.status === 'syncing'}>
              Sync now
            </button>
          </div>
          <button
            className="link left"
            onClick={() => {
              if (confirm('Disconnect this device? Records stay here; new changes stop syncing.')) {
                disconnect();
                onClose();
              }
            }}
          >
            Disconnect
          </button>
        </div>
      </Modal>
    );
  }

  const run = async () => {
    setBusy(true);
    setErr('');
    try {
      if (dropDemo && hasDemo) await removeDemo();
      await connect(url.trim());
      toast('Inventory connected');
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Connect a Google Sheet" onClose={onClose} wide>
      <ol className="steps">
        <li>
          Make a new Google Sheet. Open <b>Extensions ▸ Apps Script</b>.
        </li>
        <li>
          Replace the code with this, then save.{' '}
          <button className="btn sm" onClick={() => copy(code, 'Script')}>
            Copy script
          </button>
        </li>
        <li>
          <b>Deploy ▸ New deployment ▸ Web app</b>. Execute as <b>Me</b>, access <b>Anyone</b>. Deploy and allow access.
        </li>
        <li>Paste the web app URL:</li>
      </ol>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" autoFocus />
        {hasDemo && (
          <label className="check">
            <input type="checkbox" checked={dropDemo} onChange={(e) => setDropDemo(e.target.checked)} />
            <span>Remove demo data from this device</span>
          </label>
        )}
        <div className="hint">Anyone with the URL can view and edit the Inventory. Records on this device are added to the Sheet.</div>
        {err && <div className="error">{err}</div>}
        <div className="actions">
          <button type="submit" className="btn primary" disabled={busy || !/^https:\/\/script\.google(usercontent)?\.com\//.test(url.trim())}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
