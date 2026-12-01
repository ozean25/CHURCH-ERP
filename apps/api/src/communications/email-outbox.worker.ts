import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../database/prisma.service';

export const EMAIL_BATCH_SIZE = 20;
const DEFAULT_INTERVAL_SECONDS = 30;

type ClaimedEmail = { id: string; email: string; subject: string; body_text: string; attempts: number };
export type PassResult = { claimed: number; sent: number; failed: number; skippedForConfiguration?: boolean };

/** A short, address-free description of a delivery failure for the outbox row and logs. */
export function describeDeliveryError(error: unknown): string {
  const read = (key: string) =>
    typeof error === 'object' && error !== null && key in error ? (error as Record<string, unknown>)[key] : undefined;
  const code = read('code');
  const responseCode = read('responseCode');
  const command = read('command');
  const parts = [
    typeof code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(code) ? code.toUpperCase() : 'UNKNOWN',
    typeof responseCode === 'number' && Number.isInteger(responseCode) ? String(responseCode) : null,
    typeof command === 'string' && ['CONN', 'AUTH', 'MAIL', 'RCPT', 'DATA'].includes(command) ? command : null,
  ];
  return parts.filter(Boolean).join(' ');
}

/**
 * Sends the email outbox (DEC-117): one message per recipient. Messages are claimed through the database, which locks them
 * (several API instances never send the same message), counts the attempt,
 * backs off exponentially and gives up after five attempts; recipients who
 * turned that category off are skipped there (DEC-119). Passes never overlap.
 * A message is sent once, except in the rare case where it was sent but
 * recording that failed: it is then retried after its backoff (logged as
 * email.worker.complete_failed).
 * Set EMAIL_WORKER=off to disable, EMAIL_WORKER_INTERVAL_SECONDS to tune.
 */
@Injectable()
export class EmailOutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailOutboxWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<PassResult> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    if ((this.config.get<string>('EMAIL_WORKER') ?? '').toLowerCase() === 'off') return;
    const seconds = Number(this.config.get<string>('EMAIL_WORKER_INTERVAL_SECONDS') ?? DEFAULT_INTERVAL_SECONDS);
    const interval = Number.isFinite(seconds) && seconds >= 1 ? Math.min(seconds, 3600) * 1000 : DEFAULT_INTERVAL_SECONDS * 1000;
    this.timer = setInterval(() => void this.runOnce(), interval);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }

  /** One pass; concurrent calls share the pass already running. */
  runOnce(): Promise<PassResult> {
    if (!this.running) {
      this.running = this.pass().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async pass(): Promise<PassResult> {
    const smtpUrl = this.config.get<string>('SMTP_URL');
    const from = this.config.get<string>('EMAIL_FROM');
    // Check before claiming, so an unconfigured server never uses up attempts.
    if (!smtpUrl || !from) {
      this.logger.warn(JSON.stringify({ event: 'email.worker.unconfigured', missing: !smtpUrl ? 'SMTP_URL' : 'EMAIL_FROM' }));
      return { claimed: 0, sent: 0, failed: 0, skippedForConfiguration: true };
    }

    let claimed: ClaimedEmail[];
    try {
      claimed = await this.prisma.$queryRaw<ClaimedEmail[]>`
        SELECT * FROM "email_outbox_claim"(${EMAIL_BATCH_SIZE}::integer)
      `;
    } catch (error) {
      this.logger.error(JSON.stringify({ event: 'email.worker.claim_failed', error: error instanceof Error ? error.name : 'Unknown' }));
      return { claimed: 0, sent: 0, failed: 0 };
    }
    if (claimed.length === 0) return { claimed: 0, sent: 0, failed: 0 };

    const transport = nodemailer.createTransport(smtpUrl);
    let sent = 0;
    let failed = 0;
    try {
      for (const message of claimed) {
        try {
          await transport.sendMail({ from, to: message.email, subject: message.subject, text: message.body_text });
          await this.complete(message.id, true, null);
          sent += 1;
        } catch (error) {
          failed += 1;
          await this.complete(message.id, false, describeDeliveryError(error));
        }
      }
    } finally {
      transport.close();
    }
    this.logger.log(JSON.stringify({ event: 'email.worker.pass', claimed: claimed.length, sent, failed }));
    return { claimed: claimed.length, sent, failed };
  }

  private async complete(id: string, sent: boolean, error: string | null) {
    try {
      await this.prisma.$executeRaw`SELECT "email_outbox_complete"(${id}::uuid, ${sent}, ${error}::text)`;
    } catch (failure) {
      // The claim already counted the attempt; the message will be retried
      // after its backoff, or given up after five attempts.
      this.logger.error(JSON.stringify({ event: 'email.worker.complete_failed', error: failure instanceof Error ? failure.name : 'Unknown' }));
    }
  }
}
