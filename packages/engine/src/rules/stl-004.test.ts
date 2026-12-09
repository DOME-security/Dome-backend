import { describe, expect, it } from 'vitest';
import { runRule } from '../__fixtures__/run-rule.js';
import { parseCargoDependencies } from '../parsers/cargo.js';
import rule, { crateLookalike, editDistance, npmLookalike } from './stl-004.js';

// Fixtures only name packages in manifests that are never installed.

describe('editDistance', () => {
  it('counts edits and adjacent swaps, and stops past the limit', () => {
    expect(editDistance('stellar-sdk', 'stellar-skd', 2)).toBe(1);
    expect(editDistance('stellar-sdk', 'stelar-sdk', 2)).toBe(1);
    expect(editDistance('stellar-sdk', 'stellar-sdk', 2)).toBe(0);
    expect(editDistance('stellar-sdk', 'something-else-entirely', 2)).toBe(3);
  });
});

describe('npmLookalike', () => {
  it.each([
    ['freighter-api', 'lookalike'],
    ['stellar-skd', 'lookalike'],
    ['stelar-sdk', 'lookalike'],
    ['stellar_sdk', 'lookalike'],
    ['stellarsdk', 'lookalike'],
    ['stellar-sdk-js', 'lookalike'],
    ['stellar-freighter-api', 'lookalike'],
    ['freighter-api-js', 'lookalike'],
    ['@stelar/stellar-sdk', 'lookalike'],
    ['@stellarorg/stellar-sdk', 'lookalike'],
    ['@stellar-sdk/core', 'lookalike'],
    ['@freighter/freighter-api', 'lookalike'],
    ['soroban-sdk', 'crateOnNpm'],
    ['soroban_sdk', 'crateOnNpm'],
  ])('flags %s', (name, verdict) => {
    expect(npmLookalike(name)).toBe(verdict);
  });

  it.each([
    '@stellar/stellar-sdk',
    '@stellar/freighter-api',
    '@stellar/stellar-sdk-typo-inside-the-owned-scope',
    '@stellar/stellar-base',
    'stellar-sdk',
    'stellar-base',
    'soroban-client',
    '@types/stellar-sdk',
    '@creit.tech/stellar-wallets-kit',
    '@albedo-link/intent',
    'stellar-hd-wallet',
    'react',
    'freighter',
  ])('allows %s', (name) => {
    expect(npmLookalike(name)).toBeUndefined();
  });
});

describe('crateLookalike', () => {
  it.each(['soroban-skd', 'sorobam-sdk', 'soroban-sdk-rs', 'sorobansdk', 'Soroban-Sdkk', 'rs-soroban-sdk'])('flags %s', (name) => {
    expect(crateLookalike(name)).toBe(true);
  });

  it.each(['soroban-sdk', 'soroban_sdk', 'Soroban-SDK', 'soroban-sdk-macros', 'soroban-token-sdk', 'soroban-spec', 'soroban-sdk-tools', 'soroban-rs', 'serde'])(
    'allows %s',
    (name) => {
      expect(crateLookalike(name)).toBe(false);
    },
  );
});

describe('parseCargoDependencies', () => {
  it('reads every documented dependency form', () => {
    const toml = [
      '[package]',
      'name = "x" # soroban-skd in a comment',
      '[dependencies]',
      'soroban-sdk = "23"',
      'sdk = { package = "soroban-skd", version = "1" }',
      '"quoted-name" = { git = "https://github.com/stellar/rs-soroban-sdk" }',
      "[target.'cfg(unix)'.dev-dependencies]",
      'serde = "1"',
      '[dependencies.mine]',
      'package = "soroban-sdk"',
      'git = "https://dome-fixture.invalid/rs-soroban-sdk"',
      '[[bin]]',
      'name = "not-a-dependency"',
    ].join('\n');
    expect(parseCargoDependencies(toml).map(({ key, crate, git }) => ({ key, crate, git }))).toEqual([
      { key: 'soroban-sdk', crate: 'soroban-sdk', git: undefined },
      { key: 'sdk', crate: 'soroban-skd', git: undefined },
      { key: 'quoted-name', crate: 'quoted-name', git: 'https://github.com/stellar/rs-soroban-sdk' },
      { key: 'serde', crate: 'serde', git: undefined },
      { key: 'mine', crate: 'soroban-sdk', git: 'https://dome-fixture.invalid/rs-soroban-sdk' },
    ]);
  });
});

describe('DOME-STL-004 package.json', () => {
  const pkg = (deps: Record<string, string>, field = 'dependencies') => JSON.stringify({ name: 'app', [field]: deps }, null, 2);

  it('reviews look-alikes in every dependency field', async () => {
    const files = {
      'package.json': pkg({ 'stellar-skd': '^13.0.0' }),
      'web/package.json': pkg({ 'freighter-api': '^4.0.0' }, 'devDependencies'),
      'rs/package.json': pkg({ 'soroban-sdk': '^1.0.0' }, 'optionalDependencies'),
    };
    expect(await runRule(rule, files)).toEqual([
      'review:lookalike@package.json:4',
      'review:crateOnNpm@rs/package.json:4',
      'review:lookalike@web/package.json:4',
    ]);
  });

  it('reviews official names aliased to another package or fetched from elsewhere', async () => {
    const files = {
      'a/package.json': pkg({ '@stellar/stellar-sdk': 'npm:stellar-sdk-fork@13.0.0' }),
      'b/package.json': pkg({ '@stellar/freighter-api': 'github:dome-fixture/freighter' }),
      'c/package.json': pkg({ '@stellar/stellar-sdk': 'https://dome-fixture.invalid/sdk.tgz' }),
    };
    expect(await runRule(rule, files)).toEqual([
      'review:aliased@a/package.json:4',
      'review:unofficialSource@b/package.json:4',
      'review:unofficialSource@c/package.json:4',
    ]);
  });

  it('accepts official packages from the registry, workspaces, same-name aliases and stellar/ repos', async () => {
    const deps = {
      '@stellar/stellar-sdk': '^14.0.0',
      '@stellar/freighter-api': 'npm:@stellar/freighter-api@^4',
      'stellar-sdk': '^10.0.0',
      '@creit.tech/stellar-wallets-kit': '^1.7.0',
    };
    const files = { 'package.json': pkg(deps), 'b/package.json': pkg({ '@stellar/stellar-sdk': 'github:stellar/js-stellar-sdk#v14.0.0' }) };
    expect(await runRule(rule, files)).toEqual([]);
  });
});

describe('DOME-STL-004 Cargo.toml', () => {
  it('reviews a look-alike crate, including one hidden behind a rename', async () => {
    const toml = '[package]\nname = "c"\n\n[dependencies]\nsoroban-skd = "23"\nsoroban-sdk = { package = "sorobon-sdk", version = "23" }\n';
    expect(await runRule(rule, { 'contracts/c/Cargo.toml': toml })).toEqual([
      'review:crateLookalike@contracts/c/Cargo.toml:5',
      'review:crateLookalike@contracts/c/Cargo.toml:6',
    ]);
  });

  it('reviews soroban-sdk from a git repository outside github.com/stellar', async () => {
    const toml = '[workspace.dependencies]\nsoroban-sdk = { git = "https://github.com/dome-fixture/rs-soroban-sdk", rev = "abc" }\n';
    expect(await runRule(rule, { 'Cargo.toml': toml })).toEqual(['review:crateUnofficialSource@Cargo.toml:2']);
  });

  it('accepts the real crate from crates.io or stellar/, and official neighbours', async () => {
    const toml = [
      '[workspace.dependencies]',
      'soroban-sdk = "23.0.0"',
      'soroban-token-sdk = "23.0.0"',
      '',
      '[dev-dependencies]',
      'soroban_sdk = { version = "23", features = ["testutils"] }',
      '',
      '[dependencies.soroban-sdk]',
      'git = "https://github.com/stellar/rs-soroban-sdk"',
    ].join('\n');
    expect(await runRule(rule, { 'Cargo.toml': toml })).toEqual([]);
  });
});
