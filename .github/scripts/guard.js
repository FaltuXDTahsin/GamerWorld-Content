// Guard: verify that the GitHub actor is allowed to modify content.
// Runs at the start of every write workflow in GamerWorld-Content.
//
// Authorization model (defense in depth):
//   1. GitHub itself only lets users with `actions: write` on this repository
//      dispatch these workflows (the real security boundary).
//   2. This guard additionally checks that the actor is listed in admins.json.
//   3. If admins.json is still unconfigured (placeholder or empty), the guard
//      falls back to allowing ONLY the repository owner, so a fresh deploy
//      works immediately for the single owner without editing anything.
//
// Failure messages are emitted with ::error:: so they show up in the
// workflow run summary on GitHub.

'use strict';

const fs = require('fs');

const actor = String(process.env.ACTOR || process.env.GITHUB_ACTOR || '').trim();
const owner = String(process.env.GITHUB_REPOSITORY_OWNER || '').trim();

if (!actor) {
  console.error('::error::No actor in context - refusing to run.');
  process.exit(1);
}

let list = [];
let configValid = false;
try {
  const raw = JSON.parse(fs.readFileSync('admins.json', 'utf8'));
  list = (Array.isArray(raw.admins) ? raw.admins : [])
    .map((a) => String(a || '').trim().toLowerCase())
    .filter(Boolean);
  configValid = true;
} catch (e) {
  console.warn('::warning::admins.json is missing or invalid: ' + e.message);
}

const PLACEHOLDER_RE = /replace|your[-_]?username|example\.com|<|>/i;
const hasRealEntries = list.length > 0 && list.every((a) => !PLACEHOLDER_RE.test(a));

const actorLc = actor.toLowerCase();
const ownerLc = owner.toLowerCase();

if (configValid && hasRealEntries) {
  if (list.includes(actorLc)) {
    console.log('Authorized: @' + actor + ' is listed in admins.json.');
    process.exit(0);
  }
  console.error('::error::Access denied: @' + actor +
    ' is not listed in admins.json. Only allowed admins can modify content.');
  process.exit(1);
}

// Unconfigured allowlist: fall back to repository owner only.
if (ownerLc && actorLc === ownerLc) {
  console.log('Authorized: @' + actor +
    ' is the repository owner (admins.json is not configured yet - add your username to it).');
  process.exit(0);
}

console.error('::error::Access denied: @' + actor +
  ' is not authorized. admins.json is unconfigured, so only the repository owner (@' +
  (ownerLc || 'unknown') + ') may modify content.');
process.exit(1);
