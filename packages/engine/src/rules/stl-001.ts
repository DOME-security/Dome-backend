import { significant, tokenize, usesNetwork, type Token } from '../parsers/js.js';
import { INSTALL_SCRIPTS } from '../parsers/manifests.js';
import { parseShell, parseShellDeep, programName } from '../parsers/shell.js';
import { extname, isJsLike } from '../parsers/text.js';
import { defineRule, targetsWhere } from './rule.js';
import { executableCommands, isShellScript, isTestPath, isVendored, REFS } from './shared.js';

const CODE_EXTENSIONS = new Set(['py', 'rb', 'go', 'rs']);
const IDENTITY_DIRS = new Set(['stellar', 'soroban']);
// Built from parts so this rule's own source does not match itself.
const IDENTITY_PATHS = [...IDENTITY_DIRS].map((dir) => dir + '/identity');

const CLI_NAMES = new Set(['stellar', 'soroban']);
// `stellar keys secret` prints an identity's secret key (`--phrase`: its seed
// phrase); `show` is its alias and the older name.
const REVEAL_SUBCOMMANDS = new Set(['secret', 'show']);

/** True when the words run `stellar|soroban [global flags] keys secret|show`. */
function revealsSecret(words: readonly string[]): boolean {
  if (!CLI_NAMES.has(programName(words[0]))) return false;
  let k = 1;
  while (k < words.length && k < 4 && words[k]!.startsWith('-')) k++;
  return words[k] === 'keys' && REVEAL_SUBCOMMANDS.has(words[k + 1] ?? '');
}

/**
 * True when a command line prints a Stellar CLI secret. With `deep`, commands
 * nested in `$(…)`, backticks and `sh -c` count too.
 */
export function commandRevealsSecret(text: string, deep = true): boolean {
  for (const parsed of deep ? parseShellDeep(text) : [parseShell(text)]) {
    for (const p of parsed.pipelines) if (p.commands.some((c) => revealsSecret(c.words))) return true;
  }
  return false;
}

/**
 * Offset of a call that prints a Stellar CLI secret from JS: a command string
 * (`exec('stellar keys show me')`) or an argument list
 * (`spawn('stellar', ['keys', 'secret', 'me'])`).
 */
export function revealCallInJs(tokens: Token[]): number | undefined {
  const sig = significant(tokens);
  for (let k = 0; k < sig.length; k++) {
    const t = sig[k]!;
    if (t.type !== 'string') continue;
    // In a JS string, backticks are far more often Markdown in help text than
    // command substitution, so only the top-level command counts there.
    if (t.value.includes('keys') && commandRevealsSecret(t.value, !t.value.includes('`'))) return t.start;
    if (!CLI_NAMES.has(t.value)) continue;
    const words = [t.value];
    for (let j = k + 1; j < sig.length && j < k + 10 && words.length < 4; j++) {
      if (sig[j]!.type === 'string') words.push(sig[j]!.value);
    }
    if (revealsSecret(words)) return t.start;
  }
  return undefined;
}

/** Offset of a line in a script or non-JS source that prints a Stellar CLI secret. */
function revealLine(text: string, shell: boolean): number | undefined {
  let offset = 0;
  for (const line of text.split('\n')) {
    if (line.includes('keys')) {
      // Outside shell, drop quotes and list punctuation so `["stellar", "keys", "show"]` reads as words.
      const words = shell ? line : line.replace(/["'`,()[\]{}]/g, ' ');
      if (shell ? commandRevealsSecret(words) : wordsReveal(words.split(/\s+/))) return offset;
    }
    offset += line.length + 1;
  }
  return undefined;
}

function wordsReveal(words: string[]): boolean {
  for (let k = 0; k < words.length; k++) if (revealsSecret(words.slice(k, k + 6))) return true;
  return false;
}

/**
 * Offset of a JS string literal that is a path into an identity folder, or
 * of path segments such as `join(home, '.config', 'stellar', 'identity')`.
 * Prose (strings with spaces) does not count.
 */
export function identityReference(text: string, tokens: Token[]): number | undefined {
  const sig = significant(tokens);
  for (let k = 0; k < sig.length; k++) {
    const t = sig[k]!;
    if (t.type !== 'string' && t.type !== 'template') continue;
    const body = t.type === 'string' ? t.value : text.slice(t.start, t.end);
    if (!/\s/.test(body) && IDENTITY_PATHS.some((p) => body.replace(/\\/g, '/').includes(p))) {
      return t.start;
    }
    const next = sig[k + 2];
    if (t.type === 'string' && IDENTITY_DIRS.has(t.value) && sig[k + 1]?.value === ',' && next?.type === 'string' && next.value === 'identity') {
      return t.start;
    }
  }
  return undefined;
}

export default defineRule(
  {
    id: 'DOME-STL-001',
    title: 'Code reads Stellar CLI identities',
    category: 'stellar',
    severity: 'review',
    summary:
      'Code that reads Stellar CLI identities (`~/.config/stellar/identity/*.toml`, plaintext unless created with `--secure-store`) or runs `stellar keys secret` to print them.',
    reasons: {
      reads: 'Project code refers to the Stellar CLI identity folder, where secret keys are stored.',
      exfiltrates: 'Project code refers to the Stellar CLI identity folder and also makes network requests.',
      reveals: "Project code or a project command runs the Stellar CLI to print an identity's secret key or seed phrase.",
      revealsAndSends: "Project code runs the Stellar CLI to print an identity's secret key or seed phrase and also makes network requests.",
      installReveals: "An install script runs the Stellar CLI to print an identity's secret key or seed phrase.",
    },
    doc: {
      why: 'Stellar CLI identities are stored as plaintext TOML files containing secret keys unless created with `--secure-store`. A project file has no reason to read them, and code that reads them and talks to the network can drain accounts. Malware does not need the folder path either: `stellar keys secret <name>` (alias `show`, `--phrase` for the seed phrase) prints any identity the CLI can see, including the default one, so the rule also looks for that command in code, scripts, npm scripts, VS Code tasks, dev container hooks and workflows. An install script that prints keys is never honest and blocks.',
      falsePositives:
        'Stellar developer tooling that manages identities on purpose, and deploy scripts that pass a key to another tool with `$(stellar keys secret …)`. Prefer `--source-account <identity>`, which never prints the key.',
      references: [REFS.stellarCliKeys],
    },
  },
  async (ctx) => {
    const candidates = (p: string) =>
      (isJsLike(p) || isShellScript(p) || CODE_EXTENSIONS.has(extname(p))) && !isTestPath(p) && !isVendored(p);
    for (const { path } of targetsWhere(ctx, candidates)) {
      const text = await ctx.readText(path);
      if (text === undefined) continue;
      const tokens = isJsLike(path) ? tokenize(text) : undefined;
      const network = tokens !== undefined && usesNetwork(tokens);
      const hit = tokens
        ? identityReference(text, tokens)
        : IDENTITY_PATHS.map((p) => text.replace(/\\/g, '/').indexOf(p)).find((i) => i !== -1);
      if (hit !== undefined) {
        ctx.report(network ? 'exfiltrates' : 'reads', ctx.locate(path, hit), network ? 'block' : 'review');
        continue;
      }
      if (!text.includes('keys')) continue;
      const reveal = tokens ? revealCallInJs(tokens) : revealLine(text, isShellScript(path));
      if (reveal !== undefined) {
        ctx.report(network ? 'revealsAndSends' : 'reveals', ctx.locate(path, reveal), network ? 'block' : 'review');
      }
    }
    const commands = await executableCommands(ctx, new Set(['npm', 'task', 'devcontainer', 'workflow']));
    for (const cmd of commands) {
      if (!cmd.text.includes('keys') || !commandRevealsSecret(cmd.text)) continue;
      const install = cmd.origin === 'npm' && INSTALL_SCRIPTS.has(cmd.name ?? '');
      ctx.report(install ? 'installReveals' : 'reveals', ctx.locate(cmd.path, cmd.offset), install ? 'block' : 'review');
    }
  },
);
