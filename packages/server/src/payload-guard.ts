/**
 * Per-route payload budgets, linear-time JSON nesting depth guards, and
 * counters for rejected API and webhook deliveries.
 */

/** GitHub's documented maximum webhook event payload size (25 MiB). */
export const WEBHOOK_BODY_LIMIT_BYTES = 25 * 1024 * 1024;

/** Default body limit for non-webhook routes (64 KiB). */
export const DEFAULT_API_BODY_LIMIT_BYTES = 64 * 1024;

/** Tight per-route body limit for `POST /v1/scans` (4 KiB). */
export const SCAN_BODY_LIMIT_BYTES = 4 * 1024;

/** Maximum allowed JSON container (`{}` / `[]`) nesting depth. */
export const DEFAULT_MAX_JSON_DEPTH = 64;

export type PayloadRouteScope = 'webhooks' | 'api';
export type PayloadRejectionReason = 'too_large' | 'invalid_signature' | 'depth_exceeded' | 'invalid_json';

export class PayloadRejectedError extends Error {
  readonly reason: PayloadRejectionReason;
  readonly statusCode: 400 | 401 | 413;

  constructor(reason: PayloadRejectionReason, statusCode: 400 | 401 | 413, message: string) {
    super(message);
    this.name = 'PayloadRejectedError';
    this.reason = reason;
    this.statusCode = statusCode;
  }
}

export interface PayloadMetricsSnapshot {
  webhooks: Record<PayloadRejectionReason, number>;
  api: Record<PayloadRejectionReason, number>;
  totalRejected: number;
}

const zeroCounts = (): Record<PayloadRejectionReason, number> => ({
  too_large: 0,
  invalid_signature: 0,
  depth_exceeded: 0,
  invalid_json: 0,
});

export class PayloadMetrics {
  private readonly counts: Record<PayloadRouteScope, Record<PayloadRejectionReason, number>> = {
    webhooks: zeroCounts(),
    api: zeroCounts(),
  };
  private readonly recordedRequests = new WeakSet<object>();

  record(scope: PayloadRouteScope, reason: PayloadRejectionReason, requestKey?: object): void {
    if (requestKey) {
      if (this.recordedRequests.has(requestKey)) return;
      this.recordedRequests.add(requestKey);
    }
    this.counts[scope][reason] += 1;
  }

  snapshot(): PayloadMetricsSnapshot {
    const webhooks = { ...this.counts.webhooks };
    const api = { ...this.counts.api };
    const totalRejected =
      Object.values(webhooks).reduce((a, b) => a + b, 0) + Object.values(api).reduce((a, b) => a + b, 0);
    return { webhooks, api, totalRejected };
  }

  toPrometheus(): string {
    const lines = [
      '# HELP dome_payload_rejected_total Rejected HTTP request payloads by route scope and reason.',
      '# TYPE dome_payload_rejected_total counter',
    ];
    for (const scope of ['webhooks', 'api'] as const) {
      for (const [reason, value] of Object.entries(this.counts[scope])) {
        lines.push(`dome_payload_rejected_total{route="${scope}",reason="${reason}"} ${value}`);
      }
    }
    return `${lines.join('\n')}\n`;
  }
}

/**
 * Constant-length check for `sha256=<64 hex digits>` without backtracking,
 * allowing unauthenticated webhook deliveries to be rejected before buffering.
 */
export function hasValidSignatureHeaderFormat(header: string | string[] | undefined): header is string {
  if (typeof header !== 'string' || header.length !== 71 || !header.startsWith('sha256=')) {
    return false;
  }
  for (let i = 7; i < 71; i++) {
    const c = header.charCodeAt(i);
    const isHex = (c >= 0x30 && c <= 0x39) || (c >= 0x61 && c <= 0x66) || (c >= 0x41 && c <= 0x46);
    if (!isHex) return false;
  }
  return true;
}

/**
 * Single linear-time pass over raw UTF-8 JSON bytes enforcing maximum
 * container (`{}` / `[]`) nesting depth before `JSON.parse` runs.
 */
export function inspectJsonDepth(buf: Uint8Array, maxDepth = DEFAULT_MAX_JSON_DEPTH): number {
  let depth = 0;
  let peakDepth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < buf.length; i++) {
    const b = buf[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (b === 0x5c) {
        escaped = true;
      } else if (b === 0x22) {
        inString = false;
      }
      continue;
    }

    if (b === 0x22) {
      inString = true;
    } else if (b === 0x7b || b === 0x5b) {
      depth += 1;
      if (depth > maxDepth) {
        throw new PayloadRejectedError('depth_exceeded', 400, 'JSON nesting depth limit exceeded');
      }
      if (depth > peakDepth) peakDepth = depth;
    } else if (b === 0x7d || b === 0x5d) {
      depth -= 1;
      if (depth < 0) {
        throw new PayloadRejectedError('invalid_json', 400, 'invalid JSON');
      }
    }
  }
  return peakDepth;
}

export interface BoundedJsonOptions {
  maxBytes: number;
  maxDepth?: number;
}

export function parseBoundedJson(body: Buffer, options: BoundedJsonOptions): unknown {
  if (body.byteLength > options.maxBytes) {
    throw new PayloadRejectedError('too_large', 413, 'payload too large');
  }
  inspectJsonDepth(body, options.maxDepth ?? DEFAULT_MAX_JSON_DEPTH);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new PayloadRejectedError('invalid_json', 400, 'invalid JSON');
  }
}
