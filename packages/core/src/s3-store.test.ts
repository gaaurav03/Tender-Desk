import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeS3Path, S3FileStore, signV4 } from './s3-store';

// T-05 / D-015: the S3-compatible file store. The signer is checked against the worked examples in AWS's S3
// documentation ("Signature Calculations for the Authorization Header: Transferring Payload in a Single Chunk"),
// and the store against a local stand-in that stores what it is sent.

const EXAMPLE_KEYS = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
};
const EMPTY_HASH = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const sha = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('T-05 Signature Version 4 matches AWS worked examples', () => {
  it('T-05 GET Object with a range', () => {
    const auth = signV4({
      method: 'GET',
      path: '/test.txt',
      headers: {
        host: 'examplebucket.s3.amazonaws.com',
        range: 'bytes=0-9',
        'x-amz-content-sha256': EMPTY_HASH,
        'x-amz-date': '20130524T000000Z',
      },
      region: 'us-east-1',
      ...EXAMPLE_KEYS,
    });
    expect(auth).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, ' +
        'SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, ' +
        'Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });

  it('T-05 PUT Object with a body and a key that needs encoding', () => {
    const body = 'Welcome to Amazon S3.';
    expect(sha(body)).toBe('44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072');
    const auth = signV4({
      method: 'PUT',
      path: encodeS3Path('/test$file.text'),
      headers: {
        date: 'Fri, 24 May 2013 00:00:00 GMT',
        host: 'examplebucket.s3.amazonaws.com',
        'x-amz-content-sha256': sha(body),
        'x-amz-date': '20130524T000000Z',
        'x-amz-storage-class': 'REDUCED_REDUNDANCY',
      },
      region: 'us-east-1',
      ...EXAMPLE_KEYS,
    });
    expect(auth).toContain('Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
  });
});

describe('T-05 the S3 file store against a local stand-in', () => {
  const objects = new Map<string, Buffer>();
  const seen: { method: string; url: string; auth: string; hashOk: boolean }[] = [];
  let server: Server;
  let endpoint = '';

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        // The stand-in checks what a real service checks first: the body matches its signed hash.
        const hashOk = req.headers['x-amz-content-sha256'] === sha(body);
        seen.push({ method: req.method!, url: req.url!, auth: String(req.headers.authorization ?? ''), hashOk });
        if (req.url!.startsWith('/locked/')) {
          res.writeHead(403).end('<Error><Code>SignatureDoesNotMatch</Code></Error>');
        } else if (!hashOk) {
          res.writeHead(400).end('<Error><Code>XAmzContentSHA256Mismatch</Code></Error>');
        } else if (req.method === 'PUT') {
          objects.set(req.url!, body);
          res.writeHead(200).end();
        } else if (objects.has(req.url!)) {
          res.writeHead(200).end(objects.get(req.url!));
        } else {
          res.writeHead(404).end('<Error><Code>NoSuchKey</Code><Message>The key does not exist</Message></Error>');
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const store = () =>
    new S3FileStore(
      { endpoint, region: 'ap-south-1', bucket: 'tenders', pathStyle: true, ...EXAMPLE_KEYS },
      () => new Date('2026-12-30T06:00:00Z'),
    );

  it('T-05 stores a file and reads the same bytes back, with signed requests', async () => {
    const bytes = new Uint8Array([37, 80, 68, 70, 0, 255]);
    await store().put('documents/t1/abc123.pdf', bytes);
    expect(Buffer.from(await store().get('documents/t1/abc123.pdf'))).toEqual(Buffer.from(bytes));
    expect(seen.at(-2)).toMatchObject({ method: 'PUT', url: '/tenders/documents/t1/abc123.pdf', hashOk: true });
    expect(seen.at(-1)!.auth).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261230\/ap-south-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
  });

  it('T-05 a missing file is "not found"; a refusal names the status and code, never the keys', async () => {
    await expect(store().get('documents/none.pdf')).rejects.toThrow('File not found: documents/none.pdf');
    const locked = new S3FileStore({
      endpoint,
      region: 'ap-south-1',
      bucket: 'locked',
      pathStyle: true,
      ...EXAMPLE_KEYS,
    });
    const msg = await locked.put('documents/a.pdf', 'x').catch((e: Error) => e.message);
    expect(msg).toBe('File storage refused the upload: 403 SignatureDoesNotMatch');
    expect(msg).not.toContain(EXAMPLE_KEYS.secretAccessKey);
  });

  it('T-05 refuses keys the server would never make', async () => {
    await expect(store().put('../etc/passwd', 'x')).rejects.toThrow('Invalid storage key');
    await expect(store().get('documents/a b.pdf')).rejects.toThrow('Invalid storage key');
  });

  it('T-05 puts the bucket in the host name for AWS (virtual-hosted style)', () => {
    const s = new S3FileStore({
      endpoint: 'https://s3.ap-south-1.amazonaws.com',
      region: 'ap-south-1',
      bucket: 'tenders',
      pathStyle: false,
      ...EXAMPLE_KEYS,
    });
    const t = (s as unknown as { target(k: string): { url: string } }).target('documents/x.pdf');
    expect(t.url).toBe('https://tenders.s3.ap-south-1.amazonaws.com/documents/x.pdf');
  });
});
