import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ALL_RULES, isIndicatorRule, ruleMeta, type RuleMeta, type Severity } from '@dome-security/engine';
import { UsageError, type Io } from '../io.js';

const SEVERITIES: readonly Severity[] = ['info', 'review', 'block'];

const COLORS: Record<Severity | 'bold' | 'dim' | 'reset', string> = {
  block: '\u001b[31;1m',
  review: '\u001b[33;1m',
  info: '\u001b[37m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  reset: '\u001b[0m',
};

export const EXPLAIN_HELP = `Usage:
  dome explain <RULE-ID|reasonKey> [--no-color]
  dome explain --report <report.json> --finding <n> [--no-color]

Prints offline rule documentation (summary, why it matters, reasons, known
false positives, how to accept a reviewed finding, and references) directly
from bundled rule metadata. Output contains only fixed rule text.

Options:
  --report <file>    Read a previous Dome JSON report
  --finding <n>      1-based finding index in --report to explain
  --no-color         Disable colors
`;

/** Bounded Levenshtein edit distance for suggesting the closest rule ID or reason key. */
export function editDistance(a: string, b: string): number {
  const s = a.slice(0, 128).toLowerCase();
  const t = b.slice(0, 128).toLowerCase();
  const prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  const curr = new Array<number>(t.length + 1).fill(0);
  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j]!;
  }
  return prev[t.length]!;
}

export function suggestIdentifier(query: string): string | undefined {
  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const { meta } of ALL_RULES) {
    candidates.push(meta.id);
    seen.add(meta.id);
    for (const key of Object.keys(meta.reasons)) {
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(key);
      }
    }
  }
  let best: string | undefined;
  let bestScore = Infinity;
  for (const cand of candidates) {
    const d = editDistance(query, cand);
    if (d < bestScore) {
      bestScore = d;
      best = cand;
    }
  }
  const threshold = Math.max(3, Math.ceil(Math.max(query.length, best?.length ?? 0) * 0.5));
  return best !== undefined && bestScore <= threshold ? best : undefined;
}

interface ResolvedTarget {
  meta: RuleMeta;
  reasonKey?: string;
}

export function resolveQuery(raw: string): ResolvedTarget[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  // Support qualified `<RULE-ID>:<reasonKey>` lookup as well as `<RULE-ID>` or `<reasonKey>`.
  const colon = trimmed.indexOf(':');
  if (colon > 0) {
    const idPart = trimmed.slice(0, colon).toUpperCase();
    const keyPart = trimmed.slice(colon + 1);
    const byId = ALL_RULES.find((r) => r.meta.id.toUpperCase() === idPart)?.meta;
    if (byId && Object.prototype.hasOwnProperty.call(byId.reasons, keyPart)) {
      return [{ meta: byId, reasonKey: keyPart }];
    }
    return [];
  }

  const upper = trimmed.toUpperCase();
  const exactRule = ALL_RULES.find((r) => r.meta.id.toUpperCase() === upper)?.meta;
  if (exactRule) return [{ meta: exactRule }];

  const byReason: ResolvedTarget[] = [];
  for (const { meta } of ALL_RULES) {
    const matchedKey = Object.keys(meta.reasons).find((k) => k.toLowerCase() === trimmed.toLowerCase());
    if (matchedKey !== undefined) byReason.push({ meta, reasonKey: matchedKey });
  }
  return byReason;
}

export interface RenderExplainOptions {
  color?: boolean;
  reasonKey?: string;
  gradingLines?: readonly string[];
}

export function renderRuleTerminal(meta: RuleMeta, options: RenderExplainOptions = {}): string {
  const c = (k: keyof typeof COLORS, s: string) => (options.color ? `${COLORS[k]}${s}${COLORS.reset}` : s);
  const lines: string[] = [];

  lines.push(`${c('bold', `${meta.id}: ${meta.title}`)}`);
  lines.push(`Category: ${meta.category}  |  Default level: ${c(meta.severity, meta.severity.toUpperCase())}`);
  lines.push('');
  lines.push(meta.summary);

  if (options.gradingLines && options.gradingLines.length > 0) {
    lines.push('', c('bold', 'Grading'));
    for (const line of options.gradingLines) lines.push(`  ${line}`);
  }

  lines.push('', c('bold', 'Why it matters'), meta.doc.why);

  lines.push('', c('bold', 'What Dome reports'));
  for (const [key, wording] of Object.entries(meta.reasons)) {
    const marker = options.reasonKey === key ? c('bold', `* [${key}]`) : `- [${key}]`;
    lines.push(`  ${marker} ${wording}`);
  }
  lines.push(`  ${c('dim', 'Reasons are fixed text. A finding never quotes the scanned repository.')}`);

  lines.push('', c('bold', 'False positives'), meta.doc.falsePositives, '');
  const allowGuidance = isIndicatorRule(meta.id)
    ? 'Known-indicator findings cannot be lowered or allowed in .dome.yml.'
    : 'Accept a reviewed finding with a hash-pinned entry in .dome.yml (`dome scan . --explain` prints one). Editing the file invalidates the exception.';
  lines.push(allowGuidance);

  if (meta.doc.references.length > 0) {
    lines.push('', c('bold', 'References'));
    for (const ref of meta.doc.references) {
      lines.push(`  - ${ref.title}: ${c('dim', ref.url)}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function explainReportFinding(rawJson: string, indexArg: string, color: boolean): string {
  if (!/^\d+$/.test(indexArg)) throw new UsageError('--finding must be a positive 1-based integer');
  const index1 = Number(indexArg);
  if (!Number.isSafeInteger(index1) || index1 < 1) throw new UsageError('--finding must be >= 1');

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new UsageError('could not parse --report as JSON');
  }
  const findings = (parsed as { findings?: unknown })?.findings;
  if (!Array.isArray(findings)) throw new UsageError('--report JSON does not contain a findings array');
  if (index1 > findings.length) {
    throw new UsageError(`finding ${index1} is out of range (report has ${findings.length} finding(s))`);
  }

  const rawFinding = findings[index1 - 1] as Record<string, unknown> | null;
  const ruleId = typeof rawFinding?.ruleId === 'string' ? rawFinding.ruleId : '';
  const meta = ruleMeta(ruleId);
  if (!meta) {
    const hint = ruleId ? suggestIdentifier(ruleId) : undefined;
    throw new UsageError(hint ? `report finding has an unknown ruleId (did you mean ${hint}?)` : 'report finding has an unknown ruleId');
  }

  // Only emit fixed text from RuleMeta and validated enum/boolean/rule-id fields — never raw strings from report.json.
  const rawReasonKey = typeof rawFinding?.reasonKey === 'string' ? rawFinding.reasonKey : undefined;
  const validReasonKey = rawReasonKey && Object.prototype.hasOwnProperty.call(meta.reasons, rawReasonKey) ? rawReasonKey : undefined;
  const rawSev = rawFinding?.severity;
  const gradedSeverity: Severity = SEVERITIES.includes(rawSev as Severity) ? (rawSev as Severity) : meta.severity;
  const related = Array.isArray(rawFinding?.relatedRules)
    ? rawFinding.relatedRules.filter((id): id is string => typeof id === 'string' && ruleMeta(id) !== undefined)
    : [];
  const status = rawFinding?.fixture === true ? 'fixture (does not affect verdict)' : rawFinding?.allowed === true ? 'allowed by hash-pinned .dome.yml entry' : 'active';

  const gradingLines: string[] = [
    `Finding #${index1} of ${findings.length}`,
    `Default level: ${meta.severity.toUpperCase()} -> Graded level: ${gradedSeverity.toUpperCase()}`,
    `Disposition: ${status}`,
  ];
  if (validReasonKey) gradingLines.push(`Matched reason [${validReasonKey}]: ${meta.reasons[validReasonKey]}`);
  if (related.length > 0) gradingLines.push(`Combined with: ${related.join(', ')}`);

  return renderRuleTerminal(meta, { color, reasonKey: validReasonKey, gradingLines });
}

export async function runExplain(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      report: { type: 'string' },
      finding: { type: 'string' },
      'no-color': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    io.stdout(EXPLAIN_HELP);
    return 0;
  }
  const color = io.isTty && !values['no-color'] && !io.env.NO_COLOR;

  if (values.report !== undefined || values.finding !== undefined) {
    if (!values.report || values.finding === undefined) throw new UsageError('pass both --report <file> and --finding <n>');
    if (positionals.length > 0) throw new UsageError('do not combine <RULE-ID> with --report');
    const raw = await readFile(path.resolve(io.cwd, values.report), 'utf8').catch(() => {
      throw new UsageError(`cannot read report file: ${values.report}`);
    });
    io.stdout(explainReportFinding(raw, values.finding, color));
    return 0;
  }

  if (positionals.length !== 1) throw new UsageError('dome explain takes <RULE-ID|reasonKey> or --report <file> --finding <n>');
  const query = positionals[0]!;
  const targets = resolveQuery(query);
  if (targets.length === 0) {
    const suggestion = suggestIdentifier(query);
    throw new UsageError(suggestion ? `unknown rule or reason: ${query} (did you mean ${suggestion}?)` : `unknown rule or reason: ${query}`);
  }

  io.stdout(targets.map((t) => renderRuleTerminal(t.meta, { color, reasonKey: t.reasonKey })).join('\n'));
  return 0;
}
