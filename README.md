# H1Aligner

> **Your first heading is the title. Now it is the filename too.**

[![Obsidian Plugin](https://img.shields.io/badge/Obsidian-Install-483699?logo=obsidian&logoColor=white)](https://obsidian.md/plugins?id=heading-aligner)
[![Guides](https://img.shields.io/badge/Guides-Settings-1f6feb?logo=readme&logoColor=white)](#settings)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-F16061?logo=ko-fi&logoColor=white)](https://ko-fi.com/aikenlin)
[![PayPal](https://img.shields.io/badge/PayPal-donate-00457C?logo=paypal&logoColor=white)](https://paypal.me/aikenlin)

[![Obsidian Downloads](https://img.shields.io/badge/dynamic/json?logo=obsidian&color=483699&label=downloads&query=%24%5B%22heading-aligner%22%5D.downloads&url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json)](https://obsidian.md/plugins?id=heading-aligner)
[![Latest Release](https://img.shields.io/github/v/release/aiken884/obsidian-h1aligner?color=brightgreen)](https://github.com/aiken884/obsidian-h1aligner/releases)
[![CI](https://github.com/aiken884/obsidian-h1aligner/actions/workflows/ci.yml/badge.svg)](https://github.com/aiken884/obsidian-h1aligner/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

H1Aligner is an Obsidian plugin that keeps your note filenames aligned with their first H1 — automatically, quietly, and in one direction only. You write `# A Better Title`, and the file becomes `A Better Title.md`, backlinks intact. No dialogs, no drift, no surprises.

**Why people install it:**

- **Predictable** — one rule (H1 → filename), five clearly-scoped triggers, zero magic
- **Safe** — locks, allowlists, dry-run preview, 20-step undo, and a full protection chain before anything touches disk
- **Link-preserving** — renames go through Obsidian's own `renameFile()`, so every backlink follows

---

### One rule, strictly enforced

The first H1 is always the source of truth: **H1 → filename, never the reverse.** Rename a file by hand and it snaps back on the next trigger — unless you lock that note with a single line of frontmatter (`h1aligner-lock: true`), or use the command / right-click context menu instead of hand-typing it. One predictable rule beats a dozen half-configured behaviors.

### Renames on your terms

H1Aligner lets you decide *when* filenames are allowed to move. Edit-triggered renames respond only to local typing: sync writes and programmatic updates never fire a rename. There are five trigger modes:

- **On file open**
  Renames as soon as you open a note. Great for cleaning up an existing vault as you work through it, with zero extra keystrokes.

- **After editing**
  Waits a couple of seconds after you stop typing, then renames. You keep your writing flow; filenames quietly fall back in line once you pause.

- **Both**
  Combine the two: opening a note and editing its H1 can both trigger a rename. This is the "always in sync" option if you want titles and filenames to match at all times.

- **On leaving a note**
  Only renames the note you just switched away from. The file you are currently looking at never moves under your cursor, which makes this the gentlest option for people who hate it when tabs jump around.

- **Manual only**
  Nothing ever renames itself. You drive every change yourself — from the command palette, your own hotkeys, or the file's right-click / long-press menu (**Rename from first H1**) — perfect if you want H1Aligner's safety features and preview tools, but prefer to pull the trigger yourself.

### Guardrails first

Every rename passes a full protection chain before anything touches disk: frontmatter locks, date-named daily-note protection, folder allowlists and regex excludes, cross-platform filename sanitisation (Windows-reserved names, Obsidian link-breaking characters, the 255-byte filesystem limit), and collision detection that understands case-insensitive filesystems. A vault-wide dry-run preview, a 20-step undo, and a session activity log that answers "why *wasn't* this file renamed?" round out the safety story.

Designed for people who care more about predictability than magic.

### Engineered like it matters

H1Aligner is built with the level of care you'd expect from a tool that touches every filename in your vault. It ships with **664 automated tests** (including property-based fuzzing of the sanitiser and the experimental tag-mover across thousands of random inputs each), **76 end-to-end scenarios** driven against the real production bundle, mutation testing on the highest-risk logic to verify the tests actually catch regressions (not just execute the code), and continuous integration on every push to `main` and every pull request. It is verified on desktop and mobile, localised in **English, Traditional Chinese and Japanese** following your Obsidian language setting, and it is free and open source, MIT-licensed.

---

**Best for** people who treat the first H1 as the real title of a note and want filenames to stay clean without surprises.

## Commands

| Command | What it does |
|---|---|
| **Rename active file from first H1** | On-demand rename. Bypasses trigger mode and include/exclude scope (an explicit action is consent), still honours ignored folders and locks. Always reports its outcome. Also in the file's right-click / long-press menu as **Rename from first H1** (not shown for notes in ignored folders). |
| **Preview all renames (dry run)** | Scans the vault within scope and groups results into Rename, Conflicts, Errors, and Skipped. Notes excluded by ignore/include/exclude are **counted** (not listed as skipped rows). Only Rename items can be applied; targets are re-verified at apply time and changed rename settings require a new preview. Right-click a **folder** for the same preview scoped to that folder. |
| **Explain this note** | Read-only: says why the active markdown note would or would not be renamed (ignored folder, include miss, exclude pattern, lock, no H1, or the proposed name), or that renaming is paused until an invalid exclude pattern is fixed. Does not rename, write, or lock. |
| **Undo last rename** | Reverts the most recent rename this session (up to 20 levels). Verifies file identity, so it never reverts a stranger that took over the old path. A failed undo keeps its history entry for retry — or tap **Undo** on the notice itself, right after a successful rename. |
| **Show recent activity** | Session log of every rename decision — trigger source, outcome, skip reason. In-memory only, no telemetry. A **Copy** button in the window puts the same text (newest first, one line per entry) on the system clipboard; nothing is copied until you press it, and if the clipboard is unavailable you get a notice and can still select the text by hand. |
| **Lock or unlock this note** | Toggles `h1aligner-lock` on the active note, decided from its real frontmatter (never a stale cache). The right-click file menu offers the same thing as one explicit item — **Lock this note** or **Unlock this note**, chosen from the cached lock state — never a toggle: clicking it is idempotent, so a stale menu label can never accidentally unlock a note that is actually locked. |

## Settings

| Setting | Default | Notes |
|---|---|---|
| Rename trigger | On file open | The five modes above. The manual command always works. |
| Ignore folders | `.trash` | Prefix match; `/` means the vault root layer. Separate several with commas or semicolons (`、` is part of a folder name, not a separator; put double quotes around a name that contains a comma or semicolon, e.g. `"a,b"`). Ignore wins over Include if the same folder is in both lists. The Obsidian config folder is always ignored automatically. |
| Include only these folders | *(empty)* | Allowlist mode — when non-empty, only notes inside these folders are auto-renamed. Separate several with commas or semicolons (e.g. `/, notes`). `/` means the vault root layer (root files only). The manual command is not limited by this whitelist (Ignore still applies). |
| Exclude filename patterns | `^\d{4}-\d{2}-\d{2}$` | One regex per line, tested against the note name (unanchored — use `^`/`$` for exact names). Invalid drafts are kept separate and pause new renames until fixed. The default protects date-named daily notes. |
| Respect frontmatter lock | ✅ on | Notes with `h1aligner-lock: true` are never renamed — set it by hand, or use the command / right-click context menu. |
| Use frontmatter title when there is no H1 | ❌ off | For notes **without a usable first H1**, use the text of the frontmatter `title` property as the name instead of skipping the note. A first H1 always wins; only text titles count (arrays, numbers and empty values are ignored). When renaming, the title is taken from the note's current text (the open editor's content, or the file when the note is not open) rather than from Obsidian's cache, which can lag behind an edit. |
| Filename template | `{{h1}}` | Tokens: `{{h1}}` (required), `{{date}}` (file creation date), `{{date:FORMAT}}` with `YYYY/MM/DD/HH/mm/ss`. Creation date keeps renames idempotent. |
| When the target name is taken | Skip | Or append the first free ` 1`, ` 2`, … |
| Allow case-only renames | ✅ on | Turn off to skip `linker.md → Linker.md` style flips. |
| Preserve old name as alias | ❌ off | Appends the previous filename to frontmatter `aliases` so the old name still works in the quick switcher. |
| Trim whitespace | ✅ on | Strip leading/trailing whitespace from the H1 text. |
| Replace illegal characters | ✅ on | Windows-invalid and Obsidian link-breaking characters → replacement char. Path separators are always replaced. |
| Replacement character | ` ` (space) | Single character; illegal characters are rejected; empty deletes instead. |
| Maximum filename length | `150` | 1–255 code points; additionally capped at 255 UTF-8 bytes for filesystem compatibility. |
| Notice level | Off | For automatic renames: Off / Errors only / All. Manual actions always report. When "Move tags to frontmatter" is enabled, a note that only had tags moved (no filename change) also gets a notice at "All", and skip notices from manual actions and "All" note when tags were moved alongside the skip. |
| File-open / edit debounce | `100` / `2000` ms | Advanced. The edit debounce is deliberately generous — renaming mid-typing is disruptive. Obsidian saves about 2 seconds after you stop typing and the rename waits for that, so a value below `2000` does not rename any sooner. |

A live **preview field** shows the filename a sample H1 would produce with your current settings. On first run a one-time **onboarding dialog** explains the one-way contract and offers a cautious Manual-only start.

## Experimental: Move tags to frontmatter

**Off by default.** A separate "Experimental" section at the bottom of settings lets you opt in to collecting inline `#tags` from a note's body into its `tags` frontmatter property, alongside the rename. It ships off, with a visible warning, because — unlike the rest of the plugin — it can modify note content, not just the filename.

- **Runs whenever the rename flow runs** — including alignment-only passes where the filename doesn't change — but never for locked notes, and never while you're still typing (an edit-triggered rename never touches tags, so a half-typed `#tag` is never collected mid-keystroke).
- **Body tag handling**, three modes: *Keep* (copy only, body untouched — the default), *Remove the #* (keeps the word), or *Remove whole tag* (also removes one leading space; a tag mid-sentence will change the sentence).
- **Tag detection trusts Obsidian's own `metadataCache`** — never a self-written regex — so it automatically excludes tags inside code blocks, inline code, URLs, math, and frontmatter (the parser never produces a tag there), plus tags inside headings, link text, and Obsidian `%%comments%%` (excluded by this plugin on purpose, so H1 text and link syntax are never touched). Purely numeric tags like `#123` are correctly ignored too — Obsidian itself never treats them as valid tags.
- **Frontmatter is rewritten** via `processFrontMatter()`, same as the alias feature above — existing `tags` are merged and de-duplicated (case-insensitively), but the whole frontmatter block is re-serialised, which **removes any YAML comments** inside it.
- Tag names are moved **verbatim** — never auto-cleaned, never renamed, including tags accidentally polluted by trailing CJK punctuation.
- Batch preview marks affected rows with the tag count (e.g. `+2 tags`), and the session activity log records how many tags moved and how many were skipped as stale.

Recommended: enable **File Recovery** (Obsidian core plugin) before turning this on, and try it on a backup or a small folder first.

## How it works

```
trigger: file-open (100ms) | editor-change (local typing only, 2s —
         Sync/programmatic writes never trigger) | both | on-leave
         (renames the note you switched away from) | manual command
         (editor-change waits, if needed, until the autosave is indexed)
    └─ scope filter: .md + ignoreFolders + includeFolders allowlist
       + basename exclude patterns (daily-notes date pattern by default)
        └─ RenameService.renameFromH1(file)
            ├─ L0 frontmatter lock (`h1aligner-lock: true`) → skip
            ├─ extract first H1 (no usable H1 and the opt-in title setting on
            │  → the frontmatter `title` text stands in for it)
            │     ├─ MetadataCache (preferred — covers Setext for free)
            │     └─ linear scan fallback (ATX only; BOM-aware,
            │        CommonMark-conformant code-fence + closing-# rules)
            ├─ render name template ({{h1}}, {{date}} from file CREATION
            │  time — stable, so renames are idempotent)
            ├─ sanitize filename
            │     ├─ NFC normalise
            │     ├─ strip control chars (preserve tab/LF/CR for collapse)
            │     ├─ replace illegal `\ / : * ? " < > |` (Windows) and
            │     │  `# ^ [ ]` (break Obsidian links) with the replacement char
            │     │  (path separators are replaced unconditionally)
            │     ├─ trim + collapse whitespace
            │     ├─ strip leading dots / trailing dots+spaces
            │     ├─ append `_` for Windows reserved names,
            │     │  including stems (CON, AUX.notes, ...)
            │     ├─ truncate to 150 code points
            │     └─ cap at 255 UTF-8 bytes incl. extension
            │        (APFS / ext4 / NTFS NAME_MAX)
            ├─ guard layers
            │     ├─ L1 no H1 (or title)       → skip; also when it still holds an
            │     │     unfilled `{{title}}` / `{{date}}` / `{{time}}`
            │     ├─ L2 empty after sanitize   → skip
            │     ├─ L3 same as current name   → skip (idempotent);
            │     │     'case-only' skip when that policy is off
            │     └─ L4 collision (case- and NFC-insensitive sibling
            │           scan, NTFS/APFS semantics) → skip, or append
            │           the first free " 1", " 2", … when configured
            └─ app.fileManager.renameFile(file, newPath)
                └─ recorded in the session undo history (20 levels)
```

Backlinks update automatically because the plugin uses `app.fileManager.renameFile()` (not `vault.rename`). Concurrency is handled by a serial chain Promise plus a per-file in-progress set; rapid file switches don't race.

## Behaviour notes

**Case-only renames are intentional.** On case-insensitive, case-preserving filesystems (NTFS, APFS), `linker.md` with `# Linker` becomes `Linker.md` on the next trigger. Filename casing is part of the alignment contract; turn it off in settings if you prefer a still file tree. Where the storage refuses such a rename (seen on Android), the note goes through a temporary name; links to it are then not rewritten and keep the old casing in their text (they still resolve, since Obsidian ignores case when following a link). On Android the old name can, rarely, stay behind as a leftover entry; the plugin then says so. **Do not delete that entry** (it deletes the note): restart Obsidian and it is gone.

**Unsaved typing is never used.** Obsidian saves and indexes about 2 seconds after you stop typing; until then a note is not renamed from its old H1 (manual, open and leave wait; previews say it is not indexed yet).

**Manual commands always notify.** The Notice level setting only controls automatic renames. Manual invocations always report their outcome — including skip reasons like `no-h1`, `locked`, or `collision`.

**Daily notes are protected by default.** Date-named notes (`2026-07-03.md`) are never auto-renamed thanks to the default exclude pattern. Remove it if you actually want that.

**Template placeholders are not names.** If the H1 (or the title used instead) still contains `{{title}}`, `{{date}}` or `{{time}}`, no command or trigger renames the note until you replace it. A template with a fixed H1 such as `# Meeting notes` is a real heading, so every note made from it is renamed to that. Leave the H1 out of a default template, or use the on-leave or manual trigger.

**Undo is session-scoped.** Up to 20 renames, newest first, this session only. Undo restores the filename only: an old-name alias or moved tags that the same rename wrote to frontmatter stay in place. If the H1 still differs from the restored name and an automatic trigger is active, the next trigger renames it again — lock the note or fix the H1 to make the old name stick. When a rename shows a notice, that notice itself carries an **Undo** button for about 8 seconds — no command palette required. A toast that a later rename has superseded (of the same or a different file) refuses to undo and tells you to use the command instead, so an old toast can never revert the wrong thing.

## ⚠️ Do not pair with these plugins

H1Aligner manages the filename ⇄ H1 relationship one way. Running plugins that also touch it invites rename loops and lost edits. Pick one and disable the others:

| Plugin | Why it conflicts |
|---|---|
| [Filename Heading Sync](https://github.com/dvcrn/obsidian-filename-heading-sync) | Two-way sync — will fight H1Aligner on every trigger |
| [File Title Updater](https://github.com/wenlzhang/obsidian-file-title-updater) | Also renames files from titles; overlapping responsibility |
| [Auto Filename](https://github.com/rcsaquino/obsidian-auto-filename) | Renames files from content; overlapping responsibility |
| [Linter](https://github.com/platers/obsidian-linter) — *file name* rules only | Disable its filename rules, or don't use H1Aligner |

## Installation

H1Aligner is available in Obsidian's [Community plugins directory](https://community.obsidian.md/plugins/heading-aligner).

**From Obsidian** (recommended):

1. Open **Settings → Community plugins → Browse**.
2. Search for **H1Aligner**.
3. Select it, then choose **Install** and **Enable**.

**From source** (development or unreleased builds):

1. Clone this repo, then run `npm install && npm run build`.
2. Copy `main.js`, `manifest.json`, and `styles.css` into `<vault>/.obsidian/plugins/heading-aligner/`.
3. Enable it under Settings → Community plugins.

Requires Obsidian 1.13.0+. Works on desktop and mobile (`isDesktopOnly: false`, verified on macOS and iOS).

## Development

```bash
npm run dev            # watch-mode build
npm run build          # type-check + production build
npm run lint           # official obsidianmd eslint ruleset (community-scan clean)
npm test               # 664 unit tests (vitest, incl. property-based)
npm run test:coverage  # + v8 coverage report
npm run test:e2e       # 76 E2E scenarios against the built bundle
npm run test:mutation  # Stryker mutation testing (src/tag-mover.ts) — see docs/mutation-testing-tag-mover.md
```

```
src/
  main.ts              # plugin entry + trigger wiring + commands
  heading.ts           # first-H1 extraction (cache + scan)
  filename.ts          # sanitisation algorithm
  template.ts          # filename template renderer (pure)
  edit-index-gate.ts   # edit trigger: wait until the typed text is indexed
  rename-service.ts    # serial rename queue + guard layers + dry run + aliases
  tag-mover.ts          # experimental tag→frontmatter: filtering, merge, body rewrite (pure)
  tag-move-policy.ts   # tag-move typing guard + activity detail formatting (pure)
  skip-reason.ts       # shared localized skip-reason text (batch modal + notices)
  explain-note.ts      # "Explain this note" text from scope + dry-run outcome (pure)
  settings.ts          # schema + defaults + validation + migration
  settings-tab.ts      # SettingTab UI + live preview
  batch-modal.ts       # dry-run preview modal
  batch-triage.ts      # pure batch status classification
  activity-modal.ts    # session activity viewer
  onboarding-modal.ts  # one-time first-run dialog
  scope.ts / ignore.ts / debounce.ts / notice.ts / history.ts /
  activity-log.ts / i18n.ts        # pure, obsidian-free, fully unit-tested
styles.css             # modal/settings styles
docs/MOBILE-TESTING.md              # real-device checklist (iPhone / Android)
docs/mutation-testing-tag-mover.md  # Stryker results + ground-truth verification notes
```

All logic lives in pure modules (the only Obsidian runtime import in them is `parseYaml`, for reading the frontmatter title); the Obsidian-coupled files are thin shells exercised by the E2E suite. CI runs lint, build, and both suites on every push to `main` and every pull request. See [CHANGELOG.md](./CHANGELOG.md) for version history and [RELEASING.md](./RELEASING.md) for the release flow.

## Privacy

H1Aligner runs entirely on your device. It makes **zero network requests** and collects **zero telemetry** — the production bundle's only import is the Obsidian API itself. The vault-wide file listing shown in the community directory's capability disclosure comes from one place: the batch preview — the *Preview all renames (dry run)* command and the folder right-click *Preview renames in this folder* — which must enumerate your notes to tell you what would be renamed (and how many sit outside your filters). Those paths are used in-memory for that preview and nothing else; the session activity log also lives in memory only and vanishes when Obsidian closes. The recent-activity window's **Copy** button writes the on-screen log text (note paths and new names) to your clipboard only when you press it.

## Support

If H1Aligner keeps your vault tidy, you can support its development on [Ko-fi](https://ko-fi.com/aikenlin) (card or PayPal) or directly via [PayPal](https://paypal.me/aikenlin). Entirely optional — the plugin is and stays free.

## License

[MIT](./LICENSE) © 2026 Aiken Lin

---

*Built by a solo developer who wanted filenames to be as intentional as the notes they hold.*
