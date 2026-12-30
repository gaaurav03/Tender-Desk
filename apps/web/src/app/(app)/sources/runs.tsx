'use client';

import { formatIST } from '@tf/domain';
import { Icon } from '@/components/icons';
import { Badge, cx } from '@/components/ui';
import type { Tone } from '@/components/ui';

export interface Run {
  id: number;
  source_id: string;
  check_type: string;
  started_at: string;
  ended_at: string | null;
  status: string;
  pages: number;
  rows: number;
  new_count: number;
  changed_count: number;
  rejected_count: number;
  duration_ms: number | null;
  portal_total: number | null;
  warnings: string[];
  error: string | null;
}

function tone(status: string): Tone {
  if (status === 'succeeded') return 'ok';
  if (status === 'failed') return 'bad';
  if (status === 'running') return 'brand';
  return 'neutral';
}

function seconds(ms: number | null): string {
  return ms !== null ? `${(ms / 1000).toFixed(1)}s` : '—';
}

function Problems({ run }: { run: Run }) {
  return (
    <>
      {run.error && <p className="mt-1 max-w-[320px] text-bad">{run.error}</p>}
      {run.warnings?.length > 0 && <p className="mt-1 max-w-[320px] text-warn">{run.warnings.join('; ')}</p>}
    </>
  );
}

/**
 * One source's recent runs. A table from sm up; on a phone each run is a short block, so the result and the counts
 * are read without scrolling sideways.
 */
export function RunList({ runs }: { runs: Run[] }) {
  if (runs.length === 0) {
    return (
      <p className="flex items-center gap-2 px-5 py-4 text-[12.5px] text-muted">
        <Icon name="pulse" size={14} />
        No runs yet. Runs appear here with their totals.
      </p>
    );
  }
  return (
    <>
      <ul className="divide-y divide-line text-[12.5px] sm:hidden" aria-label="Recent runs">
        {runs.map((r) => (
          <li key={r.id} className="px-5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="num">{formatIST(r.started_at)}</span>
              <Badge tone={tone(r.status)}>{r.status}</Badge>
            </div>
            <p className="num mt-1 text-muted">
              <span className="capitalize">{r.check_type}</span> · {r.rows} rows ·{' '}
              <span className={cx(r.new_count > 0 && 'font-semibold text-ok')}>{r.new_count} new</span> ·{' '}
              {r.changed_count} changed
              {r.rejected_count > 0 && <span className="text-warn"> · {r.rejected_count} invalid</span>} ·{' '}
              {seconds(r.duration_ms)}
            </p>
            <Problems run={r} />
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="px-5 py-2 font-medium">Started</th>
              <th className="py-2 pr-4 font-medium">Check</th>
              <th className="py-2 pr-4 font-medium">Result</th>
              <th className="py-2 pr-4 text-right font-medium">Pages</th>
              <th className="py-2 pr-4 text-right font-medium">Rows</th>
              <th className="py-2 pr-4 text-right font-medium">New</th>
              <th className="py-2 pr-4 text-right font-medium">Changed</th>
              <th className="py-2 pr-4 text-right font-medium">Invalid</th>
              <th className="py-2 pr-4 text-right font-medium">Portal total</th>
              <th className="py-2 pr-5 text-right font-medium">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {runs.map((r) => (
              <tr key={r.id} className="align-top">
                <td className="num whitespace-nowrap px-5 py-2">{formatIST(r.started_at)}</td>
                <td className="py-2 pr-4 capitalize">{r.check_type}</td>
                <td className="py-2 pr-4">
                  <Badge tone={tone(r.status)}>{r.status}</Badge>
                  <Problems run={r} />
                </td>
                <td className="num py-2 pr-4 text-right">{r.pages}</td>
                <td className="num py-2 pr-4 text-right">{r.rows}</td>
                <td className={cx('num py-2 pr-4 text-right', r.new_count > 0 && 'font-semibold text-ok')}>
                  {r.new_count}
                </td>
                <td className="num py-2 pr-4 text-right">{r.changed_count}</td>
                <td className={cx('num py-2 pr-4 text-right', r.rejected_count > 0 && 'text-warn')}>
                  {r.rejected_count}
                </td>
                <td className="num py-2 pr-4 text-right">{r.portal_total?.toLocaleString('en-IN') ?? '—'}</td>
                <td className="num py-2 pr-5 text-right text-muted">{seconds(r.duration_ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
