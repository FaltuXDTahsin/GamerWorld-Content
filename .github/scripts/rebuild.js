// Regenerates index.json, search-index.json and sitemap.xml from posts/*.json.
// Runs inside GitHub Actions (composite action) and locally for testing.
//
// Site URL resolution order:
//   1. SITE_URL environment variable (set by workflows / manual runs)
//   2. site.config.json -> { "siteUrl": "https://OWNER.github.io/GamerWorld" }
//   3. Derived from GITHUB_REPOSITORY_OWNER (set automatically in Actions)
//   4. Neutral placeholder (local runs only - a warning is printed)
//
// Privacy: index.json, search-index.json and sitemap.xml contain PUBLISHED
// posts only. Drafts stay in posts/*.json and are visible to the dashboard
// through the authenticated GitHub Contents API.

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const POSTS_DIR = path.join(ROOT, 'posts');

// ---------- site URL ----------
function resolveSiteUrl() {
  const envUrl = (process.env.SITE_URL || '').trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
    if (cfg && typeof cfg.siteUrl === 'string' && cfg.siteUrl.trim() &&
        !/your|username|example|<|>/i.test(cfg.siteUrl)) {
      return cfg.siteUrl.trim().replace(/\/+$/, '');
    }
  } catch (e) { /* no config - continue */ }
  const owner = (process.env.GITHUB_REPOSITORY_OWNER || '').trim();
  if (owner) return 'https://' + owner.toLowerCase() + '.github.io/GamerWorld';
  console.warn('::warning::SITE_URL unknown (no env, no site.config.json, no GITHUB_REPOSITORY_OWNER). ' +
    'Using placeholder; run this in GitHub Actions or set site.config.json for a correct sitemap.');
  return 'https://your-username.github.io/GamerWorld';
}

const SITE_URL = resolveSiteUrl();

// ---------- categories ----------
let categories = { categories: [] };
try {
  categories = JSON.parse(fs.readFileSync(path.join(ROOT, 'categories.json'), 'utf8'));
} catch (e) {
  console.error('::error::categories.json is missing or invalid: ' + e.message);
  process.exit(1);
}
const catMap = Object.fromEntries((categories.categories || []).map((c) => [c.slug, c.name || c.slug]));

// ---------- posts ----------
const VALID_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const seen = new Set();
const posts = [];

if (fs.existsSync(POSTS_DIR)) {
  const files = fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const f of files) {
    let p;
    try {
      p = JSON.parse(fs.readFileSync(path.join(POSTS_DIR, f), 'utf8'));
    } catch (e) {
      console.warn('::warning::Skipping invalid post JSON: ' + f + ' (' + e.message + ')');
      continue;
    }
    if (!p || typeof p !== 'object') { console.warn('::warning::Skipping non-object post: ' + f); continue; }
    if (!p.id || !VALID_ID.test(String(p.id))) { console.warn('::warning::Skipping post with invalid id: ' + f); continue; }
    if (seen.has(p.id)) { console.warn('::warning::Duplicate post id "' + p.id + '" (' + f + ') skipped.'); continue; }
    if (!p.title || !String(p.title).trim()) { console.warn('::warning::Skipping post without title: ' + f); continue; }
    seen.add(p.id);
    posts.push(p);
  }
} else {
  console.log('No posts/ directory yet - generating empty indexes.');
}

for (const p of posts) {
  p.categoryName = catMap[p.category] || p.category || '';
}

const ts = (p) => {
  const t = Date.parse(p.publishedAt || p.updatedAt || '');
  return Number.isNaN(t) ? 0 : t;
};
const sortNewest = (a, b) => ts(b) - ts(a);
posts.sort(sortNewest);

const published = posts.filter((p) => p.status === 'published');
const now = new Date().toISOString();

// Write helpers: keep generatedAt stable when the underlying data is unchanged,
// so repeated rebuilds produce no diff and no no-op commits.
function readJSONSafe(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}
function writeJSONStable(file, payload, keyOrder) {
  const prev = readJSONSafe(file);
  const genAt = prev && typeof prev.generatedAt === 'string' ? prev.generatedAt : now;
  const data = { ...payload, generatedAt: genAt };
  const ordered = {};
  for (const k of keyOrder) ordered[k] = data[k];
  for (const k of Object.keys(data)) if (!(k in ordered)) ordered[k] = data[k];
  const out = JSON.stringify(ordered, null, 2) + '\n';
  if (prev) {
    const a = { ...prev, generatedAt: null };
    const b = { ...ordered, generatedAt: null };
    if (JSON.stringify(a) === JSON.stringify(b)) return false;
  }
  fs.writeFileSync(path.join(ROOT, file), out);
  return true;
}
function writeIfChanged(file, content) {
  const cur = fs.existsSync(path.join(ROOT, file)) ? fs.readFileSync(path.join(ROOT, file), 'utf8') : null;
  if (cur === content) return false;
  fs.writeFileSync(path.join(ROOT, file), content);
  return true;
}

// ---------- index.json (published only; includes thumbnail/category for cards) ----------
const indexPosts = published.map((p) => ({
  id: p.id,
  title: p.title,
  excerpt: p.excerpt || '',
  category: p.category || '',
  categoryName: p.categoryName,
  tags: Array.isArray(p.tags) ? p.tags : [],
  thumbnail: p.thumbnail || '',
  author: p.author || '',
  publishedAt: p.publishedAt || '',
  updatedAt: p.updatedAt || '',
  status: 'published',
  featured: !!p.featured,
}));
const indexChanged = writeJSONStable('index.json',
  { version: 2, posts: indexPosts }, ['version', 'generatedAt', 'posts']);

// ---------- search-index.json (published only) ----------
function stripHTML(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
const searchEntries = published.map((p) => ({
  id: p.id,
  title: p.title,
  excerpt: p.excerpt || '',
  category: p.category || '',
  categoryName: p.categoryName,
  tags: Array.isArray(p.tags) ? p.tags : [],
  thumbnail: p.thumbnail || '',
  publishedAt: p.publishedAt || '',
  text: stripHTML(p.content).slice(0, 4000),
}));
const searchChanged = writeJSONStable('search-index.json',
  { version: 2, entries: searchEntries }, ['version', 'generatedAt', 'entries']);

// ---------- sitemap.xml (published only) ----------
function escapeXML(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  }[c]));
}
const urls = [
  { loc: SITE_URL + '/', changefreq: 'daily', priority: '1.0' },
  { loc: SITE_URL + '/category.html', changefreq: 'daily', priority: '0.8' },
  { loc: SITE_URL + '/search.html', changefreq: 'weekly', priority: '0.6' },
  ...(categories.categories || []).map((c) => ({
    loc: SITE_URL + '/category.html?cat=' + encodeURIComponent(c.slug),
    changefreq: 'weekly', priority: '0.7',
  })),
  ...published.map((p) => ({
    loc: SITE_URL + '/post.html?id=' + encodeURIComponent(p.id),
    lastmod: String(p.updatedAt || p.publishedAt || now).slice(0, 10),
    changefreq: 'monthly', priority: '0.9',
  })),
];
const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map((u) => '  <url><loc>' + escapeXML(u.loc) + '</loc>' +
    (u.lastmod ? '<lastmod>' + escapeXML(u.lastmod) + '</lastmod>' : '') +
    '<changefreq>' + u.changefreq + '</changefreq>' +
    '<priority>' + u.priority + '</priority></url>').join('\n') +
  '\n</urlset>\n';
const sitemapChanged = writeIfChanged('sitemap.xml', xml);

console.log('Rebuilt indexes: ' + posts.length + ' post file(s), ' + published.length + ' published. Site URL: ' + SITE_URL);
console.log('Changed: index.json=' + indexChanged + ' search-index.json=' + searchChanged + ' sitemap.xml=' + sitemapChanged);
console.log('By category: ' + JSON.stringify(published.reduce((m, p) => {
  m[p.category] = (m[p.category] || 0) + 1; return m;
}, {})));
