'use client';

import { formatIST } from '@tf/domain';
import { Icon } from '@/components/icons';
import { Badge, Button, Card, CardHeader, ErrorState, useAction } from '@/components/ui';
import { LoadMore } from '@/components/load-more';
import { api, usePagedApi, type Page } from '@/lib/api';

// ---------- system ----------

interface FailedJob {
  id: string;
  name: string;
  data: unknown;
  output: { message?: string } | null;
  retry_count: number;
  completed_on: string | null;
}

export function SystemTab() {
  const jobs = usePagedApi<
    FailedJob,
    Page<FailedJob> & { queues: { name: string; waiting: number; active: number; oldest: string | null }[] }
  >('/jobs/failed', { refreshMs: 10_000 });
  const auditLog = usePagedApi<{
    id: string;
    action: string;
    record_type: string;
    record_id: string | null;
    created_at: string;
    user_name: string | null;
  }>('/audit');
  const { busy, run } = useAction();
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Failure drills"
          icon="zap"
          description="From PRD §13. Each one is safe to run on this demo."
        />
        <ul className="divide-y divide-line text-[13px]">
          {[
            [
              'Return a captcha page from the fake GeM server',
              'The source pauses and the admin is alerted.',
              'npm run drill -- captcha',
            ],
            ['Return a normal page with zero rows', 'The run fails and no tender is closed.', 'npm run drill -- empty'],
            [
              'Stop the worker for 6 hours',
              'It catches up with one summary; only tenders closing soon alert individually.',
              'npm run drill -- catchup',
            ],
            ['Make WhatsApp unavailable', 'Emails go out and no duplicates follow.', 'npm run drill -- whatsapp'],
            [
              'Change a closing date 2 hours before a reminder',
              'Only the new date is used.',
              'npm run drill -- corrigendum',
            ],
            [
              'Make the AI provider unavailable',
              'Listings still arrive and basic alerts still work.',
              'npm run test:integration',
            ],
            ['Reach the AI spending cap', 'Collection continues and the admin is told.', 'npm run test:integration'],
            [
              "Restore yesterday's backup to a new database",
              'The dashboard opens on the restored copy.',
              'npm run backup:restore-drill',
            ],
            [
              'Replace the whole Maharashtra home page between two checks',
              'A possible gap is recorded on the Sources page.',
              'npm run drill -- gap',
            ],
          ].map(([t, r, how]) => (
            <li key={t} className="grid gap-1 px-5 py-3 md:grid-cols-[1fr_1fr_auto] md:items-center md:gap-4">
              <span className="font-medium">{t}</span>
              <span className="text-muted">{r}</span>
              <code className="rounded bg-sunken px-2 py-1 font-mono text-[11.5px] text-ink-2">{how}</code>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2 border-t border-line px-5 py-3">
          <Button
            size="sm"
            icon="send"
            loading={busy === 'digest'}
            onClick={() =>
              run('digest', () => api<{ sent: number }>('/digest/send', { method: 'POST' }), 'Digest queued').catch(
                () => undefined,
              )
            }
          >
            Send digest now
          </Button>
        </div>
      </Card>
      <Card>
        <CardHeader
          title="Job queues"
          icon="layers"
          description="Failed jobs retry five times with growing delays, then wait here with their error."
        />
        {jobs.error && <ErrorState error={jobs.error} onRetry={jobs.reload} />}
        <div className="flex flex-wrap gap-2 px-5 py-4">
          {jobs.data?.queues
            .filter((q) => !q.name.startsWith('__'))
            .map((q) => (
              <Badge key={q.name} tone={q.waiting > 20 ? 'warn' : 'neutral'}>
                {q.name}: {q.waiting} waiting{q.active ? `, ${q.active} running` : ''}
              </Badge>
            ))}
        </div>
        {jobs.data && jobs.items.length === 0 ? (
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
            <Icon name="check" size={13} className="mr-1 inline text-ok" />
            No failed jobs.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-line border-t border-line">
              {jobs.items.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-[12.5px]">
                  <code className="font-mono">{j.name}</code>
                  <span className="min-w-0 flex-1 truncate text-bad">{j.output?.message ?? 'Failed'}</span>
                  <span className="text-muted">
                    {j.retry_count} retries · {j.completed_on ? formatIST(j.completed_on) : ''}
                  </span>
                  <Button
                    size="sm"
                    icon="refresh"
                    loading={busy === j.id}
                    onClick={() =>
                      run(j.id, () => api(`/jobs/${j.name}/${j.id}/retry`, { method: 'POST' }), 'Retry queued')
                        .then(() => jobs.reload())
                        .catch(() => undefined)
                    }
                  >
                    Retry
                  </Button>
                </li>
              ))}
            </ul>
            <LoadMore list={jobs} />
          </>
        )}
      </Card>
      <Card>
        <CardHeader title="Audit log" icon="history" description="Append only." />
        <ul className="scrollbar-thin max-h-[420px] divide-y divide-line overflow-y-auto text-[12.5px]">
          {auditLog.items.map((a) => (
            <li key={a.id} className="flex flex-wrap gap-x-3 px-5 py-2">
              <span className="num text-faint">{formatIST(a.created_at)}</span>
              <span className="font-medium">{a.user_name ?? 'system'}</span>
              <code className="font-mono text-ink-2">{a.action}</code>
              <span className="text-muted">{a.record_type}</span>
            </li>
          ))}
        </ul>
        <LoadMore list={auditLog} />
      </Card>
    </div>
  );
}
