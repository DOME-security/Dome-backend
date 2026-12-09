/**
 * Dependency declarations in a Cargo.toml, read line by line. This is not a
 * TOML parser: it understands exactly the forms Cargo documents for
 * dependencies, in linear time, and ignores everything else.
 *
 *   [dependencies]                 name = "1"  /  name = { version = "1", package = "real" }
 *   [dev-dependencies], [build-dependencies], [workspace.dependencies]
 *   [target.'cfg(unix)'.dependencies]
 *   [dependencies.name]            package = "real"  /  git = "…"
 */

import { basename } from './text.js';

export interface CargoDependency {
  /** The key as written, which is the name the code uses. */
  key: string;
  /** The crate fetched from the registry: `package = "…"` when renamed, otherwise the key. */
  crate: string;
  /** `git = "…"` when the dependency comes from a repository instead of crates.io. */
  git?: string;
  /** Offset of the key (or of the table header) in the file. */
  offset: number;
}

export function isCargoToml(p: string): boolean {
  return basename(p) === 'Cargo.toml';
}

const TABLE_SUFFIXES = ['dependencies', 'dev-dependencies', 'build-dependencies'];

/** Whether a table header names a dependency table; for `[dependencies.x]` also returns `x`. */
function dependencyTable(header: string): { single?: string } | undefined {
  const h = header.trim();
  for (const suffix of TABLE_SUFFIXES) {
    if (h === suffix || h.endsWith('.' + suffix)) return {};
    const at = h.lastIndexOf(suffix + '.');
    if (at !== -1 && (at === 0 || h[at - 1] === '.')) {
      const name = unquote(h.slice(at + suffix.length + 1));
      if (name && !name.includes('.')) return { single: name };
    }
  }
  return undefined;
}

function unquote(s: string): string {
  const t = s.trim();
  return (t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")) ? t.slice(1, -1) : t;
}

/** Drops a `#` comment, ignoring `#` inside quoted strings. */
function stripComment(line: string): string {
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#') return line.slice(0, i);
  }
  return line;
}

/** The string value of `field = "…"` inside an inline table or a table body, if present. */
export function fieldValue(text: string, field: string): string | undefined {
  for (let at = text.indexOf(field); at !== -1; at = text.indexOf(field, at + 1)) {
    const before = text[at - 1];
    if (before !== undefined && /[A-Za-z0-9_-]/.test(before)) continue;
    let i = at + field.length;
    while (text[i] === ' ' || text[i] === '\t') i++;
    if (text[i] !== '=') continue;
    i++;
    while (text[i] === ' ' || text[i] === '\t') i++;
    const quote = text[i];
    if (quote !== '"' && quote !== "'") continue;
    // No closing quote means none for any later field either: stop rather than rescan.
    const end = text.indexOf(quote, i + 1);
    return end === -1 ? undefined : text.slice(i + 1, end);
  }
  return undefined;
}

export function parseCargoDependencies(text: string): CargoDependency[] {
  const out: CargoDependency[] = [];
  let table: { single?: string } | undefined;
  let current: CargoDependency | undefined;
  let offset = 0;
  for (const raw of text.split('\n')) {
    const line = stripComment(raw).trim();
    const lineOffset = offset;
    offset += raw.length + 1;
    if (!line) continue;
    if (line.startsWith('[')) {
      const close = line.lastIndexOf(']');
      const header = line.slice(line.startsWith('[[') ? 2 : 1, close === -1 ? undefined : close).replace(/]$/, '');
      table = line.startsWith('[[') ? undefined : dependencyTable(header);
      current = undefined;
      if (table?.single) {
        current = { key: table.single, crate: table.single, offset: lineOffset + raw.indexOf('[') };
        out.push(current);
      }
      continue;
    }
    if (!table) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    if (current) {
      // Body of a [dependencies.name] table.
      const key = unquote(line.slice(0, eq));
      const value = unquote(line.slice(eq + 1));
      if (key === 'package' && value) current.crate = value;
      else if (key === 'git' && value) current.git = value;
      continue;
    }
    const key = unquote(line.slice(0, eq));
    if (!key || key.includes('.')) continue;
    const value = line.slice(eq + 1);
    const dep: CargoDependency = { key, crate: fieldValue(value, 'package') ?? key, offset: lineOffset + raw.indexOf(key) };
    const git = fieldValue(value, 'git');
    if (git !== undefined) dep.git = git;
    out.push(dep);
  }
  return out;
}
