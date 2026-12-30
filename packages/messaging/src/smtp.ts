import { createTransport, type Transporter } from 'nodemailer';
import { ProviderDownError, type EmailProvider } from './index';

/** Email over SMTP, for any mail service (T-04, D-015). Off unless EMAIL_MODE=smtp. */
export interface SmtpSettings {
  host: string;
  port: number;
  /** TLS from the first byte (port 465). Otherwise STARTTLS is required before anything is sent. */
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  /** A local mail catcher or test stand-in only: allow a connection without TLS. Never set in production. */
  allowPlainText?: boolean;
}

export class SmtpEmail implements EmailProvider {
  readonly mode = 'smtp' as const;
  private transport: Transporter;

  constructor(private s: SmtpSettings) {
    this.transport = createTransport({
      host: s.host,
      port: s.port,
      secure: s.secure,
      requireTLS: !s.secure && !s.allowPlainText,
      ignoreTLS: Boolean(s.allowPlainText),
      auth: s.user ? { user: s.user, pass: s.pass ?? '' } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
  }

  async send(m: { to: string; subject: string; text: string }): Promise<{ providerId: string }> {
    try {
      const info = await this.transport.sendMail({ from: this.s.from, to: m.to, subject: m.subject, text: m.text });
      return { providerId: `email.smtp.${info.messageId}` };
    } catch (e) {
      throw smtpError(e as Error & { code?: string; responseCode?: number });
    }
  }
}

/**
 * Which failures are worth another try. A server that cannot be reached, a timeout, or a temporary refusal (4xx)
 * is retried; a permanent refusal (5xx, such as an address that does not exist) or a wrong password is not. The
 * messages never repeat the password or the server's whole reply.
 */
export function smtpError(e: Error & { code?: string; responseCode?: number }): Error {
  if (e.code === 'EAUTH') return new Error('The mail server refused the sign-in. Check SMTP_USER and SMTP_PASS.');
  if (e.responseCode && e.responseCode >= 500)
    return new Error(`The mail server refused the message (${e.responseCode})`);
  if (e.responseCode && e.responseCode >= 400)
    return new ProviderDownError(`The mail server is busy (${e.responseCode})`);
  return new ProviderDownError(`The mail server is not answering (${e.code ?? e.name})`);
}
