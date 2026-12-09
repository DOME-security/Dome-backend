import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { runRule } from '../__fixtures__/run-rule.js';
import { encodeSeed } from '../strkey.js';
import rule, { looksLikeMnemonic } from './stl-003.js';

// Every secret here is built at test time. A seed from randomBytes is never
// funded, and the phrase uses words outside the BIP-39 list, so it cannot
// derive a real account.
const seed = () => encodeSeed(randomBytes(32));
const PHRASE = Array.from({ length: 24 }, (_, i) => ['dome', 'fixture', 'inert', 'nothing'][i % 4]).join(' ');
const identityDir = ['.stellar', 'identity'].join('/');

describe('DOME-STL-003 secret keys', () => {
  it('reports a valid secret seed generated at test time', async () => {
    expect(await runRule(rule, { 'config/keys.ts': `export const KEY = '${seed()}';` })).toEqual(['review:secretKey@config/keys.ts:1']);
  });

  it('ignores 56-character strings with a bad checksum', async () => {
    const s = seed();
    const broken = s.slice(0, 50) + (s[50] === 'A' ? 'B' : 'A') + s.slice(51);
    expect(await runRule(rule, { 'a.ts': broken })).toEqual([]);
  });

  it('ignores public keys, which share the encoding but not the version byte', async () => {
    const asPublic = 'G' + seed().slice(1);
    expect(await runRule(rule, { 'a.ts': `const ACCOUNT = '${asPublic}';` })).toEqual([]);
  });

  it('finds keys in env files and tests, and reports a file once', async () => {
    expect(await runRule(rule, { '.env': `PORT=1\nSOURCE_SECRET=${seed()}\nOTHER=${seed()}\n` })).toEqual(['review:secretKey@.env:2']);
    expect(await runRule(rule, { 'test/deploy.test.ts': `signer('${seed()}')` })).toEqual(['review:secretKey@test/deploy.test.ts:1']);
  });

  it('ignores a key glued inside a longer token', async () => {
    expect(await runRule(rule, { 'a.txt': `X${seed()}Y` })).toEqual([]);
  });
});

describe('DOME-STL-003 Stellar CLI identity files', () => {
  it('reports a committed identity with a secret key once', async () => {
    const file = `${identityDir}/alice.toml`;
    expect(await runRule(rule, { [file]: `secret_key = "${seed()}"\n` })).toEqual([`review:identityFile@${file}:1`]);
  });

  it('reports a committed identity with a seed phrase', async () => {
    const file = `contracts/${identityDir}/deployer.toml`;
    expect(await runRule(rule, { [file]: `# generated\nseed_phrase = "${PHRASE}"\n` })).toEqual([`review:identityFile@${file}:2`]);
  });

  it('covers the older .soroban folder', async () => {
    const file = ['.soroban', 'identity', 'bob.toml'].join('/');
    expect(await runRule(rule, { [file]: `seed_phrase = "${PHRASE}"` })).toEqual([`review:identityFile@${file}:1`]);
  });

  it('ignores network configs and ledger-backed identities in the same folder tree', async () => {
    const network = ['.stellar', 'network', 'local.toml'].join('/');
    const ledger = `${identityDir}/hw.toml`;
    expect(await runRule(rule, { [network]: 'rpc_url = "http://localhost:8000/rpc"\n', [ledger]: 'ledger = 0\n' })).toEqual([]);
  });

  it('reports a seed_phrase field in any TOML file', async () => {
    expect(await runRule(rule, { 'deploy/keys.toml': `[deployer]\nseed_phrase = "${PHRASE}"\n` })).toEqual(['review:seedPhrase@deploy/keys.toml:2']);
  });

  it('ignores placeholders and prose in seed_phrase fields', async () => {
    const files = { 'a.toml': 'seed_phrase = "<your 24 words here>"\n', 'b.toml': 'seed_phrase = ""\n', 'c.md': `seed_phrase = "${PHRASE}"` };
    expect(await runRule(rule, files)).toEqual([]);
  });
});

describe('looksLikeMnemonic', () => {
  it('accepts SEP-5 lengths of lowercase words only', () => {
    expect(looksLikeMnemonic(`${PHRASE}"`)).toBe(true);
    expect(looksLikeMnemonic(`${PHRASE.split(' ').slice(0, 12).join(' ')}"`)).toBe(true);
    expect(looksLikeMnemonic(`${PHRASE.split(' ').slice(0, 13).join(' ')}"`)).toBe(false);
    expect(looksLikeMnemonic('ENV_VAR"')).toBe(false);
    expect(looksLikeMnemonic(PHRASE)).toBe(false);
  });
});
