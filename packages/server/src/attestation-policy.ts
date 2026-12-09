import { readFileSync } from 'node:fs';

/**
 * Which finished scans are written to the Dome Registry.
 *
 * - `wave` (default): public repositories on the Stellar Wave list.
 * - `all`: every default-branch scan (the behaviour before this policy).
 * - `off`: none.
 *
 * Pull-request scans are never attested, whatever the policy.
 */
export type AttestationMode = 'wave' | 'all' | 'off';

export interface AttestationPolicy {
  mode: AttestationMode;
  /** Lower-case `owner/repo` or `owner/*` patterns. */
  waveRepos: readonly string[];
}

export const ATTESTATION_MODES: readonly AttestationMode[] = ['wave', 'all', 'off'];

/** The list shipped with the server: packages/server/data/wave-repos.txt. */
export const BUNDLED_WAVE_REPOS = new URL('../data/wave-repos.txt', import.meta.url);

const NAME = /^[a-z0-9](?:[a-z0-9._-]{0,99})$/;

export class PolicyError extends Error {
  override name = 'PolicyError';
}

/** Parses `owner/repo` and `owner/*` entries separated by newlines or commas; `#` starts a comment. */
export function parseRepoPatterns(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    for (const raw of line.replace(/#.*/, '').split(',')) {
      const entry = raw.trim().toLowerCase();
      if (!entry) continue;
      const [owner, repo, extra] = entry.split('/');
      if (extra !== undefined || !owner || !repo || !NAME.test(owner) || (repo !== '*' && !NAME.test(repo))) {
        throw new PolicyError(`not an owner/repo or owner/* entry: ${entry.slice(0, 120)}`);
      }
      out.push(`${owner}/${repo}`);
    }
  }
  return out;
}

export function shouldAttest(policy: AttestationPolicy, owner: string, repo: string): boolean {
  if (policy.mode === 'all') return true;
  if (policy.mode === 'off') return false;
  const o = owner.toLowerCase();
  const full = `${o}/${repo.toLowerCase()}`;
  return policy.waveRepos.some((p) => p === full || p === `${o}/*`);
}

/** Reads the policy from ATTESTATION_POLICY, WAVE_REPOS_FILE (default: the bundled list) and WAVE_REPOS. */
export function loadAttestationPolicy(
  env: NodeJS.ProcessEnv,
  readFile: (path: string | URL) => string = (p) => readFileSync(p, 'utf8'),
): AttestationPolicy {
  const mode = (env.ATTESTATION_POLICY || 'wave') as AttestationMode;
  if (!ATTESTATION_MODES.includes(mode)) throw new PolicyError(`ATTESTATION_POLICY must be one of ${ATTESTATION_MODES.join(', ')}`);
  if (mode !== 'wave') return { mode, waveRepos: [] };
  const file = env.WAVE_REPOS_FILE || BUNDLED_WAVE_REPOS;
  let listed: string;
  try {
    listed = readFile(file);
  } catch {
    throw new PolicyError(`cannot read the Wave repository list at ${String(file)}`);
  }
  return { mode, waveRepos: [...new Set([...parseRepoPatterns(listed), ...parseRepoPatterns(env.WAVE_REPOS ?? '')])] };
}
