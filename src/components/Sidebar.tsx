import { useState } from 'react';
import { resetDemos } from '../lib/store';
import { useInventory } from '../lib/inventory/store';
import { go } from '../lib/nav';
import ConnectDialog from './ConnectDialog';
import { Icon, Logo } from './ui';

export type Tab = 'projects' | 'inventory' | 'sources' | 'map';

const NAV: [Tab, string, string, string][] = [
  ['projects', 'Projects', 'grid', '/'],
  ['sources', 'Sources', 'building', '/sources'],
  ['inventory', 'Inventory', 'box', '/inventory'],
  ['map', 'Map', 'map', '/map'],
];

/** Desktop navigation. Hidden below 1024px, where the top toggle takes over. */
export default function Sidebar({ tab, rail }: { tab: Tab | null; rail: boolean }) {
  const inv = useInventory();
  const [connect, setConnect] = useState(false);
  const sync =
    inv.status === 'local'
      ? 'This device only'
      : inv.status === 'syncing'
        ? 'Syncing…'
        : inv.status === 'offline'
          ? `Offline${inv.pending ? ` · ${inv.pending} waiting` : ''}`
          : inv.status === 'error'
            ? 'Sync problem'
            : inv.pending
              ? `${inv.pending} waiting`
              : 'Synced';
  return (
    <nav className={`sidebar${rail ? ' rail' : ''}`}>
      <button className="side-brand" onClick={() => go('/')} aria-label="Reuse Tool" data-tip="Reuse Tool">
        <span className="side-logo"><Logo size={26} /></span>
        <span className="full">Reuse Tool</span>
      </button>
      <div className="side-nav">
        {NAV.map(([key, label, icon, path]) => (
          <button key={key} className={`side-item${tab === key ? ' on' : ''}`} onClick={() => go(path)} aria-label={label} data-tip={label}>
            <Icon name={icon} size={19} />
            <span className="full">{label}</span>
          </button>
        ))}
      </div>
      <div className="spacer" />
      <div className="side-foot">
        <button className={`side-item side-sync sync-${inv.status}`} onClick={() => setConnect(true)} title={inv.error} aria-label={`Inventory: ${sync}`} data-tip={`Inventory: ${sync}`}>
          <span className="side-ico"><i /></span>
          <span className="full">
            <span className="eyebrow">Inventory</span>
            {sync}
          </span>
        </button>
        <button className="link full side-reset" onClick={() => confirm('Restore the demo projects and demo Inventory? Your own projects and records stay.') && resetDemos()}>
          Reset demo
        </button>
        {/* profile button goes here */}
      </div>
      {connect && <ConnectDialog onClose={() => setConnect(false)} />}
    </nav>
  );
}
