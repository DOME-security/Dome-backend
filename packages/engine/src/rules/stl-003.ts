import { strkeyIsValidSeed } from '../strkey.js';
import { defineRule, targetsWhere } from './rule.js';
import { isAssetPath, extname } from '../parsers/text.js';
import { isVendored, looksBinary, REFS } from './shared.js';

const CANDIDATE = /\bS[A-Z2-7]{55}\b/g;
const MAX_TEXT_BYTES = 1024 * 1024;
const BINARY_EXTENSIONS = new Set(['wasm', 'node', 'so', 'dll', 'dylib', 'exe', 'jar', 'gz', 'tgz', 'xz', 'bz2', '7z', 'rar']);

/**
 * A Stellar CLI identity file inside a project: `.stellar/identity/<name>.toml`
 * (or the older `.soroban/`). The CLI writes these when it uses a project-local
 * config folder; each holds a secret key or a seed phrase in plaintext.
 */
const IDENTITY_FILE = /(?:^|\/)\.(?:stellar|soroban)\/identity\/[^/]+\.toml$/;
const SECRET_FIELD = /^[ \t]*(?:secret_key|seed_phrase)[ \t]*=/;
const SEED_PHRASE_FIELD = /^[ \t]*seed_phrase[ \t]*=[ \t]*"/;
const MNEMONIC_LENGTHS = new Set([12, 15, 18, 21, 24]);

/** True for a quoted run of 12–24 lowercase words, the shape of a SEP-5 mnemonic. */
export function looksLikeMnemonic(value: string): boolean {
  const end = value.indexOf('"');
  if (end === -1) return false;
  const words = value.slice(0, end).trim().split(/ +/);
  return MNEMONIC_LENGTHS.has(words.length) && words.every((w) => /^[a-z]{3,8}$/.test(w));
}

export default defineRule(
  {
    id: 'DOME-STL-003',
    title: 'Hard-coded Stellar secret key',
    category: 'stellar',
    severity: 'review',
    summary:
      'Hard-coded Stellar secret keys (`S…` strkeys with a valid checksum), committed Stellar CLI identity files and seed phrases.',
    reasons: {
      secretKey: 'A Stellar secret key is committed to the repository.',
      identityFile: 'A Stellar CLI identity file with a secret key or seed phrase is committed to the repository.',
      seedPhrase: 'A Stellar seed phrase is committed to the repository.',
    },
    doc: {
      why: 'Anyone who can read the repository can sign for the account. Only candidates with a valid SEP-23 checksum are reported, so random 56-character strings do not match. The Stellar CLI can keep identities in a project-local `.stellar/identity/` folder as plaintext TOML; committing that folder publishes every key in it, including seed phrases, which have no `S…` form to look for.',
      falsePositives:
        'Throwaway testnet keys in examples. Generate them at runtime instead of committing them, and add `.stellar/` to `.gitignore`.',
      references: [REFS.strkey, REFS.stellarCliKeys],
    },
  },
  async (ctx) => {
    const candidates = (p: string) => !isVendored(p) && !isAssetPath(p) && !BINARY_EXTENSIONS.has(extname(p));
    for (const { path, size } of targetsWhere(ctx, candidates)) {
      const identity = IDENTITY_FILE.test(path);
      if (size > MAX_TEXT_BYTES || (size < 56 && !identity)) continue;
      const bytes = await ctx.readBytes(path);
      if (!bytes || looksBinary(bytes)) continue;
      const text = await ctx.readText(path);
      if (text === undefined) continue;

      // An identity file is one finding, whatever form its secret takes.
      if (identity) {
        let offset = 0;
        for (const line of text.split('\n')) {
          if (SECRET_FIELD.test(line)) {
            ctx.report('identityFile', ctx.locate(path, offset));
            break;
          }
          offset += line.length + 1;
        }
        continue;
      }

      let reported = false;
      for (const match of text.matchAll(CANDIDATE)) {
        if (strkeyIsValidSeed(match[0])) {
          ctx.report('secretKey', ctx.locate(path, match.index));
          reported = true;
          break;
        }
      }
      if (reported || extname(path) !== 'toml') continue;

      // The CLI's own field name, so a mnemonic outside an identity folder is still Stellar's.
      let offset = 0;
      for (const line of text.split('\n')) {
        const field = SEED_PHRASE_FIELD.exec(line);
        if (field && looksLikeMnemonic(line.slice(field[0].length))) {
          ctx.report('seedPhrase', ctx.locate(path, offset));
          break;
        }
        offset += line.length + 1;
      }
    }
  },
);
