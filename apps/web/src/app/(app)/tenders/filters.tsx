'use client';

import { TEAM_STATUS_LABEL, TEAM_STATUSES, WORK_TYPE_LABEL, WORK_TYPES } from '@tf/domain';
import { cx, Field, Input, Select } from '@/components/ui';

export const FILTER_KEYS = [
  'q',
  'view',
  'workType',
  'teamStatus',
  'scoreMin',
  'valueMinLakh',
  'valueMaxLakh',
  'state',
  'closing',
  'source',
  'assignee',
  'eligibility',
  'unknown',
  'alert',
  'newToday',
  'sort',
] as const;

export function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[12px] font-medium text-muted">{label}</legend>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </fieldset>
  );
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'h-7 rounded-full border px-2.5 text-[12.5px] font-medium transition-colors',
        on ? 'border-navy bg-navy text-white' : 'border-line-strong bg-surface text-ink-2 hover:border-[#c0beb5]',
      )}
    >
      {children}
    </button>
  );
}

export function labelFor(k: string, v: string) {
  const list = (x: string, map: Record<string, string>) =>
    x
      .split(',')
      .map((y) => map[y] ?? y)
      .join(', ');
  switch (k) {
    case 'teamStatus':
      return list(v, TEAM_STATUS_LABEL);
    case 'workType':
      return list(v, WORK_TYPE_LABEL);
    case 'eligibility':
      return list(v, {
        pass: 'Eligible',
        pass_relaxation: 'Via relaxation',
        unknown: 'Needs checking',
        fail: 'Not eligible',
      });
    case 'alert':
      return list(v, {
        instant: 'Instant',
        closing_soon: 'Closing soon',
        digest: 'Digest',
        dashboard: 'Dashboard only',
      });
    case 'unknown':
      return list(v, { value: 'Value unknown', deposit: 'Deposit unknown', closing: 'Closing uncertain' });
    case 'closing':
      return (
        {
          '3d': 'Closing ≤ 3 days',
          '7d': 'Closing ≤ 7 days',
          '30d': 'Closing ≤ 30 days',
          open: 'Open',
          closed: 'Closed',
        }[v] ?? v
      );
    case 'scoreMin':
      return `Score ≥ ${v}`;
    case 'valueMinLakh':
      return `Value ≥ ₹${v} lakh`;
    case 'valueMaxLakh':
      return `Value ≤ ₹${v} lakh`;
    case 'assignee':
      return v === 'me' ? 'Assigned to me' : v === 'none' ? 'Unassigned' : 'Assignee';
    case 'newToday':
      return 'New today';
    case 'state':
      return `State: ${v}`;
    case 'source':
      return `Source: ${v}`;
    default:
      return v;
  }
}

export type Filters = Record<(typeof FILTER_KEYS)[number], string>;
export type ListFilter = 'teamStatus' | 'workType' | 'eligibility' | 'unknown' | 'alert';

/** The filter panel under the toolbar. Every choice goes into the page address through setFilter. */
export function FilterPanel({
  filters,
  setFilter,
  toggleIn,
}: {
  filters: Filters;
  setFilter: (patch: Partial<Filters>) => void;
  toggleIn: (key: ListFilter, v: string) => void;
}) {
  return (
    <div className="grid animate-[var(--animate-fade-in)] gap-4 border-b border-line bg-[#fbfbf9] p-4 md:grid-cols-2 xl:grid-cols-4">
      <FilterGroup label="Team status">
        {TEAM_STATUSES.map((s) => (
          <Chip key={s} on={filters.teamStatus.split(',').includes(s)} onClick={() => toggleIn('teamStatus', s)}>
            {TEAM_STATUS_LABEL[s]}
          </Chip>
        ))}
      </FilterGroup>
      <FilterGroup label="Work type">
        {WORK_TYPES.map((w) => (
          <Chip key={w} on={filters.workType.split(',').includes(w)} onClick={() => toggleIn('workType', w)}>
            {WORK_TYPE_LABEL[w]}
          </Chip>
        ))}
      </FilterGroup>
      <FilterGroup label="Eligibility and alerts">
        {(['pass', 'pass_relaxation', 'unknown', 'fail'] as const).map((e) => (
          <Chip key={e} on={filters.eligibility.split(',').includes(e)} onClick={() => toggleIn('eligibility', e)}>
            {
              {
                pass: 'Eligible',
                pass_relaxation: 'Via relaxation',
                unknown: 'Needs checking',
                fail: 'Not eligible',
              }[e]
            }
          </Chip>
        ))}
        {(['instant', 'closing_soon', 'digest', 'dashboard'] as const).map((a) => (
          <Chip key={a} on={filters.alert.split(',').includes(a)} onClick={() => toggleIn('alert', a)}>
            {{ instant: 'Instant', closing_soon: 'Closing soon', digest: 'Digest', dashboard: 'Dashboard only' }[a]}
          </Chip>
        ))}
      </FilterGroup>
      <FilterGroup label="Unknown fields">
        {(['value', 'deposit', 'closing'] as const).map((u) => (
          <Chip key={u} on={filters.unknown.split(',').includes(u)} onClick={() => toggleIn('unknown', u)}>
            {{ value: 'Value not stated', deposit: 'Deposit not stated', closing: 'Closing uncertain' }[u]}
          </Chip>
        ))}
      </FilterGroup>
      <div className="grid grid-cols-2 gap-3 md:col-span-2 xl:col-span-4 xl:grid-cols-6">
        <Field label="Closing">
          <Select value={filters.closing} onChange={(e) => setFilter({ closing: e.target.value })}>
            <option value="">Any time</option>
            <option value="3d">Within 3 days</option>
            <option value="7d">Within 7 days</option>
            <option value="30d">Within 30 days</option>
            <option value="open">Still open</option>
            <option value="closed">Closed</option>
          </Select>
        </Field>
        <Field label="Min score">
          <Input
            type="number"
            min={0}
            max={100}
            inputMode="numeric"
            defaultValue={filters.scoreMin}
            onBlur={(e) => setFilter({ scoreMin: e.target.value })}
            placeholder="0"
          />
        </Field>
        <Field label="Value from (₹ lakh)">
          <Input
            type="number"
            min={0}
            inputMode="decimal"
            defaultValue={filters.valueMinLakh}
            onBlur={(e) => setFilter({ valueMinLakh: e.target.value })}
            placeholder="5"
          />
        </Field>
        <Field label="Value to (₹ lakh)">
          <Input
            type="number"
            min={0}
            inputMode="decimal"
            defaultValue={filters.valueMaxLakh}
            onBlur={(e) => setFilter({ valueMaxLakh: e.target.value })}
            placeholder="500"
          />
        </Field>
        <Field label="State">
          <Input
            defaultValue={filters.state}
            onBlur={(e) => setFilter({ state: e.target.value.trim() })}
            placeholder="Maharashtra"
          />
        </Field>
        <Field label="Assignee">
          <Select value={filters.assignee} onChange={(e) => setFilter({ assignee: e.target.value })}>
            <option value="">Anyone</option>
            <option value="me">Me</option>
            <option value="none">Unassigned</option>
          </Select>
        </Field>
      </div>
    </div>
  );
}
