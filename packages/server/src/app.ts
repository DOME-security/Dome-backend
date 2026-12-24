import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance, type RouteOptions } from 'fastify';
import {
  DEFAULT_API_BODY_LIMIT_BYTES,
  DEFAULT_MAX_JSON_DEPTH,
  PayloadMetrics,
  PayloadRejectedError,
  WEBHOOK_BODY_LIMIT_BYTES,
  parseBoundedJson,
} from './payload-guard.js';
import { indicatorRoutes } from './routes/indicators.js';
import { repoRoutes } from './routes/repos.js';
import { scanRoutes } from './routes/scans.js';
import { webhookRoutes } from './routes/webhooks.js';
import type { Store } from './store/types.js';

declare module 'fastify' {
  interface FastifyInstance {
    payloadMetrics: PayloadMetrics;
  }
}

export interface AppOptions {
  store: Store;
  webhookSecret?: string;
  corsOrigins?: string[];
  trustProxy?: boolean;
  scanRateLimitPerMinute?: number;
  /** False on deployments that run no scan workers: POST /v1/scans then answers 503 instead of queueing forever. */
  scansEnabled?: boolean;
  logger?: boolean;
  /** Maximum JSON container nesting depth across API and webhook routes (default: 64). */
  maxJsonDepth?: number;
  /** Per-route body size cap in bytes for `/v1/webhooks/github` (default: 25 MiB). */
  webhookBodyLimitBytes?: number;
  /** Rejected payload counter registry exposed as `app.payloadMetrics`. */
  payloadMetrics?: PayloadMetrics;
  /** Optional observer invoked only after webhook HMAC passes and right before JSON parsing. */
  onWebhookJsonParse?: (byteLength: number) => void;
  /** Called for every route as it is registered; the OpenAPI generator uses it. */
  onRoute?: (route: RouteOptions) => void;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const maxJsonDepth = options.maxJsonDepth ?? DEFAULT_MAX_JSON_DEPTH;
  const metrics = options.payloadMetrics ?? new PayloadMetrics();

  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? false,
    bodyLimit: DEFAULT_API_BODY_LIMIT_BYTES,
    // Reject unexpected fields instead of silently dropping them.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: 'array' } },
  });

  app.decorate('payloadMetrics', metrics);

  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    try {
      const parsed = parseBoundedJson(body as Buffer, {
        maxBytes: DEFAULT_API_BODY_LIMIT_BYTES,
        maxDepth: maxJsonDepth,
      });
      done(null, parsed);
    } catch (err) {
      if (err instanceof PayloadRejectedError) {
        metrics.record('api', err.reason, req);
      }
      done(err as Error, undefined);
    }
  });

  if (options.onRoute) app.addHook('onRoute', options.onRoute);
  await app.register(rateLimit, { global: false });

  const origins = new Set(options.corsOrigins ?? []);
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (origin && origins.has(origin)) {
      reply.header('access-control-allow-origin', origin).header('vary', 'origin');
      if (req.method === 'OPTIONS') {
        reply
          .header('access-control-allow-methods', 'GET, POST')
          .header('access-control-allow-headers', 'content-type')
          .header('access-control-max-age', '600')
          .code(204)
          .send();
      }
    }
  });
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('cache-control', 'no-store');
  });

  app.setErrorHandler((error: FastifyError | PayloadRejectedError, req, reply) => {
    const scope = req.url.startsWith('/v1/webhooks/') ? 'webhooks' : 'api';
    if (error instanceof PayloadRejectedError) {
      metrics.record(scope, error.reason, req);
      return reply.code(error.statusCode).send({ error: error.message });
    }
    const fastifyErr = error as FastifyError;
    const status = fastifyErr.statusCode ?? 500;
    if (status === 413 || fastifyErr.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      metrics.record(scope, 'too_large', req);
      return reply.code(413).send({ error: 'payload too large' });
    }
    if (fastifyErr.code === 'FST_ERR_CTP_INVALID_JSON_BODY' || fastifyErr.code === 'FST_ERR_CTP_EMPTY_JSON_BODY') {
      metrics.record(scope, 'invalid_json', req);
      return reply.code(400).send({ error: 'invalid JSON' });
    }
    if (status >= 500) req.log.error(error);
    return reply.code(status).send({ error: status >= 500 ? 'internal error' : error.message });
  });

  app.get(
    '/healthz',
    {
      schema: {
        summary: 'Liveness check',
        tags: ['meta'],
        response: { 200: { type: 'object', required: ['ok'], properties: { ok: { type: 'boolean' } } } },
      },
    },
    async () => ({ ok: true }),
  );
  scanRoutes(app, options.store, options.scanRateLimitPerMinute ?? 10, options.scansEnabled ?? true);
  repoRoutes(app, options.store);
  indicatorRoutes(app, options.store);
  webhookRoutes(app, options.store, options.webhookSecret, {
    bodyLimitBytes: options.webhookBodyLimitBytes ?? WEBHOOK_BODY_LIMIT_BYTES,
    maxJsonDepth,
    metrics,
    onJsonParse: options.onWebhookJsonParse,
  });
  return app;
}
