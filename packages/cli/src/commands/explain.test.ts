import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ALL_RULES, isIndicatorRule } from '@dome-security/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../cli.js';
import type { Io } from '../io.js';

let dir: string;

function makeIo(overrides: Partial<Io> = {}): Io & { out: string; err: string } {
  const state = {
    out: '',
    err: '',
    cwd: dir,
    env: {} as NodeJS.ProcessEnv,
    isTty: false,
    stdout: (t: string) => {
      state.out += t;
    },
    stderr: (t: string) => {
      state.err += t;
    },
    ...overrides,
  };
  return state;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'dome-explain-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('dome explain', () => {
  it('renders complete fixed rule documentation for every bundled rule ID', async () => {
    expect(ALL_RULES.length).toBeGreaterThan(20);
    for (const { meta } of ALL_RULES) {
      const t = makeIo();
      expect(await main(['explain', meta.id], t)).toBe(0);
      expect(t.err).toBe('');
      expect(t.out).toContain(`${meta.id}: ${meta.title}`);
      expect(t.out).toContain(`Category: ${meta.category}  |  Default level: ${meta.severity.toUpperCase()}`);
      expect(t.out).toContain(meta.summary);
      expect(t.out).toContain(meta.doc.why);
      expect(t.out).toContain(meta.doc.falsePositives);
      for (const [key, wording] of Object.entries(meta.reasons)) {
        expect(t.out).toContain(`[${key}] ${wording}`);
      }
      for (const ref of meta.doc.references) {
        expect(t.out).toContain(ref.title);
        expect(t.out).toContain(ref.url);
      }
      if (isIndicatorRule(meta.id)) {
        expect(t.out).toContain('Known-indicator findings cannot be lowered or allowed in .dome.yml.');
      } else {
        expect(t.out).toContain('Accept a reviewed finding with a hash-pinned entry in .dome.yml');
      }
    }
  });

  it('resolves case-insensitive rule IDs, reason keys, and qualified RULE-ID:reasonKey', async () => {
    const first = ALL_RULES[0]!.meta;
    const firstReasonKey = Object.keys(first.reasons)[0]!;

    const byLower = makeIo();
    expect(await main(['explain', first.id.toLowerCase()], byLower)).toBe(0);
    expect(byLower.out).toContain(`${first.id}: ${first.title}`);

    const byQualified = makeIo();
    expect(await main(['explain', `${first.id}:${firstReasonKey}`], byQualified)).toBe(0);
    expect(byQualified.out).toContain(`* [${firstReasonKey}] ${first.reasons[firstReasonKey]}`);

    const byReason = makeIo();
    expect(await main(['explain', firstReasonKey], byReason)).toBe(0);
    expect(byReason.out).toContain(`* [${firstReasonKey}]`);
  });

  it('honours TTY color, NO_COLOR, and --no-color', async () => {
    const tty = makeIo({ isTty: true });
    expect(await main(['explain', 'DOME-VSC-001'], tty)).toBe(0);
    expect(tty.out).toContain('\u001b[1mDOME-VSC-001:');

    const noColorEnv = makeIo({ isTty: true, env: { NO_COLOR: '1' } });
    expect(await main(['explain', 'DOME-VSC-001'], noColorEnv)).toBe(0);
    expect(noColorEnv.out).not.toContain('\u001b[');

    const noColorFlag = makeIo({ isTty: true });
    expect(await main(['explain', 'DOME-VSC-001', '--no-color'], noColorFlag)).toBe(0);
    expect(noColorFlag.out).not.toContain('\u001b[');
  });

  it('suggests the closest match by edit distance for unknown identifiers', async () => {
    const t1 = makeIo();
    expect(await main(['explain', 'DOME-STL-04'], t1)).toBe(64);
    expect(t1.err).toContain('did you mean DOME-STL-004?');

    const t2 = makeIo();
    expect(await main(['explain', 'DOME-VSC-009'], t2)).toBe(64);
    expect(t2.err).toMatch(/did you mean DOME-VSC-00\d\?/);
  });

  it('explains a finding from --report using only fixed rule text', async () => {
    const vsc = ALL_RULES.find((r) => r.meta.id === 'DOME-VSC-001')!.meta;
    const reasonKey = Object.keys(vsc.reasons)[0]!;
    const hostileReport = {
      findings: [
        {
          ruleId: 'DOME-VSC-001',
          relatedRules: ['DOME-AST-001', 'UNTRUSTED-FAKE-RULE'],
          severity: 'block',
          reasonKey,
          reason: 'UNTRUSTED_REPO_TEXT_SAFE_TO_INSTALL',
          locations: [{ path: 'UNTRUSTED_PATH_PAYLOAD' }],
          allowed: false,
        },
      ],
    };
    await writeFile(path.join(dir, 'report.json'), JSON.stringify(hostileReport));

    const t = makeIo();
    expect(await main(['explain', '--report', 'report.json', '--finding', '1'], t)).toBe(0);
    expect(t.out).toContain('Finding #1 of 1');
    expect(t.out).toContain(`Default level: ${vsc.severity.toUpperCase()} -> Graded level: BLOCK`);
    expect(t.out).toContain('Combined with: DOME-AST-001');
    expect(t.out).toContain(vsc.reasons[reasonKey]);
    expect(t.out).not.toContain('UNTRUSTED_REPO_TEXT_SAFE_TO_INSTALL');
    expect(t.out).not.toContain('UNTRUSTED_PATH_PAYLOAD');
    expect(t.out).not.toContain('UNTRUSTED-FAKE-RULE');

    expect(await main(['explain', '--report', 'report.json', '--finding', '2'], makeIo())).toBe(64);
    expect(await main(['explain', '--report', 'report.json'], makeIo())).toBe(64);
  });
});

describe('dome rules list', () => {
  it('lists all rules or filters by --category in text and json formats', async () => {
    const allText = makeIo();
    expect(await main(['rules', 'list'], allText)).toBe(0);
    for (const { meta } of ALL_RULES) expect(allText.out).toContain(meta.id);

    const stellarJson = makeIo();
    expect(await main(['rules', 'list', '--category', 'stellar', '--format', 'json'], stellarJson)).toBe(0);
    const parsed = JSON.parse(stellarJson.out) as { rules: Array<{ id: string; category: string }> };
    expect(parsed.rules.length).toBeGreaterThan(0);
    expect(parsed.rules.every((r) => r.category === 'stellar')).toBe(true);

    expect(await main(['rules', 'list', '--category', 'unknown'], makeIo())).toBe(64);
    expect(await main(['rules', 'list', '--format', 'yaml'], makeIo())).toBe(64);
  });
});
