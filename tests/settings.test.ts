import { describe, it, expect } from 'vitest';
import {
    DEFAULT_SETTINGS,
    type H1AlignerSettings,
    batchSettingsFingerprint,
    conflictingScopeFolders,
    getExcludePatternsDraft,
    normalizeSettings,
    parseIgnoreFolders,
    formatFolderList,
    parseExcludePatterns,
    parseMaxFilenameLength,
    parseTagsToIgnoreForMove,
    updateExcludePatternsFromDraft,
    validateExcludePatterns,
} from '../src/settings';

describe('normalizeSettings', () => {
    it('returns defaults for null / undefined / non-object', () => {
        expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
        expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
        expect(normalizeSettings('junk')).toEqual(DEFAULT_SETTINGS);
        expect(normalizeSettings(42)).toEqual(DEFAULT_SETTINGS);
    });

    it('keeps valid stored v2 values', () => {
        const s = normalizeSettings({
            renameTrigger: 'edit',
            noticeLevel: 'errors',
            maxFilenameLength: 80,
            ignoreFolders: ['templates'],
            includeFolders: ['_inbox'],
            excludePatterns: ['^tmp'],
            nameTemplate: '{{date}} {{h1}}',
            collisionStrategy: 'number',
            allowCaseOnlyRename: false,
            editDebounceMs: 5000,
            fileOpenDebounceMs: 250,
            skipIfFrontmatterLock: false,
        });
        expect(s.renameTrigger).toBe('edit');
        expect(s.noticeLevel).toBe('errors');
        expect(s.maxFilenameLength).toBe(80);
        expect(s.ignoreFolders).toEqual(['templates']);
        expect(s.includeFolders).toEqual(['_inbox']);
        expect(s.excludePatterns).toEqual(['^tmp']);
        expect(s.nameTemplate).toBe('{{date}} {{h1}}');
        expect(s.collisionStrategy).toBe('number');
        expect(s.allowCaseOnlyRename).toBe(false);
        expect(s.editDebounceMs).toBe(5000);
        expect(s.fileOpenDebounceMs).toBe(250);
        expect(s.skipIfFrontmatterLock).toBe(false);
    });

    it('handles the v0.5.0 fields (onboardingShown, preserveOldNameAsAlias)', () => {
        expect(DEFAULT_SETTINGS.onboardingShown).toBe(false);
        expect(DEFAULT_SETTINGS.preserveOldNameAsAlias).toBe(false);
        expect(normalizeSettings({ onboardingShown: true }).onboardingShown).toBe(true);
        expect(normalizeSettings({ preserveOldNameAsAlias: true }).preserveOldNameAsAlias).toBe(true);
        expect(normalizeSettings({ onboardingShown: 'yes' }).onboardingShown).toBe(false);
    });

    it('falls back to defaults for invalid enum values', () => {
        const s = normalizeSettings({ renameTrigger: 'nope', noticeLevel: 'loud', collisionStrategy: 'x' });
        expect(s.renameTrigger).toBe(DEFAULT_SETTINGS.renameTrigger);
        expect(s.noticeLevel).toBe(DEFAULT_SETTINGS.noticeLevel);
        expect(s.collisionStrategy).toBe(DEFAULT_SETTINGS.collisionStrategy);
    });

    it("accepts the 0.8.0 trigger modes 'both' and 'leave'", () => {
        expect(normalizeSettings({ renameTrigger: 'both' }).renameTrigger).toBe('both');
        expect(normalizeSettings({ renameTrigger: 'leave' }).renameTrigger).toBe('leave');
    });

    it('clamps or rejects debounce values', () => {
        expect(normalizeSettings({ fileOpenDebounceMs: -5 }).fileOpenDebounceMs).toBe(
            DEFAULT_SETTINGS.fileOpenDebounceMs,
        );
        expect(normalizeSettings({ fileOpenDebounceMs: 999999 }).fileOpenDebounceMs).toBe(60000);
        expect(normalizeSettings({ editDebounceMs: '2' }).editDebounceMs).toBe(
            DEFAULT_SETTINGS.editDebounceMs,
        );
        expect(normalizeSettings({ editDebounceMs: 0 }).editDebounceMs).toBe(0);
    });

    it('falls back for a non-string nameTemplate', () => {
        expect(normalizeSettings({ nameTemplate: 7 }).nameTemplate).toBe('{{h1}}');
    });

    it('sanitises corrupt includeFolders / excludePatterns arrays', () => {
        expect(normalizeSettings({ includeFolders: 'nope' }).includeFolders).toEqual([]);
        expect(normalizeSettings({ includeFolders: [' a ', 7, ''] }).includeFolders).toEqual(['a']);
        expect(normalizeSettings({ excludePatterns: 'nope' }).excludePatterns).toEqual(
            DEFAULT_SETTINGS.excludePatterns,
        );
        expect(normalizeSettings({ excludePatterns: ['^x$', 3, ''] }).excludePatterns).toEqual(['^x$']);
    });

    it('keeps excludePatterns verbatim — trimming would change regex semantics', () => {
        // '^ ' means "starts with a space"; trimming it to '^' would match EVERYTHING.
        expect(normalizeSettings({ excludePatterns: ['^ '] }).excludePatterns).toEqual(['^ ']);
        expect(normalizeSettings({ excludePatterns: ['   '] }).excludePatterns).toEqual([]);
    });

    describe('v1 → v2 migration', () => {
        it('maps renameOnFileOpen to renameTrigger', () => {
            expect(normalizeSettings({ renameOnFileOpen: true }).renameTrigger).toBe('file-open');
            expect(normalizeSettings({ renameOnFileOpen: false }).renameTrigger).toBe('manual');
        });

        it('renameTrigger wins over the legacy key when both exist', () => {
            expect(
                normalizeSettings({ renameOnFileOpen: false, renameTrigger: 'edit' }).renameTrigger,
            ).toBe('edit');
        });

        it('maps showNoticeOnRename to noticeLevel', () => {
            expect(normalizeSettings({ showNoticeOnRename: true }).noticeLevel).toBe('all');
            expect(normalizeSettings({ showNoticeOnRename: false }).noticeLevel).toBe('off');
            expect(
                normalizeSettings({ showNoticeOnRename: true, noticeLevel: 'errors' }).noticeLevel,
            ).toBe('errors');
        });

        it('ignores the meaningless v1 skipIfFrontmatterLock=false (feature did not exist)', () => {
            const s = normalizeSettings({ renameOnFileOpen: true, skipIfFrontmatterLock: false });
            expect(s.skipIfFrontmatterLock).toBe(true);
        });

        it('preserves an explicit v2 skipIfFrontmatterLock=false', () => {
            const s = normalizeSettings({ renameTrigger: 'manual', skipIfFrontmatterLock: false });
            expect(s.skipIfFrontmatterLock).toBe(false);
        });
    });

    it('rejects non-positive or non-numeric maxFilenameLength', () => {
        expect(normalizeSettings({ maxFilenameLength: -5 }).maxFilenameLength).toBe(150);
        expect(normalizeSettings({ maxFilenameLength: '80' }).maxFilenameLength).toBe(150);
    });

    it('clamps oversized maxFilenameLength to 255 and floors fractions', () => {
        expect(normalizeSettings({ maxFilenameLength: 999 }).maxFilenameLength).toBe(255);
        expect(normalizeSettings({ maxFilenameLength: 3.7 }).maxFilenameLength).toBe(3);
    });

    it('sanitises corrupt ignoreFolders', () => {
        expect(normalizeSettings({ ignoreFolders: 'nope' }).ignoreFolders).toEqual(
            DEFAULT_SETTINGS.ignoreFolders,
        );
        expect(
            normalizeSettings({ ignoreFolders: [' a ', 7, '', null, 'b'] }).ignoreFolders,
        ).toEqual(['a', 'b']);
    });

    it('cleans a dangerous illegalReplacementChar', () => {
        expect(normalizeSettings({ illegalReplacementChar: 7 }).illegalReplacementChar).toBe(' ');
        expect(normalizeSettings({ illegalReplacementChar: '--' }).illegalReplacementChar).toBe('-');
        expect(normalizeSettings({ illegalReplacementChar: '/' }).illegalReplacementChar).toBe('');
    });

    it('never returns the DEFAULT_SETTINGS object itself (no shared mutation)', () => {
        const s = normalizeSettings(null);
        expect(s).not.toBe(DEFAULT_SETTINGS);
        expect(s.ignoreFolders).not.toBe(DEFAULT_SETTINGS.ignoreFolders);
        expect(s.excludePatterns).not.toBe(DEFAULT_SETTINGS.excludePatterns);
    });
});

describe('parseIgnoreFolders', () => {
    it('splits on commas, trims, drops empties', () => {
        expect(parseIgnoreFolders(' a , b ,, c ')).toEqual(['a', 'b', 'c']);
    });

    it('strips trailing slashes', () => {
        expect(parseIgnoreFolders('templates/, daily//')).toEqual(['templates', 'daily']);
    });

    it("preserves '/' (vault root) as a valid entry", () => {
        expect(parseIgnoreFolders('/')).toEqual(['/']);
        expect(parseIgnoreFolders('\\, notes')).toEqual(['/', 'notes']);
    });

    it('returns empty array for empty input', () => {
        expect(parseIgnoreFolders('')).toEqual([]);
        expect(parseIgnoreFolders('  ,  ')).toEqual([]);
    });

    it('accepts semicolon and CJK list separators, not just ASCII comma', () => {
        expect(parseIgnoreFolders('/; 04.archive')).toEqual(['/', '04.archive']);
        expect(parseIgnoreFolders('/，04.archive')).toEqual(['/', '04.archive']);
        expect(parseIgnoreFolders('/；04.archive')).toEqual(['/', '04.archive']);
        expect(parseIgnoreFolders('/, 04.archive; notes')).toEqual(['/', '04.archive', 'notes']);
    });

    it('keeps the enumeration comma 「、」 as part of a folder name', () => {
        expect(parseIgnoreFolders('合約、報價, 04.archive')).toEqual(['合約、報價', '04.archive']);
    });
});

describe('folder names containing a separator', () => {
    it('double quotes around an entry keep its separators', () => {
        expect(parseIgnoreFolders('"a,b", "c; d";"e，f；g" , ",lead", "Smith, John/"')).toEqual([
            'a,b', 'c; d', 'e，f；g', ',lead', 'Smith, John',
        ]);
    });

    it('a backslash means what it meant before: Windows-style endings still split', () => {
        expect(parseIgnoreFolders('notes\\, archive')).toEqual(['notes\\', 'archive']);
        expect(parseIgnoreFolders('a\\,b')).toEqual(['a\\', 'b']);
        expect(parseIgnoreFolders('\\, notes')).toEqual(['/', 'notes']);
    });

    it('a quote that does not frame an entry is just a character', () => {
        expect(parseIgnoreFolders('"open, x')).toEqual(['"open', 'x']);
        expect(parseIgnoreFolders('say "hi" , x')).toEqual(['say "hi"', 'x']);
    });

    it('curly quotes work the same way', () => {
        expect(parseIgnoreFolders('“a,b”, “c；d”')).toEqual(['a,b', 'c；d']);
    });

    it('quotes around a name with no separator are part of the name', () => {
        const list = ['"foo"', '“a 與 b”', '"a" 與 "b"', 'say "x", y', 'plain'];
        expect(parseIgnoreFolders(formatFolderList(list))).toEqual(list);
        expect(parseIgnoreFolders('"foo", "a,b"')).toEqual(['"foo"', 'a,b']);
    });

    it('display then parse gives the same list back', () => {
        const list = ['a,b', 'c;d', 'e，f', 'g；h', ',lead', 'Smith, John', '/', 'plain', '合約、報價', 'end\\'];
        expect(parseIgnoreFolders(formatFolderList(list))).toEqual(list);
    });
});

describe('conflictingScopeFolders', () => {
    it('returns folders listed in both ignore and include', () => {
        expect(
            conflictingScopeFolders(['.trash', '04.Archives'], ['/', '04.Archives']),
        ).toEqual(['04.Archives']);
    });

    it('treats a leading slash on a named folder as the same entry', () => {
        expect(conflictingScopeFolders(['04.Archives'], ['/04.Archives'])).toEqual(['04.Archives']);
    });

    it('returns empty when the lists do not overlap', () => {
        expect(conflictingScopeFolders(['.trash'], ['/', 'notes'])).toEqual([]);
        expect(conflictingScopeFolders(['.trash'], [])).toEqual([]);
    });
});

describe('parseTagsToIgnoreForMove', () => {
    it('splits on commas (single-line input)', () => {
        expect(parseTagsToIgnoreForMove('Archive, inbox/todo, private')).toEqual([
            'Archive',
            'inbox/todo',
            'private',
        ]);
    });

    it('splits on newlines — the textarea widget is multi-line (adversarial-review regression)', () => {
        // A comma-only split would collapse this into one unmatchable blob
        // ("archive\ninbox/todo\nprivate"), silently disabling the entire
        // ignore list. This is the exact scenario the finding described.
        expect(parseTagsToIgnoreForMove('Archive\ninbox/todo\nprivate')).toEqual([
            'Archive',
            'inbox/todo',
            'private',
        ]);
    });

    it('handles a mix of commas and newlines, and CRLF line endings', () => {
        expect(parseTagsToIgnoreForMove('a, b\nc\r\nd,,e\n\nf')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    });

    it('trims whitespace and strips all leading #s', () => {
        expect(parseTagsToIgnoreForMove(' #foo \n ##bar ')).toEqual(['foo', 'bar']);
    });

    it('drops empty entries from blank lines / trailing separators', () => {
        expect(parseTagsToIgnoreForMove('')).toEqual([]);
        expect(parseTagsToIgnoreForMove('  ,\n \n , ')).toEqual([]);
        expect(parseTagsToIgnoreForMove('a\n\n\nb')).toEqual(['a', 'b']);
    });
});

describe('parseExcludePatterns', () => {
    it('splits on newlines and drops whitespace-only lines, keeping patterns verbatim', () => {
        expect(parseExcludePatterns('^\\d{4}$\n\n^tmp\n   \n')).toEqual(['^\\d{4}$', '^tmp']);
        expect(parseExcludePatterns('^ ')).toEqual(['^ ']);
    });

    it('returns empty array for empty input', () => {
        expect(parseExcludePatterns('')).toEqual([]);
    });
});

describe('exclude pattern drafts', () => {
    it('reports invalid patterns without losing the complete candidate list', () => {
        expect(validateExcludePatterns('^tmp$\n[broken\n\n^daily$')).toEqual({
            patterns: ['^tmp$', '[broken', '^daily$'],
            invalidPatterns: ['[broken'],
        });
    });

    it('keeps the last valid patterns active until the draft is valid', () => {
        const settings = normalizeSettings({ excludePatterns: ['^stable$'] });

        const invalid = updateExcludePatternsFromDraft(settings, '^next$\n[broken');
        expect(invalid.invalidPatterns).toEqual(['[broken']);
        expect(settings.excludePatterns).toEqual(['^stable$']);
        expect(settings.excludePatternsDraft).toBe('^next$\n[broken');
        expect(getExcludePatternsDraft(settings)).toBe('^next$\n[broken');

        const valid = updateExcludePatternsFromDraft(settings, '^next$\n^daily$');
        expect(valid.invalidPatterns).toEqual([]);
        expect(settings.excludePatterns).toEqual(['^next$', '^daily$']);
        expect(settings.excludePatternsDraft).toBeUndefined();
        expect(getExcludePatternsDraft(settings)).toBe('^next$\n^daily$');
    });

    it('retains an invalid persisted draft without making it active', () => {
        const settings = normalizeSettings({
            excludePatterns: ['^stable$'],
            excludePatternsDraft: '[broken',
        });

        expect(settings.excludePatterns).toEqual(['^stable$']);
        expect(settings.excludePatternsDraft).toBe('[broken');
        expect(validateExcludePatterns(getExcludePatternsDraft(settings)).invalidPatterns).toEqual([
            '[broken',
        ]);
    });
});

describe('parseMaxFilenameLength', () => {
    it('parses a plain integer', () => {
        expect(parseMaxFilenameLength('42')).toBe(42);
        expect(parseMaxFilenameLength(' 42 ')).toBe(42);
    });

    it('rejects non-numeric input', () => {
        expect(parseMaxFilenameLength('abc')).toBeNull();
        expect(parseMaxFilenameLength('')).toBeNull();
    });

    it('rejects zero and negatives', () => {
        expect(parseMaxFilenameLength('0')).toBeNull();
        expect(parseMaxFilenameLength('-3')).toBeNull();
    });

    it('clamps values above 255 (same policy as normalizeSettings)', () => {
        expect(parseMaxFilenameLength('300')).toBe(255);
        expect(parseMaxFilenameLength('1e3')).toBe(255);
    });

    it('accepts the 255 boundary', () => {
        expect(parseMaxFilenameLength('255')).toBe(255);
    });
});

describe('useFrontmatterTitle (batch 3)', () => {
    it('defaults to off', () => {
        expect(DEFAULT_SETTINGS.useFrontmatterTitle).toBe(false);
        expect(normalizeSettings({}).useFrontmatterTitle).toBe(false);
    });

    it('keeps a stored boolean and rejects other types', () => {
        expect(normalizeSettings({ useFrontmatterTitle: true }).useFrontmatterTitle).toBe(true);
        expect(normalizeSettings({ useFrontmatterTitle: false }).useFrontmatterTitle).toBe(false);
        for (const bad of ['true', 1, null, [], {}]) {
            expect(normalizeSettings({ useFrontmatterTitle: bad }).useFrontmatterTitle).toBe(false);
        }
    });

    it('changes the batch-preview fingerprint, so an old preview cannot apply under new settings', () => {
        const off = batchSettingsFingerprint(normalizeSettings({ useFrontmatterTitle: false }));
        const on = batchSettingsFingerprint(normalizeSettings({ useFrontmatterTitle: true }));
        expect(on).not.toBe(off);
    });
});

describe('every setting survives a save/load round trip (regression: normalizeSettings drops unknown keys)', () => {
    // A Record over every DEFAULT_SETTINGS key: adding a setting without an
    // entry here is a compile error, so a new key cannot skip this check.
    const NON_DEFAULT: Record<Exclude<keyof H1AlignerSettings, 'excludePatternsDraft'>, unknown> = {
        renameTrigger: 'edit',
        fileOpenDebounceMs: 250,
        editDebounceMs: 3500,
        ignoreFolders: ['Archive'],
        includeFolders: ['Notes'],
        excludePatterns: ['^Draft'],
        skipIfFrontmatterLock: false,
        nameTemplate: '{{date}} {{h1}}',
        collisionStrategy: 'number',
        allowCaseOnlyRename: false,
        trimWhitespace: false,
        replaceIllegalCharacters: false,
        illegalReplacementChar: '-',
        maxFilenameLength: 80,
        noticeLevel: 'all',
        preserveOldNameAsAlias: true,
        onboardingShown: true,
        moveTagsToFrontmatter: true,
        bodyTagHandling: 'remove-tag',
        tagsToIgnoreForMove: ['inbox'],
        useFrontmatterTitle: true,
    };

    for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof typeof NON_DEFAULT>) {
        it(`keeps a non-default ${key}`, () => {
            const value = NON_DEFAULT[key];
            expect(value).not.toEqual(DEFAULT_SETTINGS[key]);
            const out = normalizeSettings({ [key]: value });
            expect(out[key]).toEqual(value);
        });
    }
});
