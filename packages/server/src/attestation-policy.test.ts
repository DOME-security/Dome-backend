import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUNDLED_WAVE_REPOS, loadAttestationPolicy, parseRepoPatterns, PolicyError, shouldAttest } from './attestation-policy.js';

describe('parseRepoPatterns', () => {
  it('reads owner/repo and owner/* from lines and commas, lower-cased, without comments', () => {
    expect(parseRepoPatterns('# list\nStellar/Soroban-Examples\nsome-org/* # whole org\n a/b, c/d ,\n')).toEqual([
      'stellar/soroban-examples',
      'some-org/*',
      'a/b',
      'c/d',
    ]);
  });

  it.each(['owner', 'owner/', '/repo', 'a/b/c', '*/repo', 'https://github.com/a/b', 'a b/c'])('rejects %s', (entry) => {
    expect(() => parseRepoPatterns(entry)).toThrow(PolicyError);
  });

  it('accepts the bundled list', () => {
    expect(parseRepoPatterns(readFileSync(BUNDLED_WAVE_REPOS, 'utf8'))).toContain('dome-security/*');
  });
});

describe('shouldAttest', () => {
  const wave = { mode: 'wave' as const, waveRepos: ['stellar/soroban-examples', 'dome-security/*'] };

  it('attests listed repositories and whole listed owners, ignoring case', () => {
    expect(shouldAttest(wave, 'Stellar', 'soroban-examples')).toBe(true);
    expect(shouldAttest(wave, 'DOME-security', 'Dome-backend')).toBe(true);
    expect(shouldAttest(wave, 'stellar', 'js-stellar-sdk')).toBe(false);
    expect(shouldAttest(wave, 'someone', 'soroban-examples')).toBe(false);
  });

  it('attests everything with all and nothing with off', () => {
    expect(shouldAttest({ mode: 'all', waveRepos: [] }, 'x', 'y')).toBe(true);
    expect(shouldAttest({ mode: 'off', waveRepos: ['x/y'] }, 'x', 'y')).toBe(false);
  });
});

describe('loadAttestationPolicy', () => {
  it('defaults to wave with the bundled list', () => {
    const policy = loadAttestationPolicy({});
    expect(policy.mode).toBe('wave');
    expect(policy.waveRepos).toContain('dome-security/*');
  });

  it('reads WAVE_REPOS_FILE instead of the bundled list and adds WAVE_REPOS', () => {
    const files: Record<string, string> = { '/etc/dome/wave.txt': 'a/b\n' };
    const policy = loadAttestationPolicy({ WAVE_REPOS_FILE: '/etc/dome/wave.txt', WAVE_REPOS: 'c/*,a/b' }, (p) => files[String(p)]!);
    expect(policy).toEqual({ mode: 'wave', waveRepos: ['a/b', 'c/*'] });
  });

  it('needs no list for all or off', () => {
    const unreadable = () => {
      throw new Error('ENOENT');
    };
    expect(loadAttestationPolicy({ ATTESTATION_POLICY: 'all' }, unreadable)).toEqual({ mode: 'all', waveRepos: [] });
    expect(loadAttestationPolicy({ ATTESTATION_POLICY: 'off' }, unreadable)).toEqual({ mode: 'off', waveRepos: [] });
  });

  it('rejects an unknown mode, an unreadable list and a malformed entry', () => {
    expect(() => loadAttestationPolicy({ ATTESTATION_POLICY: 'everything' })).toThrow(PolicyError);
    expect(() => loadAttestationPolicy({ WAVE_REPOS_FILE: '/nonexistent/dome-wave.txt' })).toThrow(PolicyError);
    expect(() => loadAttestationPolicy({ WAVE_REPOS: 'not a repo' })).toThrow(PolicyError);
  });
});
