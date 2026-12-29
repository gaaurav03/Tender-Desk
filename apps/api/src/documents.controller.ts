import { Controller, Get, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { DomainError, svc } from '@tf/core';
import { db, one } from '@tf/db';
import { AllowGuest, fileToken, parse, readFileToken, Public } from './http';
import { documentCsp } from './security-headers';

/**
 * Quarantine (S-04): a file is opened only after the sandboxed reader has read it. Until then it may be anything,
 * so nobody's browser gets it; a file that could not be read stays closed and is opened from the portal instead.
 */
function assertReleased(readStatus: string) {
  if (readStatus === 'read') return;
  if (readStatus === 'failed' || readStatus === 'needs_manual')
    throw new DomainError(
      'QUARANTINED',
      'This file could not be read safely, so it is not opened here. Open it on the portal.',
      409,
    );
  throw new DomainError('QUARANTINED', 'This file is still being checked. It opens once it has been read safely.', 409);
}

/** Opening tender documents: signed links, the file itself, and page images for the evidence viewer. */
@Controller()
export class DocumentsController {
  // ---------- documents ----------

  /** Returns a link that expires in 10 minutes. */
  @AllowGuest()
  @Get('documents/:id/link')
  async docLink(@Param('id', ParseUUIDPipe) id: string) {
    const d = await one<{ storage_key: string | null; read_status: string }>(
      db(),
      'select storage_key, read_status from documents where id = $1',
      [id],
    );
    if (!d?.storage_key) throw new DomainError('NOT_FOUND', 'This document has no stored file', 404);
    assertReleased(d.read_status);
    return { url: `/api/files/${fileToken(id)}`, expiresInSeconds: 600 };
  }

  /** The token is the credential; the link opens in a new tab or the PDF viewer. */
  @Public()
  @Get('files/:token')
  async file(@Param('token') token: string, @Res() res: Response) {
    const id = readFileToken(token);
    if (!id)
      throw new DomainError(
        'LINK_EXPIRED',
        'This file link has expired. Open the document again from the tender page.',
        410,
      );
    const d = await one<{ storage_key: string; file_name: string; mime: string | null; read_status: string }>(
      db(),
      'select storage_key, file_name, mime, read_status from documents where id = $1',
      [id],
    );
    if (!d) throw new DomainError('NOT_FOUND', 'Document not found', 404);
    assertReleased(d.read_status);
    const body = await svc().files.get(d.storage_key);
    // PDFs and images open in the browser; Word, Excel and ZIP files download. Never served as HTML.
    const type = ({ pdf: 'application/pdf', png: 'image/png', jpeg: 'image/jpeg' } as Record<string, string>)[
      d.mime ?? ''
    ];
    res.setHeader('content-type', type ?? 'application/octet-stream');
    if (type) res.setHeader('content-security-policy', documentCsp(type));
    res.setHeader(
      'content-disposition',
      `${type ? 'inline' : 'attachment'}; filename="${d.file_name.replace(/["\r\n]/g, '')}"`,
    );
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.send(body);
  }

  /** Page text for the evidence viewer (never raw portal HTML). */
  @AllowGuest()
  @Get('documents/:id/pages/:page')
  async page(@Param('id', ParseUUIDPipe) id: string, @Param('page') page: string) {
    const n = parse(z.coerce.number().int().positive().max(100_000), page);
    const row = await one<{ text: string; method: string; label: string | null; confidence: number | null }>(
      db(),
      'select text, method, label, confidence from document_pages where document_id = $1 and page = $2',
      [id, n],
    );
    const meta = await one<{ file_name: string; pages: number | null; format: string | null }>(
      db(),
      'select file_name, pages, format from documents where id = $1',
      [id],
    );
    if (!row || !meta) throw new DomainError('NOT_FOUND', 'Page not found', 404);
    return {
      page: n,
      pages: meta.pages,
      fileName: meta.file_name,
      format: meta.format,
      text: row.text,
      method: row.method,
      label: row.label,
      confidence: row.confidence,
    };
  }
}
