import { ScannerUnavailableError } from '@tf/documents';
import { svc } from './infra';
import { DomainError } from './workflow';

/**
 * T-05: every uploaded file is scanned before it is stored. A file with a virus is refused with its name; when the
 * scanner cannot answer, nothing is saved: an unscanned file is never let through. With VIRUS_SCAN=off (the demo)
 * every file passes.
 */
export async function refuseInfected(files: { name: string; body: Uint8Array }[]): Promise<void> {
  for (const f of files) {
    let verdict;
    try {
      verdict = await svc().scanner.scan(f.body);
    } catch (e) {
      if (e instanceof ScannerUnavailableError)
        throw new DomainError(
          'SCANNER_UNAVAILABLE',
          'Virus scanning is not available right now, so nothing was saved. Try again in a few minutes.',
          503,
        );
      throw e;
    }
    if (!verdict.clean)
      throw new DomainError('VIRUS_FOUND', `${f.name} contains a virus (${verdict.virus}) and was not saved.`, 422);
  }
}
