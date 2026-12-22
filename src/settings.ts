/**
 * settings.ts — H1Aligner settings schema + defaults + validation.
 *
 * IMPORTANT: This module deliberately has NO runtime dependency on 'obsidian'.
 * That keeps it unit-testable from vitest without needing to stub the Obsidian
 * package. The SettingTab UI class lives in `settings-tab.ts`.
 *
 * Schema v2 (0.4.0). v1 keys are migrated on load:
 *   renameOnFileOpen: boolean  → renameTrigger: 'file-open' | 'manual'
 *   showNoticeOnRename: boolean → noticeLevel: 'all' | 'off'
 *   skipIfFrontmatterLock — v1 stored `false` but the feature did not exist,
 *   so v1 data adopts the new default (true).
 */
import { cleanReplacementChar } from './filename';

export type RenameTrigger = 'file-open' | 'edit' | 'both' | 'leave' | 'manual';
export type NoticeLevel = 'off' | 'errors' | 'all';
export type CollisionStrategy = 'skip' | 'number';
export type BodyTagHandling = 'keep' | 'remove-hash' | 'remove-tag';

export interface H1AlignerSettings {
    // Trigger
    renameTrigger: RenameTrigger;
    /** Debounce for file-open bursts (ms). */
    fileOpenDebounceMs: number;
    /** Debounce after edits before renaming (ms) — long, to avoid renaming mid-typing. */
    editDebounceMs: number;
    // Scope
    ignoreFolders: string[];
    /** Whitelist mode: non-empty → only these folders are processed. */
    includeFolders: string[];
    /** Regexes tested against the basename; matches are skipped. */
    excludePatterns: string[];
    /**
     * Invalid textarea input kept apart from the active rules. It is only
     * present while the user needs to fix a pattern syntax error.
     */
    excludePatternsDraft?: string;
    /** Honour `h1aligner-lock: true` in frontmatter. */
    skipIfFrontmatterLock: boolean;
    // Naming
    nameTemplate: string;
    collisionStrategy: CollisionStrategy;
    allowCaseOnlyRename: boolean;
    trimWhitespace: boolean;
    replaceIllegalCharacters: boolean;
    illegalReplacementChar: string;
    maxFilenameLength: number;
    // Notifications
    noticeLevel: NoticeLevel;
    /** Append the pre-rename filename to frontmatter aliases. */
    preserveOldNameAsAlias: boolean;
    /** First-run onboarding modal already shown. */
    onboardingShown: boolean;
    // Experimental: move inline tags to frontmatter
    /** Master switch (experimental). Off by default — modifies note content. */
    moveTagsToFrontmatter: boolean;
    /** What happens to body tags after collecting them into frontmatter. */
    bodyTagHandling: BodyTagHandling;
    /** Tag names (no '#') never moved; compared case-insensitively. */
    tagsToIgnoreForMove: string[];
    /**
     * When a note has no usable first H1, name it from its frontmatter
     * `title` instead of skipping it. Off by default; an H1 always wins.
     */
    useFrontmatterTitle: boolean;
}

export const DEFAULT_SETTINGS: H1AlignerSettings = {
    renameTrigger: 'file-open',
    fileOpenDebounceMs: 100,
    editDebounceMs: 2000,
    // The config folder (Vault#configDir) is ignored automatically in main.ts.
    ignoreFolders: ['.trash'],
    includeFolders: [],
    // Daily notes protection: date-named files are never renamed by default.
    excludePatterns: ['^\\d{4}-\\d{2}-\\d{2}$'],
    skipIfFrontmatterLock: true,
    nameTemplate: '{{h1}}',
    collisionStrategy: 'skip',
    allowCaseOnlyRename: true,
    trimWhitespace: true,
    replaceIllegalCharacters: true,
    illegalReplacementChar: ' ',
    maxFilenameLength: 150,
    noticeLevel: 'off',
    preserveOldNameAsAlias: false,
    onboardingShown: false,
    moveTagsToFrontmatter: false,
    bodyTagHandling: 'keep',
    tagsToIgnoreForMove: [],
    useFrontmatterTitle: false,
};

/**
 * Settings that determine a batch preview's candidate set or side effects.
 * Changing any of these invalidates an open batch preview (fingerprint
 * mismatch). Kept next to the settings type so additions can't be missed.
 */
export function batchSettingsFingerprint(settings: H1AlignerSettings): string {
    return JSON.stringify({
        ignoreFolders: settings.ignoreFolders,
        includeFolders: settings.includeFolders,
        excludePatterns: settings.excludePatterns,
        skipIfFrontmatterLock: settings.skipIfFrontmatterLock,
        nameTemplate: settings.nameTemplate,
        collisionStrategy: settings.collisionStrategy,
        allowCaseOnlyRename: settings.allowCaseOnlyRename,
        trimWhitespace: settings.trimWhitespace,
        replaceIllegalCharacters: settings.replaceIllegalCharacters,
        illegalReplacementChar: settings.illegalReplacementChar,
        maxFilenameLength: settings.maxFilenameLength,
        preserveOldNameAsAlias: settings.preserveOldNameAsAlias,
        moveTagsToFrontmatter: settings.moveTagsToFrontmatter,
        bodyTagHandling: settings.bodyTagHandling,
        tagsToIgnoreForMove: settings.tagsToIgnoreForMove,
        useFrontmatterTitle: settings.useFrontmatterTitle,
    });
}

/** Filename length ceiling: one UTF-8 byte per char is already NAME_MAX. */
const MAX_FILENAME_LENGTH_CEILING = 255;
const MAX_DEBOUNCE_MS = 60000;

const TRIGGERS: readonly RenameTrigger[] = ['file-open', 'edit', 'both', 'leave', 'manual'];
const LEVELS: readonly NoticeLevel[] = ['off', 'errors', 'all'];
const COLLISIONS: readonly CollisionStrategy[] = ['skip', 'number'];
const BODY_TAG_HANDLING: readonly BodyTagHandling[] = ['keep', 'remove-hash', 'remove-tag'];

function cleanStringArray(v: unknown): string[] | null {
    if (!Array.isArray(v)) return null;
    return v
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim())
        .filter((x) => x.length > 0);
}

function clampMs(v: unknown, fallback: number): number {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return fallback;
    return Math.min(Math.floor(v), MAX_DEBOUNCE_MS);
}

/**
 * Validate whatever came out of data.json (may be corrupt, hand-edited, from
 * a v1 install, or from a future version) into a well-typed settings object.
 * Wrong-typed fields fall back to their defaults.
 */
export function normalizeSettings(raw: unknown): H1AlignerSettings {
    const out: H1AlignerSettings = {
        ...DEFAULT_SETTINGS,
        ignoreFolders: [...DEFAULT_SETTINGS.ignoreFolders],
        includeFolders: [...DEFAULT_SETTINGS.includeFolders],
        excludePatterns: [...DEFAULT_SETTINGS.excludePatterns],
        tagsToIgnoreForMove: [...DEFAULT_SETTINGS.tagsToIgnoreForMove],
    };
    if (typeof raw !== 'object' || raw === null) return out;
    const r = raw as Record<string, unknown>;
    const isV1 = typeof r.renameOnFileOpen === 'boolean' && r.renameTrigger === undefined;

    // Trigger
    if (TRIGGERS.includes(r.renameTrigger as RenameTrigger)) {
        out.renameTrigger = r.renameTrigger as RenameTrigger;
    } else if (typeof r.renameOnFileOpen === 'boolean') {
        out.renameTrigger = r.renameOnFileOpen ? 'file-open' : 'manual';
    }
    out.fileOpenDebounceMs = clampMs(r.fileOpenDebounceMs, DEFAULT_SETTINGS.fileOpenDebounceMs);
    out.editDebounceMs = clampMs(r.editDebounceMs, DEFAULT_SETTINGS.editDebounceMs);

    // Scope
    const ignore = cleanStringArray(r.ignoreFolders);
    if (ignore !== null) out.ignoreFolders = ignore;
    const include = cleanStringArray(r.includeFolders);
    if (include !== null) out.includeFolders = include;
    // Patterns are kept VERBATIM (no trim): '^ ' means "starts with a
    // space" — trimming it to '^' would exclude every file in the vault.
    if (Array.isArray(r.excludePatterns)) {
        out.excludePatterns = r.excludePatterns
            .filter((x): x is string => typeof x === 'string')
            .filter((x) => x.trim().length > 0);
    }
    if (typeof r.excludePatternsDraft === 'string') {
        const validation = validateExcludePatterns(r.excludePatternsDraft);
        if (validation.invalidPatterns.length > 0) {
            out.excludePatternsDraft = r.excludePatternsDraft;
        }
    }
    if (typeof r.skipIfFrontmatterLock === 'boolean' && !isV1) {
        out.skipIfFrontmatterLock = r.skipIfFrontmatterLock;
    }

    // Naming
    if (typeof r.nameTemplate === 'string' && r.nameTemplate.trim()) {
        out.nameTemplate = r.nameTemplate;
    }
    if (COLLISIONS.includes(r.collisionStrategy as CollisionStrategy)) {
        out.collisionStrategy = r.collisionStrategy as CollisionStrategy;
    }
    if (typeof r.allowCaseOnlyRename === 'boolean') out.allowCaseOnlyRename = r.allowCaseOnlyRename;
    if (typeof r.trimWhitespace === 'boolean') out.trimWhitespace = r.trimWhitespace;
    if (typeof r.replaceIllegalCharacters === 'boolean') {
        out.replaceIllegalCharacters = r.replaceIllegalCharacters;
    }
    if (typeof r.illegalReplacementChar === 'string') {
        out.illegalReplacementChar = cleanReplacementChar(r.illegalReplacementChar);
    }
    if (
        typeof r.maxFilenameLength === 'number' &&
        Number.isFinite(r.maxFilenameLength) &&
        r.maxFilenameLength >= 1
    ) {
        out.maxFilenameLength = Math.min(
            Math.floor(r.maxFilenameLength),
            MAX_FILENAME_LENGTH_CEILING,
        );
    }

    if (typeof r.preserveOldNameAsAlias === 'boolean') {
        out.preserveOldNameAsAlias = r.preserveOldNameAsAlias;
    }
    if (typeof r.onboardingShown === 'boolean') out.onboardingShown = r.onboardingShown;
    if (typeof r.useFrontmatterTitle === 'boolean') out.useFrontmatterTitle = r.useFrontmatterTitle;

    // Experimental: move tags to frontmatter
    if (typeof r.moveTagsToFrontmatter === 'boolean') {
        out.moveTagsToFrontmatter = r.moveTagsToFrontmatter;
    }
    if (BODY_TAG_HANDLING.includes(r.bodyTagHandling as BodyTagHandling)) {
        out.bodyTagHandling = r.bodyTagHandling as BodyTagHandling;
    }
    const ignoreTags = cleanStringArray(r.tagsToIgnoreForMove);
    if (ignoreTags !== null) {
        // Stored without any leading '#' so the ignore match and the UI
        // agree (strip ALL leading '#'s, not just one — "##tag" input).
        out.tagsToIgnoreForMove = ignoreTags
            .map((s) => s.replace(/^#+/, '').trim())
            .filter((s) => s.length > 0);
    }

    // Notifications
    if (LEVELS.includes(r.noticeLevel as NoticeLevel)) {
        out.noticeLevel = r.noticeLevel as NoticeLevel;
    } else if (typeof r.showNoticeOnRename === 'boolean') {
        out.noticeLevel = r.showNoticeOnRename ? 'all' : 'off';
    }

    return out;
}

/**
 * Parse the folder text fields (ignore / include).
 * Separators: ASCII and full-width comma/semicolon. NOT the CJK enumeration
 * comma 「、」, which is common inside folder names. A backslash right after
 * other text makes the next separator part of the name (`a\,b`); '/' (or a
 * lone '\') survives as the vault-root marker.
 */
export function parseIgnoreFolders(input: string): string[] {
    const entries = [''];
    for (const token of input.match(/\\[,;，；]|[\s\S]/g) ?? []) {
        if (token.length === 2) {
            // A backslash on its own is the root marker, not an escape.
            if (entries[entries.length - 1].trim()) entries[entries.length - 1] += token[1];
            else entries.splice(-1, 1, '\\', '');
        } else if (/[,;，；]/.test(token)) {
            entries.push('');
        } else {
            entries[entries.length - 1] += token;
        }
    }
    return entries
        .map((s) => {
            const trimmed = s.trim();
            if (trimmed === '/' || trimmed === '\\') return '/';
            return trimmed.replace(/\/+$/, '');
        })
        .filter((s) => s.length > 0);
}

/** Text-field form of a stored folder list; parseIgnoreFolders reads it back. */
export function formatFolderList(folders: string[]): string {
    return folders
        .map((f) => (f === '\\' ? '/' : f.replace(/\\+$/, '').replace(/[,;，；]/g, '\\$&')))
        .join(', ');
}

/** Compare-form for ignore/include entries (`/` stays `/`; leading slashes drop). */
export function normalizeFolderEntryForCompare(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed === '/' || trimmed === '\\') return '/';
    return trimmed.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

/**
 * Folders listed in both ignore and include. Ignore wins at runtime
 * (scope.ts), so the settings page warns instead of silently no-op'ing.
 */
export function conflictingScopeFolders(ignoreFolders: string[], includeFolders: string[]): string[] {
    const ignored = new Set(
        ignoreFolders.map(normalizeFolderEntryForCompare).filter((s) => s.length > 0),
    );
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of includeFolders) {
        const n = normalizeFolderEntryForCompare(raw);
        if (!n || !ignored.has(n) || seen.has(n)) continue;
        seen.add(n);
        out.push(n);
    }
    return out;
}

/**
 * Parse the "Tags to ignore" textarea. The widget is multi-line, so — unlike
 * the single-line folder fields above — both commas AND newlines are treated
 * as separators (adversarial-review finding: a comma-only split silently
 * corrupted the whole ignore list into one unmatchable blob when a user
 * pasted or typed one tag per line, the natural way to fill a textarea).
 * Strips a leading '#' so the stored form always matches how tag-mover.ts
 * compares against it.
 */
export function parseTagsToIgnoreForMove(input: string): string[] {
    return input
        .split(/[,\n]+/)
        .map((s) => s.trim().replace(/^#+/, '').trim())
        .filter((s) => s.length > 0);
}

/**
 * Parse the newline-separated exclude-patterns textarea. Lines are kept
 * verbatim (regex whitespace is significant); whitespace-only lines drop.
 */
export function parseExcludePatterns(input: string): string[] {
    return input
        .split(/\r?\n/)
        .filter((s) => s.trim().length > 0);
}

export interface ExcludePatternValidation {
    /** All non-blank candidate lines, with regex-significant whitespace kept intact. */
    patterns: string[];
    /** Candidate lines that JavaScript cannot compile as regular expressions. */
    invalidPatterns: string[];
}

/** Validate the full textarea draft without changing the active settings. */
export function validateExcludePatterns(input: string): ExcludePatternValidation {
    const patterns = parseExcludePatterns(input);
    const invalidPatterns = patterns.filter((pattern) => {
        try {
            new RegExp(pattern);
            return false;
        } catch {
            return true;
        }
    });
    return { patterns, invalidPatterns };
}

/** Return the draft shown in Settings, falling back to the active rules. */
export function getExcludePatternsDraft(
    settings: Pick<H1AlignerSettings, 'excludePatterns' | 'excludePatternsDraft'>,
): string {
    return settings.excludePatternsDraft ?? settings.excludePatterns.join('\n');
}

/**
 * Apply a textarea edit while preserving the last valid active rules. Invalid
 * input is persisted separately so it can block writes and be fixed later.
 */
export function updateExcludePatternsFromDraft(
    settings: H1AlignerSettings,
    draft: string,
): ExcludePatternValidation {
    const validation = validateExcludePatterns(draft);
    if (validation.invalidPatterns.length > 0) {
        settings.excludePatternsDraft = draft;
        return validation;
    }

    settings.excludePatterns = validation.patterns;
    delete settings.excludePatternsDraft;
    return validation;
}

/**
 * Parse the max-filename-length text field; null when not a usable value.
 * Oversized values clamp to 255 — the same policy normalizeSettings applies
 * to hand-edited data.json.
 */
export function parseMaxFilenameLength(input: string): number | null {
    const n = Number(input.trim());
    if (!Number.isFinite(n) || n < 1) return null;
    return Math.min(Math.floor(n), MAX_FILENAME_LENGTH_CEILING);
}
