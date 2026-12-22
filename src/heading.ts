import type { CachedMetadata } from 'obsidian';

/**
 * heading.ts — First-H1 extraction.
 *
 * Behaviour (per Aiken Q1 拍板 A1):
 *   - Strategy A (preferred): first *usable* (non-empty after trim) level-1
 *     heading from `MetadataCache.headings`. Covers Setext H1 for free because
 *     Obsidian's parser normalises both ATX and Setext into the cache.
 *     Empty-after-trim H1s are skipped, matching Strategy B's keep-scanning rule.
 *   - Strategy B (fallback): linear scan of raw markdown when the cache has no
 *     usable H1. ATX `# ` ONLY — Setext NOT parsed manually (per Q1). Blocks
 *     the cache marks as non-heading are skipped; `%%` / `$$` blocks and code
 *     fences are skipped on their markers; a candidate after unvouched HTML is
 *     refused ('unsure'): no name rather than a wrong one.
 *
 * Scan conformance notes (CommonMark):
 *   - A leading UTF-8 BOM is stripped before scanning (Windows tool exports).
 *   - Code fences may be indented 0-3 spaces; a fence closes only on a line of
 *     the same fence character, at least as long as the opener, with nothing
 *     but whitespace after it. Backtick openers whose info string contains a
 *     backtick are not fences.
 *   - An ATX closing sequence must be separated from the text by a space/tab,
 *     so `# C#` yields `C#`, while `# Title ###` yields `Title`.
 */
/** 'unsure': the scan saw a line it cannot vouch for, so no name at all. */
export type HeadingSource = 'cache' | 'scan' | 'none' | 'unsure';

export interface HeadingExtractionResult {
    h1: string | null;
    source: HeadingSource;
}

const FRONTMATTER_FENCE = /^---\s*$/;
// Obsidian's frontmatter dialect closes ONLY on '---' (not YAML's '...').
const FRONTMATTER_END = /^---\s*$/;
// Opening/closing code fence: 0-3 leading spaces, run of ≥3 backticks or
// tildes, then the (possibly empty) info string.
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
// ATX H1: 0-3 leading spaces, `#` NOT followed by another `#`, whitespace,
// heading text (the optional closing sequence is cut by stripClosingHashes).
const ATX_H1 = /^ {0,3}#(?!#)[ \t]+(.+)$/;
// A line that is only `#` + closing sequence (`# #`, `# ##`) is an EMPTY
// heading per CommonMark — treated like `#` alone: keep scanning.
const ATX_H1_EMPTY = /^ {0,3}#(?!#)([ \t]+#+)?[ \t]*$/;

// Top-level `h1aligner-lock: true` (YAML booleans are unquoted or quoted;
// nested/indented keys deliberately do NOT count). A YAML trailing comment
// needs whitespace before '#' — `true#x` is the string "true#x", not a lock.
const LOCK_LINE = /^h1aligner-lock:\s*(true|"true"|'true')(?:\s+#.*)?\s*$/i;

/**
 * Whether a frontmatter value counts as "locked". Shared by every lock check
 * that reads a value already parsed out of frontmatter (metadataCache or a
 * processFrontMatter callback) — case-insensitive on strings so quoted YAML
 * ("True") agrees with the raw-content fallback scan in hasFrontmatterLock.
 */
export function isLockValue(v: unknown): boolean {
    return v === true || (typeof v === 'string' && v.toLowerCase() === 'true');
}

/**
 * Content-fallback lock check: when the metadata cache is not populated yet,
 * rename-service scans the raw content it just read for the frontmatter lock.
 */
export function hasFrontmatterLock(content: string): boolean {
    if (typeof content !== 'string' || content.length === 0) return false;
    const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
    const lines = text.split(/\r?\n/);
    if (!FRONTMATTER_FENCE.test(lines[0] ?? '')) return false;
    for (let i = 1; i < lines.length; i++) {
        if (FRONTMATTER_END.test(lines[i])) return false;
        if (LOCK_LINE.test(lines[i])) return true;
    }
    return false;
}

/**
 * Frontmatter `title` as a filename source (opt-in fallback when a note has no
 * usable H1). Only a string counts: whitespace runs (JS `\s`, so newlines and
 * Unicode spaces too) collapse to one space and the ends are trimmed; empty,
 * non-string (array, number, boolean, object, null) → null. Numbers are
 * ignored deliberately — `title: 2025` is a YAML number; quote it to use it.
 */
export function normalizeTitleValue(v: unknown): string | null {
    if (typeof v !== 'string') return null;
    const s = v.replace(/\s+/g, ' ').trim();
    return s.length > 0 ? s : null;
}

/**
 * Frontmatter `title` read from RAW file content (never metadataCache, which
 * can lag the file by a few ms after an auto-save). Locates the leading
 * `---` block with the same dialect as the lock scan and hands the YAML to
 * `parse` (Obsidian's `parseYaml`, injected so this stays pure). A missing
 * block, a parse error or a non-mapping result → null; the value then goes
 * through normalizeTitleValue.
 */
export function extractFrontmatterTitle(
    content: string | undefined,
    parse: (yaml: string) => unknown,
): string | null {
    if (typeof content !== 'string' || content.length === 0) return null;
    const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
    const lines = text.split(/\r?\n/);
    if (!FRONTMATTER_FENCE.test(lines[0] ?? '')) return null;
    let end = -1;
    for (let i = 1; i < lines.length; i++) {
        if (FRONTMATTER_END.test(lines[i])) {
            end = i;
            break;
        }
    }
    if (end === -1) return null;
    try {
        const fm = parse(lines.slice(1, end).join('\n'));
        if (fm === null || typeof fm !== 'object' || Array.isArray(fm)) return null;
        return normalizeTitleValue((fm as Record<string, unknown>).title);
    } catch {
        return null;
    }
}

/**
 * `text` without an ATX closing `#` run, which must be preceded by a space or
 * tab (CommonMark). Not a regex: that was quadratic on long runs of spaces.
 */
function stripClosingHashes(text: string): string {
    const s = text.trimEnd();
    let i = s.length;
    while (i > 0 && s[i - 1] === '#') i--;
    return i < s.length && (s[i - 1] === ' ' || s[i - 1] === '\t') ? s.slice(0, i) : s;
}

/** Root blocks whose lines are never headings: how each must still look. */
const OPAQUE_BLOCKS: Record<string, RegExp> = {
    code: /^ {0,3}(`{3,}|~{3,})[^\n]*\n([\s\S]*\n)? {0,3}\1[`~]*[ \t]*$/,
    yaml: /^---[ \t]*\n([\s\S]*\n)?---[ \t]*$/,
    html: /^ {0,3}</,
    math: /^ {0,3}\$\$/,
    footnoteDefinition: /^ {0,3}\[\^/,
};

/**
 * Whether `block` still looks like one `%%` comment (or an HTML comment): two
 * markers framing it, or a single one with nothing but the block to the end.
 */
function isComment(block: string, rest: string): boolean {
    if (/^ {0,3}<!--[\s\S]*-->[ \t]*$/.test(block)) return true;
    if (!/^ {0,3}%%/.test(block)) return false;
    const markers = block.split('%%').length - 1;
    return markers === 1 ? rest.trim() === '' : markers === 2 && block.endsWith('%%');
}

/**
 * `text` with the cached non-heading blocks (comment, code, frontmatter, HTML,
 * math, footnote) blanked, line breaks kept. A block counts only when a cached
 * section says so and its offsets still frame such a block. A comment may end
 * mid-line (`%% tail`).
 */
export function blankOpaqueBlocks(cache: CachedMetadata | null | undefined, text: string): string {
    let out = '';
    let from = 0;
    for (const { type, position } of cache?.sections ?? []) {
        const { start, end } = position;
        if (end.offset > text.length || (start.offset > 0 && text[start.offset - 1] !== '\n')) continue;
        const block = text.slice(start.offset, end.offset);
        const lf = block.replace(/\r\n/g, '\n');
        const atLineEnd = /^(\r?\n|$)/.test(text.slice(end.offset, end.offset + 2));
        const framed =
            type === 'comment'
                ? isComment(lf, text.slice(end.offset))
                : atLineEnd && OPAQUE_BLOCKS[type]?.test(lf);
        if (!framed) continue;
        out += text.slice(from, start.offset) + block.replace(/[^\r\n]/g, '');
        from = end.offset;
    }
    return out + text.slice(from);
}

// Raw-scan guards, for text no cached section vouches for. `%%` and `$$` open
// a block only at the start of a line (or list item) and close at the next
// one; where an HTML block or an indented footnote ends is not guessed.
const BLOCK_MARKER = /^ {0,3}(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?(%%|\$\$)/;
const LIST_MARKER = /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const HTML_LINE = /^ {0,3}(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?<(?:[!?/]|[A-Za-z][\w-]*(?=[\s/>]|$))/;
const FOOTNOTE_LINE = /^ {0,3}\[\^[^\]]*\]:/;
const oddCount = (line: string, marker: string): boolean => line.split(marker).length % 2 === 0;
/** `<!--` opened and not closed again on this line. */
const openHtmlComment = (line: string): boolean => line.lastIndexOf('<!--') > line.lastIndexOf('-->');
/** A line made of complete HTML comments only: no block is left open. */
const onlyHtmlComments = (line: string): boolean =>
    /^ {0,3}<!--/.test(line) &&
    line.split('<!--').slice(1).every((part) => part.indexOf('-->') === part.trimEnd().length - 3);

/**
 * Whether the cached sections account for every part of `text`, so the cache
 * is its index: then "no H1 heading" is Obsidian's answer, not a gap to fill.
 * A heading-like line in a block that cannot hold one means the cache is old.
 */
function cacheDescribes(cache: CachedMetadata, text: string): boolean {
    let from = 0;
    for (const section of cache.sections ?? []) {
        const { start, end } = section.position;
        if (start.offset < from || text.slice(from, start.offset).trim() !== '') return false;
        const only = { sections: [section] };
        const blank = blankOpaqueBlocks(only, text) !== text;
        const block = text.slice(start.offset, end.offset);
        if (!blank) {
            const framed =
                end.offset <= text.length &&
                (start.offset === 0 || text[start.offset - 1] === '\n') &&
                /^(\r?\n|$)/.test(text.slice(end.offset, end.offset + 2));
            if (!framed || section.type in OPAQUE_BLOCKS || section.type === 'comment') return false;
            // No usable H1 was reported, so no block may show one.
            // (A list may hold indented `#` lines; elsewhere 1-3 spaces still
            // make a heading.)
            const heading = section.type === 'list' ? /^#[ \t]+\S/m : /^ {0,3}#[ \t]+\S/m;
            if (heading.test(block)) return false;
        }
        from = end.offset;
    }
    return text.slice(from).trim() === '';
}

export function extractFirstH1(
    cache: CachedMetadata | null | undefined,
    content?: string,
): HeadingExtractionResult {
    // Strategy A — MetadataCache (covers ATX + Setext for free)
    if (cache && cache.headings && cache.headings.length > 0) {
        for (const h of cache.headings) {
            if (h.level === 1 && typeof h.heading === 'string') {
                const text = h.heading.trim();
                if (text) {
                    return { h1: text, source: 'cache' };
                }
                // Empty after trim — keep looking at later cached H1s,
                // mirroring Strategy B's keep-scanning behaviour.
            }
        }
    }

    // Strategy B — linear scan (ATX only, per Q1)
    if (typeof content === 'string' && content.length > 0) {
        const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
        if (cache && cacheDescribes(cache, text)) return { h1: null, source: 'none' };
        const lines = blankOpaqueBlocks(cache, text).split(/\r?\n/);
        let fence: { char: string; len: number } | null = null;
        let inFrontmatter = false;
        let marker: string | null = null; // open `%%` or `$$`
        let markerNested = false; // opened inside a list item
        let fenceNested = false;
        let html = false;
        let footnote = false;
        let htmlComment = false; // inside a multi-line `<!--`

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];

            // YAML frontmatter (only at the very top)
            if (i === 0 && FRONTMATTER_FENCE.test(line)) {
                inFrontmatter = true;
                continue;
            }
            if (inFrontmatter) {
                if (FRONTMATTER_END.test(line)) {
                    inFrontmatter = false;
                }
                continue;
            }

            // Comment and math blocks (never inside a fence)
            if (!fence) {
                if (htmlComment || (/^ {0,3}<!--/.test(line) && openHtmlComment(line))) {
                    htmlComment = !line.includes('-->') || openHtmlComment(line);
                    continue;
                }
                if (onlyHtmlComments(line)) continue;
                // An unindented heading has left the list, and its block with it.
                if (marker && markerNested && /^#/.test(line)) marker = null;
                if (marker) {
                    if (oddCount(line, marker)) marker = null;
                    continue;
                }
                const [prefix = '', opener] = line.match(BLOCK_MARKER) ?? [];
                if (opener && oddCount(line, opener)) {
                    marker = opener;
                    markerNested = prefix.trim() !== opener;
                    continue;
                }
            }

            // Fenced code blocks
            // A fence may open on the list marker line itself.
            if (fence && fenceNested && /^#/.test(line)) fence = null;
            const f: RegExpMatchArray | null = (fence ? line : line.replace(LIST_MARKER, '')).match(FENCE_LINE);
            if (fence) {
                const closes =
                    f !== null &&
                    f[1][0] === fence.char &&
                    f[1].length >= fence.len &&
                    f[2].trim() === '';
                if (closes) fence = null;
                continue;
            }
            if (f) {
                // Backtick openers may not contain a backtick in the info string.
                if (!(f[1][0] === '`' && f[2].includes('`'))) {
                    fence = { char: f[1][0], len: f[1].length };
                    fenceNested = LIST_MARKER.test(line);
                    continue;
                }
            }

            html = html || HTML_LINE.test(line);
            footnote = footnote || FOOTNOTE_LINE.test(line);

            if (ATX_H1_EMPTY.test(line)) {
                // Empty H1 (`#`, `# #`, `# ##`) — keep scanning.
                continue;
            }
            const m = line.match(ATX_H1);
            if (m) {
                const t = stripClosingHashes(m[1]).trim();
                if (t) {
                    if (html || (footnote && /^[ \t]/.test(line))) {
                        return { h1: null, source: 'unsure' };
                    }
                    return { h1: t, source: 'scan' };
                }
                // Empty H1 — keep scanning (might find a non-empty later).
            }
        }
        // An unclosed `$$` may or may not be a block: whatever is below it is
        // not known, the title included.
        if (marker === '$$') return { h1: null, source: 'unsure' };
    }

    return { h1: null, source: 'none' };
}
