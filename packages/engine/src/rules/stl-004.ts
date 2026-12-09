import { isCargoToml, parseCargoDependencies } from '../parsers/cargo.js';
import { child, parseJsonc, properties, stringValue } from '../parsers/jsonc.js';
import { isPackageJson } from '../parsers/manifests.js';
import { defineRule, targetsWhere } from './rule.js';
import { REFS } from './shared.js';

/** npm packages worth squatting. The `@stellar` scope belongs to the SDF, so only names outside it can be squats. */
const NPM_PROTECTED = ['@stellar/stellar-sdk', '@stellar/freighter-api'] as const;
const OWNED_SCOPE = '@stellar/';
/** Official names near the protected ones: the deprecated unscoped SDF packages and their DefinitelyTyped types. */
const NPM_OFFICIAL = new Set(['stellar-sdk', 'stellar-base', 'soroban-client', 'js-xdr', '@types/stellar-sdk', '@types/stellar-base']);
const NPM_DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

/** crates.io names are case-insensitive and treat `-` and `_` as the same. */
const CRATE_PROTECTED = 'soroban-sdk';
/** Official crates within reach of `soroban-sdk`, published from stellar/rs-soroban-sdk and rs-soroban-env. */
const CRATE_OFFICIAL = new Set([
  'soroban-sdk-macros',
  'soroban-spec',
  'soroban-spec-rust',
  'soroban-token-sdk',
  'soroban-ledger-snapshot',
  'soroban-auth',
  'soroban-env-host',
  'soroban-env-common',
  'soroban-env-guest',
  'soroban-env-macros',
  'soroban-builtin-sdk-macros',
  'soroban-cli',
]);
const OFFICIAL_GIT = /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[/:]stellar\//i;

const AFFIXES_BEFORE = ['stellar-', 'node-', 'js-', 'rs-', 'real-', 'official-'];
const AFFIXES_AFTER = ['-js', '-ts', '-node', '-rs', '-rust', '-lib', '-core', '-official', '-latest', '-v2'];
const MAX_NAME = 128;

/** Optimal string alignment distance (Levenshtein plus adjacent transpositions), or `limit + 1` once it is exceeded. */
export function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      row.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > limit) return limit + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length]!;
}

/** True when `name` is `target` misspelt by one or two edits, or with a decorative prefix or suffix. */
export function resembles(name: string, target: string): boolean {
  if (name === target || name.length > MAX_NAME) return false;
  if (editDistance(name, target, target.length >= 10 ? 2 : 1) <= (target.length >= 10 ? 2 : 1)) return true;
  return (
    AFFIXES_BEFORE.some((p) => name === p + target) ||
    AFFIXES_AFTER.some((s) => name === target + s) ||
    name.replace(/[-_.]/g, '') === target.replace(/[-_.]/g, '')
  );
}

function splitScope(name: string): { scope: string; bare: string } {
  if (!name.startsWith('@')) return { scope: '', bare: name };
  const slash = name.indexOf('/');
  return slash === -1 ? { scope: '', bare: name } : { scope: name.slice(0, slash + 1), bare: name.slice(slash + 1) };
}

export type NpmVerdict = 'lookalike' | 'crateOnNpm' | undefined;

/** Why an npm dependency name imitates a protected Stellar package, if it does. */
export function npmLookalike(rawName: string): NpmVerdict {
  const name = rawName.toLowerCase();
  if (name.startsWith(OWNED_SCOPE) || NPM_OFFICIAL.has(name)) return undefined;
  if (name === CRATE_PROTECTED || name.replace(/_/g, '-') === CRATE_PROTECTED) return 'crateOnNpm';
  const { scope, bare } = splitScope(name);
  for (const protectedName of NPM_PROTECTED) {
    const target = splitScope(protectedName).bare;
    // `freighter-api` (scope dropped), `@stelar/stellar-sdk` (scope misspelt),
    // `@other/stellar-sdk` (scope swapped), `stellar-sdk-js`, `@stellar-sdk/core`…
    if (bare === target || resembles(bare, target)) return 'lookalike';
    if (resembles(name, protectedName)) return 'lookalike';
    const scopeName = scope.slice(1, -1);
    if (scope && (scopeName === target || resembles(scopeName, target))) return 'lookalike';
  }
  return undefined;
}

/** Whether a crate name imitates `soroban-sdk`. */
export function crateLookalike(rawName: string): boolean {
  const name = rawName.toLowerCase().replace(/_/g, '-');
  if (name === CRATE_PROTECTED || CRATE_OFFICIAL.has(name)) return false;
  return resembles(name, CRATE_PROTECTED);
}

/** For a protected npm name: an `npm:` alias to another package, or a git/URL/file source. */
function npmRedirect(name: string, spec: string): 'aliased' | 'unofficialSource' | undefined {
  const s = spec.trim();
  if (s.startsWith('npm:')) {
    const target = s.slice(4);
    const at = target.lastIndexOf('@');
    return (at > 0 ? target.slice(0, at) : target).toLowerCase() === name ? undefined : 'aliased';
  }
  if (/^(?:workspace|catalog|link):/.test(s)) return undefined;
  if (/^(?:git\+|git:|github:|gitlab:|bitbucket:|https?:|file:)/.test(s) || /^[\w.-]+\/[\w.-]+(?:#.*)?$/.test(s)) {
    return OFFICIAL_GIT.test(s.replace(/^git\+/, '')) || /^(?:github:)?stellar\//.test(s) ? undefined : 'unofficialSource';
  }
  return undefined;
}

export default defineRule(
  {
    id: 'DOME-STL-004',
    title: 'Look-alike of a Stellar SDK package',
    category: 'stellar',
    severity: 'review',
    summary:
      'Dependencies in `package.json` or `Cargo.toml` that imitate `@stellar/stellar-sdk`, `@stellar/freighter-api` or `soroban-sdk`, or that fetch those names from somewhere else.',
    reasons: {
      lookalike: 'package.json depends on a package whose name imitates an official Stellar package.',
      crateOnNpm: 'package.json depends on `soroban-sdk`, a Rust crate name that is not an official npm package.',
      aliased: 'package.json installs a different package under the name of an official Stellar package (an `npm:` alias).',
      unofficialSource: 'package.json fetches an official Stellar package name from a git, URL or file source outside github.com/stellar.',
      crateLookalike: 'Cargo.toml depends on a crate whose name imitates soroban-sdk.',
      crateUnofficialSource: 'Cargo.toml fetches soroban-sdk from a git repository outside github.com/stellar.',
    },
    doc: {
      why: 'A dependency runs code on install (npm lifecycle scripts) or on build (a crate\'s `build.rs` and procedural macros), and Stellar projects hold signing keys. A one-letter slip such as `stellar-skd`, a dropped scope such as `freighter-api`, or a borrowed name that resolves somewhere else is enough to run a stranger\'s code with access to them. The `@stellar` npm scope belongs to the Stellar Development Foundation, so look-alikes inside it cannot be squatted and are not reported; neither are the deprecated official names (`stellar-sdk`, `stellar-base`, `soroban-client`, `js-xdr`) or the official `soroban-*` crates. `soroban-sdk` was never an npm package of the SDF and its npm name is unpublished, so anyone can claim it. Confirmed malicious names belong in `packages/intel`, where DOME-IOC-003 blocks them.',
      falsePositives:
        'An unrelated package that happens to sit one or two edits from a protected name, or a deliberate fork pinned to your own repository. Check who publishes it; accept it with a hash-pinned `allow` entry.',
      references: [REFS.npmScopes, REFS.cargoRenames, REFS.npmUnpublish],
    },
  },
  async (ctx) => {
    for (const { path } of targetsWhere(ctx, (p) => isPackageJson(p) || isCargoToml(p))) {
      const text = await ctx.readText(path);
      if (text === undefined) continue;
      if (isCargoToml(path)) {
        for (const dep of parseCargoDependencies(text)) {
          const crate = dep.crate.toLowerCase().replace(/_/g, '-');
          if (crateLookalike(crate)) ctx.report('crateLookalike', ctx.locate(path, dep.offset));
          else if (crate === CRATE_PROTECTED && dep.git !== undefined && !OFFICIAL_GIT.test(dep.git)) {
            ctx.report('crateUnofficialSource', ctx.locate(path, dep.offset));
          }
        }
        continue;
      }
      const { root } = parseJsonc(text);
      for (const field of NPM_DEPENDENCY_FIELDS) {
        for (const [name, valueNode, keyNode] of properties(child(root, field))) {
          const location = ctx.locate(path, keyNode.offset);
          const lookalike = npmLookalike(name);
          if (lookalike) {
            ctx.report(lookalike, location);
            continue;
          }
          const spec = stringValue(valueNode);
          if (spec !== undefined && (NPM_PROTECTED as readonly string[]).includes(name.toLowerCase())) {
            const redirect = npmRedirect(name.toLowerCase(), spec);
            if (redirect) ctx.report(redirect, location);
          }
        }
      }
    }
  },
);
