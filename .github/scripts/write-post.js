// Workflow step: write (create/update) a post file from a dispatch payload.
// Usage: node write-post.js <create|update>
// Env: PAYLOAD (JSON string), ACTOR
//
// Exit codes: 0 = written, 1 = validation failure (message printed as ::error::).

'use strict';

const fs = require('fs');
const path = require('path');
const { validatePost, ValidationError } = require('./validate-post.js');

const mode = process.argv[2];
if (mode !== 'create' && mode !== 'update') {
  console.error('::error::Usage: node write-post.js <create|update>');
  process.exit(1);
}

const raw = process.env.PAYLOAD || '';
if (!raw.trim()) {
  console.error('::error::PAYLOAD input is empty.');
  process.exit(1);
}
if (raw.length > 60000) {
  console.error('::error::PAYLOAD is ' + raw.length +
    ' characters; the GitHub limit for workflow inputs is 65,535. Trim the content or commit the post file directly.');
  process.exit(1);
}

let input;
try {
  input = JSON.parse(raw);
} catch (e) {
  console.error('::error::PAYLOAD is not valid JSON: ' + e.message);
  process.exit(1);
}

let categories;
try {
  categories = JSON.parse(fs.readFileSync('categories.json', 'utf8'));
} catch (e) {
  console.error('::error::categories.json is missing or invalid: ' + e.message);
  process.exit(1);
}

const POSTS_DIR = 'posts';
const file = (id) => path.join(POSTS_DIR, id + '.json');

try {
  const existingPath = mode === 'update' && input && input.id
    ? file(String(input.id).toLowerCase())
    : null;
  let existing = null;
  if (existingPath && fs.existsSync(existingPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(existingPath, 'utf8'));
    } catch (e) {
      console.error('::error::Existing post file is corrupt (' + existingPath + '): ' + e.message);
      process.exit(1);
    }
  }

  const post = validatePost(input, existing, categories);
  const target = file(post.id);

  if (mode === 'create') {
    if (fs.existsSync(target)) {
      console.error('::error::Duplicate post: "' + post.id +
        '" already exists. Use the Update Post action instead.');
      process.exit(1);
    }
    fs.mkdirSync(POSTS_DIR, { recursive: true });
    fs.writeFileSync(target, JSON.stringify(post, null, 2) + '\n');
    console.log('Created ' + target + ' (' + post.status + ')');
  } else {
    if (!existing) {
      if (existingPath && !fs.existsSync(existingPath)) {
        console.error('::error::Post not found: ' + (input.id || '(no id)') +
          '. Nothing to update.');
      }
      process.exit(1);
    }
    fs.writeFileSync(target, JSON.stringify(post, null, 2) + '\n');
    console.log('Updated ' + target + ' (' + post.status + ')');
  }

  console.log('Post summary: id=' + post.id + ' title="' + post.title +
    '" category=' + post.category + ' status=' + post.status +
    ' featured=' + post.featured + ' bytes=' + Buffer.byteLength(JSON.stringify(post)));
} catch (err) {
  if (err instanceof ValidationError) {
    console.error('::error::Invalid post payload: ' + err.message);
  } else {
    console.error('::error::Unexpected failure: ' + (err && err.stack || err));
  }
  process.exit(1);
}
