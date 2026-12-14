import { useEffect, useRef, useState } from 'react';
import type { Project, TeamMember } from '../lib/types';
import { PHASES } from '../lib/config';
import { updateProject } from '../lib/store';
import { Icon, toast } from './ui';
import LocationField from './LocationField';
import ConnectDialog from './ConnectDialog';
import { latestModel, useInventory } from '../lib/inventory/store';
import { ADDIN_URL, revitLinkCode } from '../lib/revit';

/** The project name in the top bar; click for a small panel to edit the project's details. */
export default function ProjectDetails({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      // the location search results sit inside the panel; anything outside closes it
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className="pd-wrap" ref={wrap}>
      <button className={`pd-btn${open ? ' on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} title="Project details">
        <span className="title">{project.name}</span>
        {project.phase && <span className="pd-phase">{project.phase}</span>}
        <span className="pd-caret">
          <Icon name="chevron" size={14} />
        </span>
      </button>
      {open && <Panel project={project} />}
    </div>
  );
}

function Panel({ project }: { project: Project }) {
  const [name, setName] = useState(project.name);
  const [team, setTeam] = useState<TeamMember[]>(project.team ?? []);
  const save = (patch: Parameters<typeof updateProject>[1]) => updateProject(project.id, patch);
  const saveTeam = (t: TeamMember[]) => save({ team: t.filter((m) => m.name.trim() || m.role?.trim()) });
  const setMember = (i: number, k: keyof TeamMember, v: string) => setTeam((t) => t.map((m, j) => (j === i ? { ...m, [k]: v } : m)));

  // save what's typed if the panel closes mid-edit
  const latest = useRef({ name, team });
  latest.current = { name, team };
  useEffect(
    () => () => {
      const { name: n, team: t } = latest.current;
      if (n.trim() && n.trim() !== project.name) save({ name: n.trim() });
      saveTeam(t);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <div className="pd-panel form" role="dialog" aria-label="Project details">
      <label>
        <span>Name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name.trim() !== project.name && save({ name: name.trim() })}
        />
      </label>

      <div className="pd-field">
        <span className="pd-label">Phase</span>
        <div className="pd-phases">
          {PHASES.map(([k, label]) => (
            <button key={k} type="button" className={`chip${project.phase === k ? ' on' : ''}`} title={label} onClick={() => save({ phase: project.phase === k ? undefined : k })}>
              {k}
            </button>
          ))}
        </div>
        <span className="hint">{PHASES.find(([k]) => k === project.phase)?.[1] ?? 'Not set'}</span>
      </div>

      <LocationField value={project.location} onChange={(l) => l && save({ location: l })} />

      <div className="pd-field">
        <span className="pd-label">Team</span>
        <div className="pd-team">
          {team.map((m, i) => (
            <div key={i} className="pd-member">
              <input value={m.name} placeholder="Name" onChange={(e) => setMember(i, 'name', e.target.value)} onBlur={() => saveTeam(team)} />
              <input value={m.role ?? ''} placeholder="Role" onChange={(e) => setMember(i, 'role', e.target.value)} onBlur={() => saveTeam(team)} />
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Remove"
                onClick={() => {
                  const t = team.filter((_, j) => j !== i);
                  setTeam(t);
                  saveTeam(t);
                }}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="inv-add-inline" onClick={() => setTeam([...team, { name: '', role: '' }])}>
          <Icon name="plus" size={14} /> Person
        </button>
      </div>

      <RevitLink project={project} />
    </div>
  );
}

const when = (t: string | number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** Link code for the Revit add-in, and where the model in the app came from. */
function RevitLink({ project }: { project: Project }) {
  const inv = useInventory();
  const [connect, setConnect] = useState(false);
  const latest = latestModel(inv, project.id);
  const code = inv.url ? revitLinkCode(inv.url, project) : null;
  const r = project.revit;

  const status = r
    ? `From Revit · v${r.version} · ${when(r.uploaded_at)}${r.uploaded_by ? ` · ${r.uploaded_by}` : ''}`
    : project.hasIfc || project.ifcUrl
      ? `Imported file${project.ifcName ? ` · ${project.ifcName}` : ''}`
      : 'No model yet';

  return (
    <div className="pd-field pd-revit">
      <span className="pd-label">Revit link</span>
      {code ? (
        <>
          <div className="pd-code">
            <code title={code}>{code}</code>
            <button
              type="button"
              className="btn sm"
              onClick={() => navigator.clipboard?.writeText(code).then(() => toast('Link code copied'), () => toast('Couldn’t copy', true))}
            >
              Copy
            </button>
          </div>
          <span className="hint">
            In Revit: Reuse Tool ▸ Link, paste this code, then Send. Each send becomes a new version here.{' '}
            <a href={ADDIN_URL} target="_blank" rel="noreferrer">
              Get the add-in
            </a>
          </span>
        </>
      ) : (
        <>
          <span className="hint">Revit sends models through your Google Sheet. Connect one first.</span>
          <button type="button" className="inv-add-inline" onClick={() => setConnect(true)}>
            <Icon name="link" size={14} /> Connect Sheet
          </button>
        </>
      )}
      <span className="pd-model">
        <span className={`dot${r ? ' on' : ''}`} />
        {status}
        {r?.revit_file && <span className="muted"> · {r.revit_file}</span>}
      </span>
      {latest && r && latest.version > r.version && <span className="hint">v{latest.version} is downloading…</span>}
      {connect && <ConnectDialog onClose={() => setConnect(false)} />}
    </div>
  );
}
