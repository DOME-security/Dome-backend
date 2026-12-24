import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import {
  DEFAULT_MAX_JSON_DEPTH,
  SCAN_BODY_LIMIT_BYTES,
  WEBHOOK_BODY_LIMIT_BYTES,
  inspectJsonDepth,
  parseBoundedJson,
} from './payload-guard.js';
import { MemoryStore } from './store/memory.js';

const SECRET = 'webhook-payload-guard-secret';
const sha = (c: string) => c.repeat(40);
const repository = { clone_url: 'https://github.com/dome-security/dome-backend.git', private: false, default_branch: 'main' };

function signRaw(body: Buffer | string, secret = SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

/** Generates a realistic >= 10 MiB GitHub push webhook JSON buffer. */
function buildLargePushPayloadBuffer(targetBytes: number): Buffer {
  const chunk = 'docs/large-push/' + 'a'.repeat(980) + '.md';
  const modified: string[] = [];
  const count = Math.ceil(targetBytes / 1005);
  for (let i = 0; i < count; i++) modified.push(`${chunk}-${i}`);
  return Buffer.from(
    JSON.stringify({
      ref: 'refs/heads/main',
      after: sha('a'),
      repository,
      commits: [{ id: sha('a'), message: 'bulk docs sync', modified }],
    }),
    'utf8',
  );
}

describe('webhook and API payload cost caps (#131)', () => {
  let store: MemoryStore;
  let app: FastifyInstance;
  let jsonParseCalls: number[];

  beforeEach(async () => {
    store = new MemoryStore();
    jsonParseCalls = [];
    app = await buildApp({
      store,
      webhookSecret: SECRET,
      onWebhookJsonParse: (bytes) => jsonParseCalls.push(bytes),
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it('accepts a legitimate signed 10 MiB GitHub push webhook payload', async () => {
    const tenMiB = 10 * 1024 * 1024;
    const rawBody = buildLargePushPayloadBuffer(tenMiB);
    expect(rawBody.byteLength).toBeGreaterThanOrEqual(tenMiB);
    expect(WEBHOOK_BODY_LIMIT_BYTES).toBe(25 * 1024 * 1024);

    const res = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'push',
        'x-hub-signature-256': signRaw(rawBody),
      },
      payload: rawBody,
    });

    expect(res.statusCode).toBe(202);
    const { scan } = res.json() as { scan: string };
    expect(scan).toBeTruthy();
    expect(store.scans.get(scan)).toMatchObject({ owner: 'dome-security', repo: 'dome-backend', headSha: sha('a'), source: 'webhook' });
    expect(jsonParseCalls).toEqual([rawBody.byteLength]);
    expect(app.payloadMetrics.snapshot().totalRejected).toBe(0);
  });

  it('rejects unsigned and bad-HMAC 10 MiB webhook bodies without invoking JSON parsing', async () => {
    const rawBody = buildLargePushPayloadBuffer(10 * 1024 * 1024);

    // 1. Missing X-Hub-Signature-256 header: rejected in onRequest before body buffering/parsing
    const unsignedRes = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/github',
      headers: { 'content-type': 'application/json', 'x-github-event': 'push' },
      payload: rawBody,
    });
    expect(unsignedRes.statusCode).toBe(401);

    // 2. Malformed signature header: rejected in onRequest before body buffering/parsing
    const malformedRes = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'push',
        'x-hub-signature-256': 'sha256=not-hex',
      },
      payload: rawBody,
    });
    expect(malformedRes.statusCode).toBe(401);

    // 3. Valid-format wrong HMAC over 10 MiB body: rejected before JSON parsing
    const badHmacRes = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'push',
        'x-hub-signature-256': signRaw(rawBody, 'wrong-secret'),
      },
      payload: rawBody,
    });
    expect(badHmacRes.statusCode).toBe(401);

    expect(jsonParseCalls).toEqual([]);
    expect(store.scans.size).toBe(0);
    expect(app.payloadMetrics.snapshot().webhooks.invalid_signature).toBe(3);
  });

  it('rejects deeply nested JSON safely on both webhooks and API routes without stack overflow', async () => {
    const deepDepth = 5_000;
    const nestedWebhook = Buffer.from('['.repeat(deepDepth) + ']'.repeat(deepDepth), 'utf8');

    const webhookRes = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'push',
        'x-hub-signature-256': signRaw(nestedWebhook),
      },
      payload: nestedWebhook,
    });
    expect(webhookRes.statusCode).toBe(400);
    expect(webhookRes.json().error).toMatch(/nesting depth/i);

    const nestedApi = '{"a":'.repeat(200) + '1' + '}'.repeat(200);
    const apiRes = await app.inject({
      method: 'POST',
      url: '/v1/scans',
      headers: { 'content-type': 'application/json' },
      payload: nestedApi,
    });
    expect(apiRes.statusCode).toBe(400);
    expect(apiRes.json().error).toMatch(/nesting depth/i);

    // Brackets inside string literals must never trigger false depth rejections
    const bracketsInString = Buffer.from(JSON.stringify({ note: '['.repeat(500) + '{'.repeat(500) + '\\"[[[' }), 'utf8');
    expect(inspectJsonDepth(bracketsInString, DEFAULT_MAX_JSON_DEPTH)).toBe(1);
    expect(parseBoundedJson(bracketsInString, { maxBytes: 4096 })).toEqual({
      note: '['.repeat(500) + '{'.repeat(500) + '\\"[[[',
    });

    const snap = app.payloadMetrics.snapshot();
    expect(snap.webhooks.depth_exceeded).toBe(1);
    expect(snap.api.depth_exceeded).toBe(1);
  });

  it('enforces route-specific body limits (25 MiB webhook, 4 KiB scan API) and records metrics', async () => {
    const overScanLimit = JSON.stringify({
      url: 'https://github.com/dome-security/dome-backend',
      ref: 'a'.repeat(SCAN_BODY_LIMIT_BYTES + 256),
    });
    const scanTooLarge = await app.inject({
      method: 'POST',
      url: '/v1/scans',
      headers: { 'content-type': 'application/json' },
      payload: overScanLimit,
    });
    expect(scanTooLarge.statusCode).toBe(413);
    expect(scanTooLarge.json()).toEqual({ error: 'payload too large' });

    const cappedApp = await buildApp({
      store,
      webhookSecret: SECRET,
      webhookBodyLimitBytes: 1024,
    });
    const overWebhookCap = Buffer.from(JSON.stringify({ pad: 'x'.repeat(2048) }), 'utf8');
    const webhookTooLarge = await cappedApp.inject({
      method: 'POST',
      url: '/v1/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'push',
        'x-hub-signature-256': signRaw(overWebhookCap),
      },
      payload: overWebhookCap,
    });
    expect(webhookTooLarge.statusCode).toBe(413);
    expect(cappedApp.payloadMetrics.snapshot().webhooks.too_large).toBe(1);
    await cappedApp.close();

    const invalidWebhookJson = Buffer.from('{"broken":', 'utf8');
    const badJsonRes = await app.inject({
      method: 'POST',
      url: '/v1/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'push',
        'x-hub-signature-256': signRaw(invalidWebhookJson),
      },
      payload: invalidWebhookJson,
    });
    expect(badJsonRes.statusCode).toBe(400);

    const snap = app.payloadMetrics.snapshot();
    expect(snap.api.too_large).toBe(1);
    expect(snap.webhooks.invalid_json).toBe(1);
    const prom = app.payloadMetrics.toPrometheus();
    expect(prom).toContain('dome_payload_rejected_total{route="api",reason="too_large"} 1');
    expect(prom).toContain('dome_payload_rejected_total{route="webhooks",reason="invalid_json"} 1');
  });
});
