# Releasing H1Aligner

## Pre-release maintenance cadence

Run once before every **minor** release:

**Scope (maintainer rule, 2026-12-22):** verify only what changed since the last passing run; unchanged items carry over (note which build they passed on in the Verification Log). Run the full checklist only when the maintainer asks.

1. `npm outdated` — check whether dev dependencies have fallen behind (Dependabot also opens a grouped PR every month).
2. Check the obsidian typings: `devDependencies.obsidian` is currently `^1.13.1`, and `manifest.json`'s `minAppVersion` is `1.13.0` (raised from `1.8.7` in 0.11.1 — the declarative Settings API forced this; see the note below). If the code starts using APIs newer than the current `minAppVersion`,
   bump all three together: `devDependencies.obsidian`, `manifest.json`'s `minAppVersion`, and a new entry in `versions.json`.
   (Dependabot is configured to ignore the `obsidian` package — bumping the typings is a deliberate decision, not automated.)
3. Run the on-device checklist in `docs/MOBILE-TESTING.md` (iPhone + Android), and record the results in that file's verification log table.
4. **`minAppVersion` must be true, not just true-enough for local lint.** `npm run lint` (`eslint-plugin-obsidianmd`'s `no-unsupported-api` rule) checks every API call against `manifest.json`'s declared `minAppVersion` — if it flags something, that's real: either the code needs a version-gated fallback, or `minAppVersion` needs to go up. **Never suppress this with a local ESLint override** (file-scoped rule config, inline disable, etc.) to make a "this call is only reachable at runtime on versions that support it" argument — the Obsidian community-plugin review runs the same kind of check against the *real* `minAppVersion`, has no visibility into this repo's ESLint config, and will reject the release for exactly what the override hid locally. (0.11.0 shipped this way and was pulled from the directory for it — see CHANGELOG.md's 0.11.1 entry.) If `npm run lint` is clean with zero overrides, that's meaningful signal that review will pass too; if it's only clean *because of* an override, it isn't.

## Versioning

H1Aligner follows [Semantic Versioning](https://semver.org/):

- **MAJOR** — breaking changes to settings schema or default behaviour
- **MINOR** — new features that don't break existing setups
- **PATCH** — bug fixes only

The version number lives in **three** files and must agree:

1. `package.json`     → `"version": "X.Y.Z"`
2. `manifest.json`    → `"version": "X.Y.Z"`
3. `versions.json`    → maps each plugin version to the minimum supported Obsidian version

You never edit them by hand: `npm version` keeps all three in sync (see below).

> **Tag convention**: the Obsidian community plugin loader requires the GitHub
> release tag to be **exactly the version with no `v` prefix** (`0.1.0`, not
> `v0.1.0`). The repo's `.npmrc` sets `tag-version-prefix=""` so `npm version`
> creates the correctly-named tag automatically.

## Release-candidate gate

Run these checks against the exact release-candidate tree before creating the version commit or tag:

```bash
git fetch origin
git diff --check $(git merge-base origin/main HEAD)...HEAD   # everything since main, not only unstaged edits
npm ci
npm run lint     # runs eslint with --max-warnings 0: obsidianmd command/sentence-case/manifest rules are warn-level
npm run build
npm test
npm run test:e2e
```

- Before `npm version`: `manifest.json`, `package.json`, and `versions.json` still show the previous release, and `CHANGELOG.md` already has the new `## X.Y.Z — YYYY-MM-DD` section (Release flow step 3). After `npm version`: all four describe X.Y.Z.
- Perform the desktop smoke test in a real vault, including upgrade behavior
  from the previous release.
- For UI changes, complete the iPhone and Android scenarios in
  [`docs/MOBILE-TESTING.md`](docs/MOBILE-TESTING.md) and record the result.
- Keep dependency-only updates separate from a feature release unless they are
  required to resolve a release-blocking issue.

## Release flow

```bash
# 0. If the release lives on a feature branch (e.g. feature/0.12.0-batch2): merge origin/main
#    into that branch first, resolve conflicts, and pass the gate and the on-device checklist there.
# 1. Clean state, up to date with origin
git fetch origin
git switch main
git merge --ff-only origin/main
git merge --ff-only <feature-branch>   # only when releasing a feature branch
git status                             # clean, on main

# 2. Full release-candidate gate (see above; `npm run lint` already fails on warnings)

# 3. Release notes: turn "## Unreleased" in CHANGELOG.md into "## X.Y.Z — YYYY-MM-DD"
#    (summary line, per-item test counts, on-device status), update the README test
#    counts if they changed, and commit "docs: 準備 X.Y.Z 發版說明"

# 4. Smoke-test in a real vault — needs GUI Obsidian (Mac/PC, not Home):
#    copy main.js + manifest.json + styles.css over the previous release in
#    <vault>/.obsidian/plugins/heading-aligner/, reload Obsidian, confirm settings
#    survived the upgrade, verify behaviour on a few files, and record it in
#    docs/MOBILE-TESTING.md's Verification Log

# 5. Bump the version (updates package.json + manifest.json + versions.json,
#    commits, and creates the un-prefixed annotated tag X.Y.Z)
npm version patch             # or: minor / major

# 6. Push the commit and the tag
#    (`origin` has two push URLs: GitHub is primary, the home Forgejo gets a copy.
#     Only the GitHub push triggers release.yml. Afterwards optionally compare both
#     remotes with the ls-remote diff in CLAUDE.md "遠端倉庫".)
git push origin main
git push origin X.Y.Z
```

Pushing the tag triggers `.github/workflows/release.yml`, which first checks that the tag equals the
`manifest.json` / `package.json` versions and has a `versions.json` entry
(`scripts/check-release-version.mjs`), then builds the
plugin, runs the tests, and creates a **draft GitHub release** with `main.js`,
`manifest.json` and `styles.css` attached as individual assets.

Then on GitHub:

1. Open **Releases**, find the draft for `X.Y.Z`.
2. Write the changelog summary — what's new, what's fixed, breaking changes.
3. Publish.

### Manual fallback (if Actions is unavailable)

Draft a release yourself: tag `X.Y.Z` (no `v` prefix), title `X.Y.Z`, and
attach `main.js` + `manifest.json` + `styles.css` as individual binary assets
— not inside a zip.

## Obsidian community plugin submission (first release only)

Submission process (current as of 2026 — via the community.obsidian.md website; no longer a fork-and-PR against obsidian-releases):

1. Confirm the repo root contains `README.md`, `LICENSE`, and `manifest.json`, and that at least one
   GitHub release has been published (tag = manifest version, no `v` prefix, with `main.js` + `manifest.json` + `styles.css` attached).
2. Log in to [community.obsidian.md](https://community.obsidian.md) and link your GitHub account to verify repo ownership.
3. Sidebar **Plugins → New plugin** → enter the repo URL → agree to the developer policy → **Submit**.
4. The automated check bot gives real-time feedback. Common checkpoints: `id` may only contain lowercase letters and hyphens, must not contain "obsidian", and must not end with "plugin" (✅ `heading-aligner` — note: digits are not allowed, `h1aligner` was previously rejected for this reason);
   description ≤ 250 characters and ending with a period; `minAppVersion` is set; `fundingUrl` restricted to financial-support-service links (✅ PayPal is already set);
   plugins using Node/Electron APIs must set `isDesktopOnly: true` (✅ this plugin uses zero Node APIs, `false` has been verified);
   command IDs must not include the plugin ID prefix (✅).
5. If corrections are needed: after making changes, publish a new release (with an incremented version) to re-trigger the checks.
6. After passing the automated checks (Scorecard), the plugin is listed in the Community plugins browser right away; the directory and `community-plugins.json` mark it "has not been manually reviewed by Obsidian staff". Manual review by Obsidian staff is not a prerequisite for listing.

### Subsequent version updates and re-review

Publishing a new GitHub release is picked up automatically for the version number and release assets — but **every release is also re-scanned by the automated Scorecard review**, and a failure pulls the plugin from the public listing (this happened to 0.11.0 over a `minAppVersion` mismatch; see CHANGELOG.md's 0.11.1 entry). Two things learned the hard way from that incident:

- **Getting re-listed after a failed review is not automatic.** The public Scorecard page (`community.obsidian.md/plugins/<id>`) and the `community-plugins.json` mirror only reflect the result *after* a review has actually run — they give no sign that one is waiting to be triggered. Log in to `community.obsidian.md/developer/plugins/<id>` (developer dashboard, requires the account that owns the listing) and check the **Reviews** section: if it shows `Pending` or looks stalled, click **Review branch** to actually trigger that review. It will not run on its own on any useful timeline.
- After releasing a fix for a failed review, verify via the developer dashboard (not the public page) that the Reviews section shows `Completed` / `Passed` for the new commit before considering the incident closed.

Post-release promotion (optional): the forum's Share & Showcase section, the Discord `#updates` channel (requires the developer role).

## Post-release verification

- [ ] Fresh vault: install via Community plugins (or BRAT pre-listing), enable, verify a basic rename works.
- [ ] Existing vault: ensure no breakage on update.
- [ ] Check the GitHub Release page shows `main.js` + `manifest.json` + `styles.css` as assets.
- [ ] Confirm README's test counts (the "Engineered like it matters" paragraph and the `npm test` / `npm run test:e2e` comments under Development) match the released suite — they are updated in Release flow step 3.
- [ ] Check the developer dashboard (`community.obsidian.md/developer/plugins/heading-aligner`) Reviews section for the new commit; if it's stuck on `Pending`, click **Review branch** (see "Subsequent version updates and re-review" above).
