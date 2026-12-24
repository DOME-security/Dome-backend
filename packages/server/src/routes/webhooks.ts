import type { FastifyInstance } from 'fastify';
import { scanForEvent, verifySignature } from '../github.js';
import {
  DEFAULT_MAX_JSON_DEPTH,
  PayloadMetrics,
  PayloadRejectedError,
  WEBHOOK_BODY_LIMIT_BYTES,
  hasValidSignatureHeaderFormat,
  parseBoundedJson,
} from '../payload-guard.js';
import { errorSchema } from '../schemas.js';
import type { Store } from '../store/types.js';

export interface WebhookRouteOptions {
  bodyLimitBytes?: number;
  maxJsonDepth?: number;
  metrics?: PayloadMetrics;
  onJsonParse?: (byteLength: number) => void;
}

export function webhookRoutes(
  app: FastifyInstance,
  store: Store,
  secret: string | undefined,
  routeOptions: WebhookRouteOptions = {},
): void {
  const bodyLimit = routeOptions.bodyLimitBytes ?? WEBHOOK_BODY_LIMIT_BYTES;
  const maxDepth = routeOptions.maxJsonDepth ?? DEFAULT_MAX_JSON_DEPTH;
  const metrics = routeOptions.metrics ?? new PayloadMetrics();

  app.register(async (scoped) => {
    // Reject unconfigured, oversized Content-Length, or missing/malformed signatures
    // in `onRequest` before Fastify reads or buffers the request body stream.
    scoped.addHook('onRequest', async (req, reply) => {
      if (!secret) return reply.code(503).send({ error: 'webhooks are not configured' });
      const rawLength = req.headers['content-length'];
      if (typeof rawLength === 'string' && rawLength.length > 0) {
        const declaredLength = Number(rawLength);
        if (Number.isFinite(declaredLength) && declaredLength > bodyLimit) {
          metrics.record('webhooks', 'too_large', req);
          return reply.code(413).send({ error: 'payload too large' });
        }
      }
      if (!hasValidSignatureHeaderFormat(req.headers['x-hub-signature-256'])) {
        metrics.record('webhooks', 'invalid_signature', req);
        return reply.code(401).send({ error: 'invalid signature' });
      }
    });

    // Signatures cover the exact bytes GitHub sent, so keep the raw body up to 25 MiB.
    scoped.removeContentTypeParser('application/json');
    scoped.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit }, (_req, body, done) =>
      done(null, body),
    );

    const accepted = {
      type: 'object',
      properties: { scan: { type: 'string', format: 'uuid' }, ignored: { type: 'string' } },
    } as const;
    const schema = {
      summary: 'GitHub App webhook (push and pull_request events)',
      description: 'Authenticated by the X-Hub-Signature-256 HMAC over the raw body; not for browser clients.',
      tags: ['webhooks'],
      response: { 202: accepted, 400: errorSchema, 401: errorSchema, 413: errorSchema, 503: errorSchema },
    };
    scoped.post('/v1/webhooks/github', { bodyLimit, schema }, async (req, reply) => {
      if (!secret) return reply.code(503).send({ error: 'webhooks are not configured' });
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || !verifySignature(secret, body, req.headers['x-hub-signature-256'] as string | undefined)) {
        metrics.record('webhooks', 'invalid_signature', req);
        return reply.code(401).send({ error: 'invalid signature' });
      }
      routeOptions.onJsonParse?.(body.byteLength);
      let payload: unknown;
      try {
        payload = parseBoundedJson(body, { maxBytes: bodyLimit, maxDepth });
      } catch (err) {
        if (err instanceof PayloadRejectedError) {
          metrics.record('webhooks', err.reason, req);
          return reply.code(err.statusCode).send({ error: err.message });
        }
        metrics.record('webhooks', 'invalid_json', req);
        return reply.code(400).send({ error: 'invalid JSON' });
      }
      const event = String(req.headers['x-github-event'] ?? '');
      const outcome = scanForEvent(event, payload as Parameters<typeof scanForEvent>[1]);
      if (outcome.kind === 'ignored') return reply.code(202).send({ ignored: outcome.reason });
      const { job } = await store.enqueueScan(outcome.scan);
      return reply.code(202).send({ scan: job.id });
    });
  });
}
