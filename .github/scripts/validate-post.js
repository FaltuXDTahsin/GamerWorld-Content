// Shared post validation + normalization.
// Used by the create-post / update-post workflows and by the local test suite.
//
// Field limits are aligned with the GitHub workflow_dispatch input limit
// (65,535 characters per input payload) and with what the admin dashboard sends.

'use strict';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const THUMB_RE = /^images\/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

const LIMITS = {
  id: 80,
  title: 140,
  excerpt: 500,
  content: 200000,
  tag: 30,
  tags: 20,
  seoTitle: 70,
  seoDescription: 160,
  seoKeyword: 30,
  seoKeywords: 20,
  author: 60,
};

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

function str(v) {
  return Object.prototype.toString.call(v) === '[object String]' ? v : null;
}

function cleanText(v, field, max, required) {
  const s = str(v);
  if (s === null || s.trim() === '') {
    if (required) throw new ValidationError(field + ' is required');
    return '';
  }
  const t = s.trim();
  if (t.length > max) {
    throw new ValidationError(field + ' is too long (max ' + max + ' characters)');
  }
  return t;
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .trim()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip combining diacritics (NFKD leftovers)
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

// Validates and normalizes a post payload. Throws ValidationError on bad input.
// `existing` is the stored post when updating (may be null when creating).
// Update payloads are merged over the stored post: absent fields are preserved.
function validatePost(input, existing, categories) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Payload must be a JSON object');
  }

  const now = new Date().toISOString();

  // Merge the update over the stored post (shallow, plus deep merge for seo).
  const base = (existing && typeof existing === 'object' && !Array.isArray(existing)) ? existing : {};
  input = Object.assign({}, base, input);
  if (base.seo && typeof base.seo === 'object') {
    input.seo = Object.assign({}, base.seo, (input.seo && typeof input.seo === 'object') ? input.seo : {});
  }

  // --- id (slug) ---
  let id = cleanText(input.id, 'id', LIMITS.id, true);
  if (!SLUG_RE.test(id)) {
    // Normalize once instead of rejecting, then re-check.
    id = slugify(id).slice(0, LIMITS.id);
  }
  if (!SLUG_RE.test(id)) {
    throw new ValidationError('Invalid post id/slug: use lowercase letters, numbers and single dashes (e.g. my-first-post)');
  }
  if (existing && existing.id && existing.id !== id) {
    throw new ValidationError('Post id cannot be changed after creation (existing: ' + existing.id + ')');
  }

  // --- title / excerpt ---
  const title = cleanText(input.title, 'title', LIMITS.title, true);
  const excerpt = cleanText(input.excerpt, 'excerpt', LIMITS.excerpt, false);

  // --- content ---
  const content = str(input.content);
  if (content === null) throw new ValidationError('content is required (HTML string)');
  if (content.length > LIMITS.content) {
    throw new ValidationError('content is too long (max ' + LIMITS.content + ' characters)');
  }

  // --- status ---
  const status = input.status === 'published' ? 'published' : 'draft';

  // --- category ---
  const category = cleanText(input.category, 'category', 60, true);
  const validCats = (categories && Array.isArray(categories.categories)
    ? categories.categories.map((c) => c.slug)
    : []);
  if (!validCats.includes(category)) {
    throw new ValidationError('Unknown category "' + category + '". Valid categories: ' + validCats.join(', '));
  }

  // --- tags ---
  let tags = Array.isArray(input.tags) ? input.tags : [];
  tags = tags
    .map((t) => cleanText(t, 'tag', LIMITS.tag, false).replace(/^#+/, ''))
    .filter(Boolean);
  tags = [...new Set(tags)].slice(0, LIMITS.tags);

  // --- featured ---
  const featured = !!input.featured;

  // --- thumbnail ---
  let thumbnail = '';
  if (input.thumbnail) {
    const t = cleanText(input.thumbnail, 'thumbnail', 140, false);
    if (t) {
      const norm = t.replace(/^\.?\//, '');
      if (!THUMB_RE.test(norm) && !/^https?:\/\/[^\s"'<>]+$/i.test(norm)) {
        throw new ValidationError('thumbnail must be a repo path like images/name.ext or an https:// URL');
      }
      if (norm.includes('..')) throw new ValidationError('thumbnail must not contain path traversal');
      thumbnail = norm;
    }
  }

  // --- seo ---
  const seoIn = input.seo && typeof input.seo === 'object' && !Array.isArray(input.seo) ? input.seo : {};
  const seo = {
    title: cleanText(seoIn.title, 'seo.title', LIMITS.seoTitle, false),
    description: cleanText(seoIn.description, 'seo.description', LIMITS.seoDescription, false),
    keywords: (Array.isArray(seoIn.keywords) ? seoIn.keywords : [])
      .map((k) => cleanText(k, 'seo keyword', LIMITS.seoKeyword, false))
      .filter(Boolean)
      .slice(0, LIMITS.seoKeywords),
  };

  // --- dates ---
  const nowIso = now;
  let publishedAt = existing && existing.publishedAt ? existing.publishedAt : '';
  if (!publishedAt) {
    const p = cleanText(input.publishedAt, 'publishedAt', 40, false);
    publishedAt = ISO_RE.test(p) ? p : nowIso;
  }
  const updatedAt = nowIso;

  // --- author (never trust client override silently; default to actor) ---
  let author = cleanText(input.author, 'author', LIMITS.author, false);
  if (!author) author = cleanText(process.env.ACTOR || 'admin', 'author', LIMITS.author, false);

  return {
    id,
    title,
    excerpt,
    content,
    category,
    tags,
    thumbnail,
    status,
    featured,
    seo,
    author,
    publishedAt,
    updatedAt,
  };
}

module.exports = { validatePost, slugify, ValidationError, SLUG_RE, LIMITS };
