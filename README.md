# GamerWorld-Content

Content repository for the GamerWorld gaming blog. Stores posts, categories,
thumbnails and generated indexes, and publishes them via GitHub Pages so the
public site ([GamerWorld](../GamerWorld/)) and the admin dashboard
([GamerWorld-Admin](../GamerWorld-Admin/)) can read them.

This repo is the only place where content is written. All privileged writes
happen inside GitHub Actions with the workflow's own `GITHUB_TOKEN` - nothing
is ever written from a browser without a properly authorized GitHub identity.

## Repository layout

```
posts/*.json            one JSON file per post (published AND drafts)
categories.json         category definitions (slug + name + description)
admins.json             GitHub usernames allowed to modify content (see below)
site.config.json        optional explicit site URL override for sitemap.xml
index.json              GENERATED - published posts for the public site
search-index.json       GENERATED - published posts only
sitemap.xml             GENERATED - published posts only
images/                 image files (jpg/png/webp/gif/svg)
images/manifest.json    GENERATED/maintained - media registry
.github/workflows/      create/update/delete/status/upload/rebuild workflows
.github/scripts/        guard, validation, rebuild and commit helpers
.github/actions/        composite action that regenerates the indexes
```

## Initial setup

1. Create a **public** repository named exactly `GamerWorld-Content` under your
   GitHub account and upload this folder's contents to the repository root.
2. Edit `admins.json` and put your GitHub username in the list (replacing the
   placeholder). Until you do, the workflows automatically accept **only the
   repository owner**, so a fresh single-owner deploy works out of the box.
3. Settings -> Pages -> *Deploy from a branch* -> `main` / `/ (root)`.
4. Settings -> Actions -> General -> Workflow permissions: **Read and write
   permissions** (the workflows commit content).
5. Optional: edit `site.config.json` if your public site will not live at
   `https://<your-username>.github.io/GamerWorld`. Otherwise leave it - the
   workflows derive the URL from the repository owner automatically.

No other configuration is required. Replace nothing else, no secrets.

## The six workflows (Actions tab)

| Workflow | What it does | Extra input size notes |
| --- | --- | --- |
| `Create post` | Validates a JSON payload, writes `posts/<id>.json`, rebuilds indexes, commits | payload must stay under the GitHub dispatch limit (65,535 chars); the admin dashboard falls back to a direct commit for larger posts |
| `Update post` | Updates an existing post by id (id cannot change) | same payload limit |
| `Delete post` | Removes `posts/<id>.json`, rebuilds indexes | thumbnail is kept |
| `Update post status` | Publish / unpublish (`published` / `draft`) | drafts are hidden from the public site |
| `Upload image` | Validates an image already in `images/` (magic bytes, <= 5 MB, name, no traversal) and registers it in `images/manifest.json` | the binary itself is committed via the GitHub Contents API (admin) or a manual GitHub upload - **never** via Base64 dispatch inputs. The `filename` input accepts `pic.jpg` or `images/pic.jpg` |
| `Rebuild content indexes` | Regenerates `index.json`, `search-index.json`, `sitemap.xml` | runs on push and on demand |

Every write workflow starts with `guard.js`, which only lets through actors
listed in `admins.json` (or the repository owner while the file is
unconfigured). Runs are serialized with a `concurrency` group and pushes retry
with rebase if two runs race.

## Post JSON shape

```json
{
  "id": "example-post",
  "title": "Example title",
  "excerpt": "Short summary",
  "content": "<p>Article HTML</p>",
  "category": "minecraft",
  "tags": ["guide"],
  "thumbnail": "images/example-post-thumb.jpg",
  "status": "draft",
  "featured": false,
  "seo": { "title": "", "description": "", "keywords": [] },
  "author": "your-github-username",
  "publishedAt": "2026-12-05T00:00:00.000Z",
  "updatedAt": "2026-12-05T00:00:00.000Z"
}
```

Rules enforced by the workflow validation: id is a lowercase slug
(`[a-z0-9-]`, max 80 chars), title max 140 chars, category must exist in
`categories.json`, tags max 20 x 30 chars, thumbnail must be an
`images/...` path or an `https://` URL (no traversal), status is
`published` or `draft`.

## Generated files

`index.json`, `search-index.json` and `sitemap.xml` contain **published posts
only**. Drafts never leak to the public site; the admin dashboard lists them
through the authenticated GitHub Contents API instead.

The sample posts and SVG thumbnails shipped in `posts/` and `images/` are
seed content so the site renders out of the box. Delete them via the admin
dashboard (or the Actions tab / file editor) whenever you add real content.

## Security notes

- `admins.json` is public when this repo is public. It is a convenience
  allowlist layered on top of GitHub's own permission model - the real
  boundary is that only accounts with `actions: write` on this repository can
  dispatch the workflows. Keep collaborators to zero and rely on your own PAT.
- Never put tokens or secrets anywhere in this repository. The workflows use
  the built-in `GITHUB_TOKEN`; browser uploads use the user's own PAT entered
  at runtime in the admin dashboard and stored only in that browser session.
- Workflow dispatch inputs are hard-capped (payload <= 60,000 chars) and are
  passed to scripts via environment variables, never interpolated into shell.
- GitHub Pages serves this content with a ~10 minute CDN cache, so published
  changes can take up to that long to appear on the public site.
