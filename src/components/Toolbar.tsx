import type { ReactNode } from 'react';
import { Icon } from './ui';

/** Top of each list page: Add button, then search and filters, in one row. */
export default function Toolbar({
  add,
  onAdd,
  addDisabled,
  q,
  setQ,
  children,
  end,
}: {
  add: string;
  onAdd: () => void;
  addDisabled?: boolean;
  q: string;
  setQ: (v: string) => void;
  children?: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div className="toolbar">
      <button className="btn primary" onClick={onAdd} disabled={addDisabled}>
        <Icon name="plus" /> {add}
      </button>
      <input className="input search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" type="search" />
      {children && <div className="filters">{children}</div>}
      {end && <div className="toolbar-end">{end}</div>}
    </div>
  );
}

/** A filter dropdown in the toolbar. */
export function Filter<T extends string>({
  value,
  onChange,
  label,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  label: string;
  options: [T, string][];
}) {
  return (
    <select className={`input${value ? ' set' : ''}`} value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}
