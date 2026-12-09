import { tokenize, usesNetwork } from '../parsers/js.js';
import { extname, isJsLike } from '../parsers/text.js';
import { defineRule, targetsWhere } from './rule.js';
import { isShellScript, isTestPath, isVendored, REFS } from './shared.js';

// Every marker below is built from parts so this rule's own source does not match itself.

/** Paths into any browser's extension storage. */
const EXTENSION_STORAGE = [
  ['Local Extension', 'Settings'].join(' '),
  ['chrome-extension', ''].join('_'),
  ['moz-extension', '/'].join(':/'),
  ['IndexedDB', 'chrome-extension'].join('/'),
];

/** Paths into a browser profile's site storage, where web wallets keep their vaults. */
const SITE_STORAGE = [['Local', 'Storage'].join(' '), ['level', 'db'].join(''), ['storage', 'default'].join('/'), 'IndexedDB'];

/**
 * Stellar wallets, by the identifiers that appear in their on-disk storage
 * paths: Chrome Web Store extension IDs, and for Albedo, which keeps encrypted
 * accounts in `localStorage` on albedo.link, that origin as Chromium and
 * Firefox write it.
 */
const STELLAR_WALLETS: readonly { name: string; ids: readonly string[] }[] = [
  { name: 'Freighter', ids: [['bcacfldlkkdog', 'cmkkibnjlakofdplcbk'].join('')] },
  { name: 'xBull', ids: [['omajpeaffjgml', 'pmhbfdjepdejoemifpe'].join('')] },
  {
    name: 'Albedo',
    ids: [['kbojmmmibkfij', 'mjgnfgfpngmmgkkpncl'].join(''), ['https+++albedo', 'link'].join('.'), ['_https://albedo', 'link'].join('.')],
  },
];

/** Store pages link to a wallet by its ID; dapps show them as "install" buttons. */
const STORE_HOSTS = ['chromewebstore.google.com', 'chrome.google.com/webstore', 'microsoftedge.microsoft.com', 'addons.mozilla.org'];
const CODE_EXTENSIONS = new Set(['py', 'rb', 'go', 'rs', 'ps1']);

/** Offset of the first Stellar wallet storage identifier that is not part of a store link. */
export function stellarWalletReference(text: string): number | undefined {
  let first: number | undefined;
  for (const wallet of STELLAR_WALLETS) {
    for (const id of wallet.ids) {
      for (let at = text.indexOf(id); at !== -1; at = text.indexOf(id, at + 1)) {
        const before = text.slice(Math.max(0, at - 120), at);
        const lineStart = before.lastIndexOf('\n');
        if (STORE_HOSTS.some((h) => before.slice(lineStart + 1).includes(h))) continue;
        if (first === undefined || at < first) first = at;
        break;
      }
    }
  }
  return first;
}

function firstOf(text: string, markers: readonly string[]): number | undefined {
  const hits = markers.map((m) => text.indexOf(m)).filter((i) => i !== -1);
  return hits.length > 0 ? Math.min(...hits) : undefined;
}

export default defineRule(
  {
    id: 'DOME-STL-002',
    title: 'Code reads browser wallet extension storage',
    category: 'stellar',
    severity: 'review',
    summary:
      'Code that reads browser wallet storage from a project file: any extension\'s storage, and the Freighter, xBull and Albedo vaults by name.',
    reasons: {
      reads: 'Project code refers to browser extension storage, where wallet extensions keep their vaults.',
      exfiltrates: 'Project code refers to browser extension storage and also makes network requests.',
      stellarWallet: 'Project code refers to a Stellar wallet (Freighter, xBull or Albedo) by its browser storage identifier.',
      stellarVault: 'Project code refers to browser profile storage and to a Stellar wallet (Freighter, xBull or Albedo) by its storage identifier.',
    },
    doc: {
      why: 'Developer-targeting malware collects browser extension storage to steal wallet vaults. Stellar wallets keep theirs in the browser profile: Freighter and xBull in extension storage under their extension IDs, Albedo in `localStorage` on the albedo.link origin. Application code talks to a wallet through its page API (`@stellar/freighter-api`, the Albedo intent library) and never needs its files on disk. A file that names a Stellar wallet\'s storage identifier together with a browser profile path is looking for that vault, and blocks.',
      falsePositives:
        'Browser automation and extension development tooling, such as end-to-end tests that load Freighter into a test browser (test folders are skipped). Links to a wallet\'s store page are not reported.',
      references: [REFS.microsoftNext, REFS.abstractTasks, REFS.freighterStore, REFS.xbullStore, REFS.albedoStorage],
    },
  },
  async (ctx) => {
    const candidates = (p: string) =>
      (isJsLike(p) || isShellScript(p) || CODE_EXTENSIONS.has(extname(p))) && !isTestPath(p) && !isVendored(p);
    for (const { path } of targetsWhere(ctx, candidates)) {
      const text = await ctx.readText(path);
      if (text === undefined) continue;
      const storage = firstOf(text, EXTENSION_STORAGE);
      const wallet = stellarWalletReference(text);
      if (storage === undefined && wallet === undefined) continue;
      if (wallet !== undefined) {
        const profile = storage ?? firstOf(text, SITE_STORAGE);
        if (profile !== undefined) ctx.report('stellarVault', ctx.locate(path, wallet), 'block');
        else ctx.report('stellarWallet', ctx.locate(path, wallet));
        continue;
      }
      const network = isJsLike(path) && usesNetwork(tokenize(text));
      ctx.report(network ? 'exfiltrates' : 'reads', ctx.locate(path, storage!), network ? 'block' : 'review');
    }
  },
);
