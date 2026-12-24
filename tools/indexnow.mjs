// Tell the search engines which pages changed, through IndexNow.
//
// MASTER COPY: C:/Dev/frequency-almanac/tools/site/opener/indexnow.mjs in the
// app repo; build_site_pages.py copies it to tools/indexnow.mjs in the site
// repo on every release. Edit the master.
//
// Why: ChatGPT search draws on Bing's index, and on 2026-12-02 Bing held 4 of
// the site's ~170 pages (Google 2). IndexNow is Bing's own "this URL changed"
// call (shared with Yandex, Naver, Seznam and others); no account and no secret.
// The key is public by design: it is the 32-hex-digit .txt file at the site
// root whose content is its own name, which proves we own the host.
//
//   node tools/indexnow.mjs --site .            URLs changed by the last commit
//   node tools/indexnow.mjs --site . --all      every URL in sitemap.xml
//   add --dry to print the URLs and send nothing
//
// Only public pages are sent: what the sitemap lists, and the sitemap itself. A
// sealed day's page changes on the morning before it opens too, and a crawler
// called to it then would find nothing to read (2026-12-23).
//
// It never fails the caller: any problem is printed and it exits 0, because a
// missed ping costs nothing that the next morning's ping and the sitemap don't
// recover.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://almanac.vayelion.com';
const ENDPOINT = 'https://api.indexnow.org/indexnow';

export function findKey(siteDir) {
  for (const f of fs.readdirSync(siteDir)) {
    const m = /^([0-9a-f]{32})\.txt$/.exec(f);
    if (m && fs.readFileSync(path.join(siteDir, f), 'utf8').trim() === m[1]) return m[1];
  }
  return null;
}

// A changed file in the site repo -> the public URL it serves, or null.
export function urlOf(rel) {
  rel = rel.replace(/\\/g, '/');
  if (rel === 'index.html') return ORIGIN + '/';
  let m = /^(d|prompts)\/([0-9-]+)\/index\.html$/.exec(rel);
  if (m) return `${ORIGIN}/${m[1]}/${m[2]}/`;
  if (/^(privacy|terms|support)\.html$/.test(rel)) return `${ORIGIN}/${rel}`;
  if (rel === 'sitemap.xml') return `${ORIGIN}/sitemap.xml`;
  return null;
}

function sitemapUrls(siteDir) {
  const sm = fs.readFileSync(path.join(siteDir, 'sitemap.xml'), 'utf8');
  return [...sm.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}

// The changed pages a search engine may be told about, from the changed files.
export function publicUrls(siteDir, files) {
  const listed = new Set([...sitemapUrls(siteDir), `${ORIGIN}/sitemap.xml`]);
  return [...new Set(files.map(urlOf).filter((u) => u && listed.has(u)))];
}

function changedUrls(siteDir) {
  const out = execFileSync('git', ['-C', siteDir, 'diff', '--name-only', 'HEAD~1', 'HEAD'], { encoding: 'utf8' });
  return publicUrls(siteDir, out.split('\n').map((l) => l.trim()).filter(Boolean));
}

async function main(argv) {
  const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
  const site = path.resolve(arg('--site') || '.');
  const key = findKey(site);
  if (!key) { console.log('IndexNow: no key file at the site root; nothing sent.'); return; }
  const urls = [...new Set(argv.includes('--all') ? sitemapUrls(site) : changedUrls(site))]
    .filter((u) => u.startsWith(ORIGIN + '/')).slice(0, 10000);
  if (!urls.length) { console.log('IndexNow: no public URL changed; nothing sent.'); return; }
  console.log(`IndexNow: ${urls.length} URL(s)` + (urls.length <= 12 ? ':\n  ' + urls.join('\n  ') : ''));
  if (argv.includes('--dry')) return;
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(ORIGIN).host, key, keyLocation: `${ORIGIN}/${key}.txt`, urlList: urls }),
  });
  // 200 OK and 202 Accepted are both success; 403 means the key file is not live yet.
  console.log(`IndexNow answered ${res.status} ${res.statusText}`);
}

const invoked = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) main(process.argv.slice(2)).catch((e) => console.log('IndexNow: ' + e.message + ' (not fatal)'));
