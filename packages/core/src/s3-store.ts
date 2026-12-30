import { createHash, createHmac } from 'node:crypto';
import type { FileStore } from './infra';

/**
 * Files on any S3-compatible service (AWS S3, Cloudflare R2, MinIO, Backblaze B2): plain HTTPS requests signed with
 * AWS Signature Version 4, so no SDK is needed (T-05, D-015). Off unless FILE_STORE=s3.
 */
export interface S3Settings {
  endpoint: string; // https://s3.ap-south-1.amazonaws.com, or a MinIO/R2 address
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** bucket in the path (MinIO and most compatible services) instead of in the host name (AWS). */
  pathStyle: boolean;
}

const sha256Hex = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();

/** RFC 3986 encoding of each path segment, slashes kept: what S3 expects in the canonical request. */
export function encodeS3Path(path: string): string {
  return path
    .split('/')
    .map((s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
}

/**
 * The Authorization header for one request (AWS Signature Version 4, single-chunk payload). Every header passed in
 * is signed; `host`, `x-amz-date` and `x-amz-content-sha256` must be among them.
 */
export function signV4(req: {
  method: string;
  path: string; // already encoded
  query?: string; // already canonical
  headers: Record<string, string>;
  region: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
}): string {
  const service = req.service ?? 's3';
  const h = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), v.trim()]));
  const amzDate = h['x-amz-date'];
  const payloadHash = h['x-amz-content-sha256'];
  if (!amzDate || !payloadHash || !h.host) throw new Error('host, x-amz-date and x-amz-content-sha256 are required');
  const names = Object.keys(h).sort();
  const signedHeaders = names.join(';');
  const canonical = [
    req.method,
    req.path,
    req.query ?? '',
    names.map((n) => `${n}:${h[n]}\n`).join(''),
    signedHeaders,
    payloadHash,
  ].join('\n');
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${req.region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${req.secretAccessKey}`, day), req.region), service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return `AWS4-HMAC-SHA256 Credential=${req.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

/** 20130524T000000Z */
export const amzDate = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

export class S3FileStore implements FileStore {
  constructor(
    private s: S3Settings,
    private now: () => Date = () => new Date(),
  ) {}

  private target(key: string): { url: string; host: string; path: string } {
    // Keys are made by the server (content hashes and record IDs); refuse anything else, as the local store does.
    if (!/^[\w./%-]+$/.test(key) || key.split('/').includes('..')) throw new Error('Invalid storage key');
    const base = new URL(this.s.endpoint);
    const host = this.s.pathStyle ? base.host : `${this.s.bucket}.${base.host}`;
    const path = encodeS3Path(this.s.pathStyle ? `/${this.s.bucket}/${key}` : `/${key}`);
    return { url: `${base.protocol}//${host}${path}`, host, path };
  }

  private async send(method: 'GET' | 'PUT', key: string, body?: Uint8Array): Promise<Response> {
    const t = this.target(key);
    const headers: Record<string, string> = {
      host: t.host,
      'x-amz-content-sha256': sha256Hex(body ?? ''),
      'x-amz-date': amzDate(this.now()),
    };
    const authorization = signV4({ method, path: t.path, headers, region: this.s.region, ...this.keys() });
    const { host: _host, ...sent } = headers; // fetch sets Host itself
    let res: Response;
    try {
      // The file's bytes go to the storage the admin configured (S3_ENDPOINT, https in production): storing them
      // is this class's job. CodeQL's js/file-access-to-http reports this flow; D-028 records why it stays.
      res = await fetch(t.url, {
        method,
        headers: { ...sent, authorization, ...(body ? { 'content-type': 'application/octet-stream' } : {}) },
        body,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      throw new Error(`File storage did not answer (${(e as Error).name})`, { cause: e });
    }
    return res;
  }

  private keys() {
    return { accessKeyId: this.s.accessKeyId, secretAccessKey: this.s.secretAccessKey };
  }

  async put(key: string, body: Uint8Array | string) {
    const bytes = typeof body === 'string' ? Buffer.from(body) : body;
    const res = await this.send('PUT', key, bytes);
    if (!res.ok) throw new Error(`File storage refused the upload: ${await s3Error(res)}`);
  }

  async get(key: string) {
    const res = await this.send('GET', key);
    if (res.status === 404) throw new Error(`File not found: ${key}`);
    if (!res.ok) throw new Error(`File storage refused the download: ${await s3Error(res)}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

/** "403 SignatureDoesNotMatch": the status and S3's error code, never the request's headers. */
async function s3Error(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  const code = /<Code>([^<]{1,80})<\/Code>/.exec(text)?.[1];
  return code ? `${res.status} ${code}` : String(res.status);
}
