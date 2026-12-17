import { Queue, Worker } from 'bullmq';
import type { FastifyBaseLogger } from 'fastify';

export type EscalationHandler = (incidentId: string, wave: number) => Promise<void>;

export interface EscalationSchedulerOptions {
  concurrency?: number;
  rateLimitMax?: number;
  rateLimitDurationMs?: number;
}

export class EscalationScheduler {
  private readonly timers = new Map<string, Set<NodeJS.Timeout>>();
  private readonly queue: Queue | null = null;
  private readonly worker: Worker | null = null;
  private handler: EscalationHandler | null = null;

  constructor(
    redisUrl?: string,
    logger?: FastifyBaseLogger,
    options: EscalationSchedulerOptions = {},
  ) {
    if (redisUrl) {
      const connection = { url: redisUrl };
      this.queue = new Queue('incident-escalations', { connection });
      this.worker = new Worker(
        'incident-escalations',
        async (job) => {
          const { incidentId, wave } = job.data as { incidentId: string; wave: number };
          if (this.handler) {
            await this.handler(incidentId, wave);
          }
        },
        {
          connection,
          concurrency: options.concurrency ?? 4,
          limiter: {
            max: options.rateLimitMax ?? 40,
            duration: options.rateLimitDurationMs ?? 1000,
          },
        },
      );

      this.worker.on('failed', (job, err) => {
        logger?.error({ err, jobId: job?.id }, 'Escalation job failed');
      });
    }
  }

  setHandler(handler: EscalationHandler): void {
    this.handler = handler;
  }

  async schedule(
    incidentId: string,
    delaysMs: number[],
    onWaveFallback?: (wave: number) => Promise<void>,
  ): Promise<void> {
    if (this.queue) {
      await Promise.all(
        delaysMs.map((delayMs, idx) => {
          const wave = idx + 1;
          return this.queue!.add(
            'escalate',
            { incidentId, wave },
            {
              jobId: `escalate:${incidentId}:w${wave}`,
              delay: delayMs,
              removeOnComplete: true,
              removeOnFail: 100,
            },
          );
        }),
      );
      return;
    }

    // In-memory fallback for tests when REDIS_URL is unset
    const set = new Set<NodeJS.Timeout>();
    this.timers.set(incidentId, set);

    delaysMs.forEach((delayMs, idx) => {
      const wave = idx + 1;
      const timer = setTimeout(() => {
        set.delete(timer);
        if (set.size === 0) {
          this.timers.delete(incidentId);
        }
        const cb = onWaveFallback
          ? () => onWaveFallback(wave)
          : () => (this.handler ? this.handler(incidentId, wave) : Promise.resolve());
        cb().catch(() => undefined);
      }, delayMs);
      timer.unref();
      set.add(timer);
    });
  }

  async clearIncident(incidentId: string): Promise<void> {
    if (this.queue) {
      await Promise.all(
        [1, 2].map(async (wave) => {
          const job = await this.queue!.getJob(`escalate:${incidentId}:w${wave}`);
          if (job) {
            await job.remove().catch(() => undefined);
          }
        }),
      );
    }

    const set = this.timers.get(incidentId);
    if (!set) return;
    for (const timer of set) {
      clearTimeout(timer);
    }
    this.timers.delete(incidentId);
  }

  async close(): Promise<void> {
    for (const set of this.timers.values()) {
      for (const timer of set) {
        clearTimeout(timer);
      }
    }
    this.timers.clear();

    if (this.worker) {
      await this.worker.close().catch(() => undefined);
    }
    if (this.queue) {
      await this.queue.close().catch(() => undefined);
    }
  }
}
