import { parseArgs } from 'node:util';
import { ALL_RULES, ruleCatalog, type Category, type Severity } from '@dome-security/engine';
import { UsageError, type Io } from '../io.js';

const CATEGORIES: readonly Category[] = ['autorun', 'payload', 'intel', 'stellar'];
const FORMATS = ['text', 'json'] as const;

const COLORS: Record<Severity | 'bold' | 'dim' | 'reset', string> = {
  block: '\u001b[31;1m',
  review: '\u001b[33;1m',
  info: '\u001b[37m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  reset: '\u001b[0m',
};

export const RULES_HELP = `Usage: dome rules list [options]

Lists bundled detection rules from offline rule metadata.

Options:
  --category <cat>   Filter by category: autorun, payload, intel or stellar
  --format <fmt>     text (default) or json
  --no-color         Disable colors
`;

export async function runRules(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      category: { type: 'string' },
      format: { type: 'string', default: 'text' },
      'no-color': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [sub, ...extra] = positionals;
  if (values.help || !sub) {
    io.stdout(RULES_HELP);
    return values.help ? 0 : 64;
  }
  if (sub !== 'list') throw new UsageError(`unknown rules command: ${sub}`);
  if (extra.length > 0) throw new UsageError('dome rules list takes no positional arguments');

  const category = values.category as Category | undefined;
  if (category !== undefined && !CATEGORIES.includes(category)) {
    throw new UsageError(`unknown --category: ${category} (expected ${CATEGORIES.join(', ')})`);
  }
  const format = values.format as (typeof FORMATS)[number];
  if (!FORMATS.includes(format)) {
    throw new UsageError(`unknown --format: ${values.format} (expected text or json)`);
  }

  if (format === 'json') {
    const catalog = ruleCatalog();
    const filtered = category ? { ...catalog, rules: catalog.rules.filter((r) => r.category === category) } : catalog;
    io.stdout(`${JSON.stringify(filtered, null, 2)}\n`);
    return 0;
  }

  const color = io.isTty && !values['no-color'] && !io.env.NO_COLOR;
  const c = (k: keyof typeof COLORS, s: string) => (color ? `${COLORS[k]}${s}${COLORS.reset}` : s);
  const rules = category ? ALL_RULES.filter((r) => r.meta.category === category) : ALL_RULES;
  const lines: string[] = [c('dim', `${'ID'.padEnd(14)}  ${'CATEGORY'.padEnd(9)}  ${'LEVEL'.padEnd(6)}  TITLE`)];
  for (const { meta } of rules) {
    lines.push(
      `${c('bold', meta.id.padEnd(14))}  ${meta.category.padEnd(9)}  ${c(meta.severity, meta.severity.toUpperCase().padEnd(6))}  ${meta.title}`,
    );
  }
  io.stdout(`${lines.join('\n')}\n`);
  return 0;
}
