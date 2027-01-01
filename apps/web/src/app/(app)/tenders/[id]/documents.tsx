'use client';

import { useState } from 'react';
import { formatIST } from '@tf/domain';
import { Icon } from '@/components/icons';
import { useCan } from '@/components/session';
import { Badge, Button, Card, CardHeader, cx, EmptyState, useAction, type Tone } from '@/components/ui';
import { api } from '@/lib/api';
import type { TenderDetail } from '@/lib/types';

// ---------- documents ----------

const READ: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Queued', tone: 'neutral' },
  downloading: { label: 'Downloading', tone: 'brand' },
  reading: { label: 'Reading', tone: 'brand' },
  read: { label: 'Read', tone: 'ok' },
  failed: { label: 'Could not read', tone: 'bad' },
  needs_manual: { label: 'Needs manual download', tone: 'warn' },
};

const UPLOAD_ACCEPT = '.pdf,.docx,.xlsx,.zip,.png,.jpg,.jpeg,.txt,.csv';

const FORMAT_LABEL: Record<string, string> = {
  pdf: 'PDF',
  docx: 'Word',
  xlsx: 'Excel',
  zip: 'ZIP',
  png: 'Image',
  jpeg: 'Image',
  text: 'Text',
};

export function DocumentsPanel({ d, onChanged }: { d: TenderDetail; onChanged: () => void }) {
  const canAct = useCan('member');
  const { busy, run } = useAction();
  const [replaces, setReplaces] = useState<string | null>(null);
  const open = async (id: string) => {
    const { url } = await api<{ url: string }>(`/documents/${id}/link`);
    window.open(url, '_blank', 'noopener');
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    if (replaces) fd.append('replaces', replaces);
    await run(
      'upload',
      () => api(`/tenders/${d.tender.id}/documents`, { method: 'POST', body: fd }),
      'Uploaded. Reading it now.',
    ).catch(() => undefined);
    setReplaces(null);
    onChanged();
  };
  return (
    <Card>
      <CardHeader
        title="Documents"
        description="Bid document, change notices and the attachments they link to, from approved portal addresses only. Read in a sandbox; the same file under a new name is not read twice."
        icon="file"
        actions={
          canAct && (
            <label
              className={cx(
                'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] font-medium hover:bg-sunken',
                busy === 'upload' && 'pointer-events-none opacity-50',
              )}
            >
              <Icon name="upload" size={14} />
              Upload file
              <input
                type="file"
                accept={UPLOAD_ACCEPT}
                className="sr-only"
                onChange={(e) => upload(e.target.files?.[0])}
              />
            </label>
          )
        }
      />
      {d.documents.length === 0 ? (
        <EmptyState icon="file" title="No documents">
          {canAct
            ? 'Upload the bid document if the portal link needs a captcha or has expired.'
            : 'No documents have been read for this tender yet.'}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {d.documents.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted">
                <Icon name="file" size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium">{doc.file_name}</p>
                <p className="text-[12px] text-muted">
                  {{
                    bid: 'Bid document',
                    corrigendum: 'Change notice',
                    upload: 'Uploaded by a person',
                    attachment: 'Attachment',
                  }[doc.kind] ?? doc.kind}
                  {doc.parent_document_id
                    ? ` linked from ${d.documents.find((x) => x.id === doc.parent_document_id)?.file_name ?? 'the bid document'}`
                    : ''}
                  {doc.pages
                    ? ` · ${doc.pages} ${doc.format === 'xlsx' ? 'sheet' : doc.format === 'zip' ? 'part' : 'page'}${doc.pages === 1 ? '' : 's'}`
                    : ''}
                  {doc.size_bytes ? ` · ${(doc.size_bytes / 1024).toFixed(0)} KB` : ''}
                  {doc.read_at ? ` · read ${formatIST(doc.read_at)}` : ''}
                </p>
                {(doc.format || doc.ocr_pages > 0) && (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {doc.format && <Badge>{FORMAT_LABEL[doc.format] ?? doc.format.toUpperCase()}</Badge>}
                    {doc.ocr_pages > 0 && (
                      <Badge tone="warn">
                        Scan · {doc.ocr_pages} page{doc.ocr_pages === 1 ? '' : 's'} read by OCR
                        {doc.ocr_confidence !== null ? `, ${Math.round(doc.ocr_confidence * 100)}% confidence` : ''}
                      </Badge>
                    )}
                  </div>
                )}
                {doc.notes?.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-[12px] text-muted">
                    {doc.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                )}
                {doc.error && <p className="mt-0.5 text-[12px] text-bad">{doc.error}</p>}
              </div>
              <Badge tone={READ[doc.read_status]?.tone ?? 'neutral'} dot>
                {READ[doc.read_status]?.label ?? doc.read_status}
              </Badge>
              {/* Quarantine: a file opens only after the sandboxed reader has read it (S-04). */}
              {doc.mime && doc.read_status === 'read' ? (
                <Button size="sm" icon="external" onClick={() => open(doc.id)}>
                  Open
                </Button>
              ) : null}
              {canAct && ['failed', 'needs_manual'].includes(doc.read_status) && (
                <label
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-navy px-2.5 text-[13px] font-medium text-white hover:bg-navy-2"
                  onClick={() => setReplaces(doc.id)}
                >
                  <Icon name="upload" size={14} />
                  Upload readable copy
                  <input
                    type="file"
                    accept={UPLOAD_ACCEPT}
                    className="sr-only"
                    onChange={(e) => upload(e.target.files?.[0])}
                  />
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
