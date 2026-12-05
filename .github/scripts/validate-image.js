// Workflow step: validate an uploaded image file on disk before registering it.
// Usage: node validate-image.js <path> [mimeHint]
//
// Checks:
//   - path is inside images/ and cannot escape it (no traversal)
//   - safe filename pattern, reserved names rejected
//   - real magic bytes match the declared image type (jpg/png/webp/gif)
//   - extension matches the actual type
//   - size is within GitHub-friendly limits (<= 5 MB)
//
// Prints IMAGE_PATH / IMAGE_MIME / IMAGE_BYTES to $GITHUB_ENV on success.

'use strict';

const fs = require('fs');
const path = require('path');

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB - GitHub Pages friendly, well under API limits

const fileArg = process.argv[2] || '';
const mimeHint = (process.argv[3] || '').toLowerCase();

function fail(msg) {
  console.error('::error::' + msg);
  process.exit(1);
}

// --- path safety ---
const norm = path.posix.normalize(fileArg.replace(/\\/g, '/'));
if (!/^images\/[^/]+$/.test(norm)) {
  fail('Image path must be exactly images/<filename> (got "' + fileArg + '").');
}
if (norm.includes('..') || norm.includes('//')) {
  fail('Path traversal is not allowed.');
}
const name = path.posix.basename(norm);
if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(name)) {
  fail('Invalid filename "' + name + '": use letters, numbers, dots, dashes and underscores only (max 120 chars).');
}
if (/\.(json|js|html|htm|css|xml|svg|txt|md|yml|yaml|sh|exe|php|py)$/i.test(name)) {
  fail('Only raster image files (jpg, jpeg, png, webp, gif) can be registered.');
}

// --- file exists ---
const fullPath = path.resolve(norm);
if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
  fail('Image not found at ' + norm +
    '. Commit the file to images/ first (admin upload or a manual GitHub upload), then run this workflow.');
}
const buf = fs.readFileSync(fullPath);
const bytes = buf.length;
if (bytes === 0) fail('Image file is empty.');
if (bytes > MAX_BYTES) {
  fail('Image is ' + (bytes / 1024 / 1024).toFixed(2) +
    ' MB; the limit is 5 MB. Compress or resize it, then try again.');
}

// --- magic bytes ---
function detectType(b) {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
const type = detectType(buf);
if (!type) fail('File is not a supported image (jpg, png, webp, gif only).');

// --- extension matches type ---
const extOk = {
  'image/jpeg': /\.(jpe?g)$/i,
  'image/png': /\.png$/i,
  'image/gif': /\.gif$/i,
  'image/webp': /\.webp$/i,
};
if (!extOk[type].test(name)) {
  fail('File extension does not match actual image type ' + type + '. Rename the file accordingly.');
}
if (mimeHint && mimeHint !== type) {
  fail('Declared MIME type "' + mimeHint + '" does not match actual image type "' + type + '".');
}

// --- export for the manifest step ---
const envFile = process.env.GITHUB_ENV;
if (envFile) {
  fs.appendFileSync(envFile,
    'IMAGE_PATH=' + norm + '\n' +
    'IMAGE_MIME=' + type + '\n' +
    'IMAGE_BYTES=' + bytes + '\n');
}
console.log('Validated image: ' + norm + ' (' + type + ', ' + bytes + ' bytes)');
