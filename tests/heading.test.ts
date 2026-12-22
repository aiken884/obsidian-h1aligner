import { describe, it, expect } from 'vitest';
import type { CachedMetadata } from 'obsidian';
import { extractFirstH1, extractFrontmatterTitle, isLockValue, normalizeTitleValue } from '../src/heading';

describe('extractFirstH1', () => {
    describe('cache strategy (Q1: Setext via cache for free)', () => {
        it('returns first H1 from cache', () => {
            const cache = {
                headings: [{ level: 1, heading: 'Hello World', position: {} }],
            };
            const r = extractFirstH1(cache as any);
            expect(r.h1).toBe('Hello World');
            expect(r.source).toBe('cache');
        });

        it('walks past H2/H3 to find first H1', () => {
            const cache = {
                headings: [
                    { level: 2, heading: 'Sub', position: {} },
                    { level: 3, heading: 'Subsub', position: {} },
                    { level: 1, heading: 'Main', position: {} },
                ],
            };
            expect(extractFirstH1(cache as any).h1).toBe('Main');
        });

        it('trims whitespace from cache H1', () => {
            const cache = { headings: [{ level: 1, heading: '  Padded  ', position: {} }] };
            expect(extractFirstH1(cache as any).h1).toBe('Padded');
        });

        it('returns null when H1 is whitespace-only', () => {
            const cache = { headings: [{ level: 1, heading: '   ', position: {} }] };
            expect(extractFirstH1(cache as any).h1).toBeNull();
        });

        it('skips an empty-after-trim H1 and uses a later non-empty cached H1', () => {
            const cache = {
                headings: [
                    { level: 1, heading: '   ', position: {} },
                    { level: 1, heading: 'Real Title', position: {} },
                ],
            };
            const r = extractFirstH1(cache as any);
            expect(r.h1).toBe('Real Title');
            expect(r.source).toBe('cache');
        });

        it('handles empty cache.headings array', () => {
            expect(extractFirstH1({ headings: [] } as any).h1).toBeNull();
        });

        it('prefers cache over scan when both provide an H1', () => {
            const cache = { headings: [{ level: 1, heading: 'FromCache', position: {} }] };
            const r = extractFirstH1(cache as any, '# FromScan');
            expect(r.h1).toBe('FromCache');
            expect(r.source).toBe('cache');
        });
    });

    describe('scan strategy (ATX only per Q1)', () => {
        it('finds ATX H1 in plain content', () => {
            const r = extractFirstH1(null, '# Title\nbody');
            expect(r.h1).toBe('Title');
            expect(r.source).toBe('scan');
        });

        it('ignores H2 lines', () => {
            expect(extractFirstH1(null, '## Not me\n# Me\n').h1).toBe('Me');
        });

        it('skips YAML frontmatter', () => {
            const c = '---\ntitle: foo\ntags: [a, b]\n---\n# Real Title\n';
            expect(extractFirstH1(null, c).h1).toBe('Real Title');
        });

        it('skips fenced code blocks (backtick)', () => {
            const c = '```\n# Not a heading\n```\n# Real Heading\n';
            expect(extractFirstH1(null, c).h1).toBe('Real Heading');
        });

        it('skips fenced code blocks (tilde)', () => {
            const c = '~~~\n# Not a heading\n~~~\n# Real Heading\n';
            expect(extractFirstH1(null, c).h1).toBe('Real Heading');
        });

        it('strips trailing # decoration', () => {
            expect(extractFirstH1(null, '# Title #').h1).toBe('Title');
            expect(extractFirstH1(null, '# Title ###').h1).toBe('Title');
        });

        it('accepts 0-3 leading spaces (ATX rule)', () => {
            expect(extractFirstH1(null, '# OK').h1).toBe('OK');
            expect(extractFirstH1(null, '   # OK').h1).toBe('OK');
        });

        it('rejects 4+ leading spaces (becomes code block per CommonMark)', () => {
            expect(extractFirstH1(null, '    # NotHeading').h1).toBeNull();
        });

        it('returns null when no H1 is found', () => {
            expect(extractFirstH1(null, '## Only H2\nbody\n').h1).toBeNull();
        });

        it('handles Chinese H1', () => {
            expect(extractFirstH1(null, '# 中文標題').h1).toBe('中文標題');
        });

        it('handles emoji in H1', () => {
            expect(extractFirstH1(null, '# Title 🚀 ok').h1).toBe('Title 🚀 ok');
        });

        it('handles CRLF line endings', () => {
            expect(extractFirstH1(null, '# Title\r\nbody\r\n').h1).toBe('Title');
        });

        it('handles trailing whitespace on H1 line', () => {
            expect(extractFirstH1(null, '# Title   \n').h1).toBe('Title');
        });

        it('accepts tab between # and text (CommonMark)', () => {
            expect(extractFirstH1(null, '#\tTabbed').h1).toBe('Tabbed');
        });
    });

    describe('BOM handling', () => {
        it('strips a leading UTF-8 BOM before scanning', () => {
            expect(extractFirstH1(null, '﻿# Title\nbody').h1).toBe('Title');
        });

        it('still skips frontmatter when the file starts with a BOM', () => {
            const c = '﻿---\n# TODO add tags\ntitle: foo\n---\n# Real Title\n';
            expect(extractFirstH1(null, c).h1).toBe('Real Title');
        });

        it('does not mistake a YAML comment for an H1 in a BOM-prefixed file without body H1', () => {
            const c = '﻿---\n# TODO add tags\ntitle: foo\n---\nplain body\n';
            expect(extractFirstH1(null, c).h1).toBeNull();
        });
    });

    describe('code fence edge cases (CommonMark)', () => {
        it('recognises fences indented 1-3 spaces', () => {
            const c = ' ```\n# Hidden\n ```\n# Real\n';
            expect(extractFirstH1(null, c).h1).toBe('Real');
            const c3 = '   ~~~\n# Hidden\n   ~~~\n# Real\n';
            expect(extractFirstH1(null, c3).h1).toBe('Real');
        });

        it('does not close a backtick fence with a tilde line', () => {
            const c = '```\n~~~\n```\n# Real Title\n';
            expect(extractFirstH1(null, c).h1).toBe('Real Title');
        });

        it('does not treat a tilde line inside a backtick fence as opening a new fence', () => {
            const c = '```\n~~~\n# fake\n~~~\n```\n# Real\n';
            expect(extractFirstH1(null, c).h1).toBe('Real');
        });

        it('requires the closing fence to be at least as long as the opener', () => {
            const c = '````\n```\n# hidden\n````\n# Real\n';
            expect(extractFirstH1(null, c).h1).toBe('Real');
        });

        it('does not close a fence with a line that has an info string', () => {
            const c = '```\n```js\n# hidden\n```\n# Real\n';
            expect(extractFirstH1(null, c).h1).toBe('Real');
        });
    });

    describe('ATX closing-sequence conformance (CommonMark)', () => {
        it('keeps a # glued to the end of the text (# C# stays C#)', () => {
            expect(extractFirstH1(null, '# C#').h1).toBe('C#');
        });

        it('keeps an embedded # followed by text (# issue #42)', () => {
            expect(extractFirstH1(null, '# issue #42').h1).toBe('issue #42');
        });

        it('still strips a space-separated closing sequence', () => {
            expect(extractFirstH1(null, '# Title ##').h1).toBe('Title');
        });

        it('treats a closing-sequence-only line (# #) as an empty heading and keeps scanning', () => {
            expect(extractFirstH1(null, '# #\n\n# Real Title\n').h1).toBe('Real Title');
            expect(extractFirstH1(null, '# ##\n').h1).toBeNull();
        });
    });

    describe('frontmatter terminator (Obsidian dialect)', () => {
        it("does not treat YAML document-end '...' as closing frontmatter", () => {
            const c = '---\ntitle: x\n...\n# TODO clean this up\n---\n\nbody\n';
            expect(extractFirstH1(null, c).h1).toBeNull();
        });
    });

    describe('edge cases', () => {
        it('exposes hasFrontmatterLock for the content-fallback lock check', async () => {
            const { hasFrontmatterLock } = await import('../src/heading');
            expect(hasFrontmatterLock('---\nh1aligner-lock: true\n---\nbody')).toBe(true);
            expect(hasFrontmatterLock('---\nh1aligner-lock: "true"\n---\n')).toBe(true);
            expect(hasFrontmatterLock('﻿---\nh1aligner-lock: true\n---\n')).toBe(true);
            expect(hasFrontmatterLock('---\nh1aligner-lock: true # do not rename\n---\n')).toBe(true);
            expect(hasFrontmatterLock('---\nh1aligner-lock: true#not-a-comment\n---\n')).toBe(false);
            expect(hasFrontmatterLock('---\nh1aligner-lock: false\n---\n')).toBe(false);
            expect(hasFrontmatterLock('---\ntitle: x\n---\nh1aligner-lock: true')).toBe(false);
            expect(hasFrontmatterLock('no frontmatter\nh1aligner-lock: true')).toBe(false);
            expect(hasFrontmatterLock('---\n  h1aligner-lock: true\n---\n')).toBe(false);
            expect(hasFrontmatterLock('')).toBe(false);
        });

        it('returns none when both inputs are missing', () => {
            expect(extractFirstH1(null, undefined).source).toBe('none');
            expect(extractFirstH1(undefined, undefined).source).toBe('none');
        });

        it('returns none for empty content', () => {
            expect(extractFirstH1(null, '').source).toBe('none');
        });
    });

    describe('isLockValue (shared by the setLock command/menu and the L0 frontmatter check)', () => {
        it('treats true and case-insensitive "true" strings as locked', () => {
            expect(isLockValue(true)).toBe(true);
            expect(isLockValue('true')).toBe(true);
            expect(isLockValue('True')).toBe(true);
        });

        it('treats everything else as unlocked', () => {
            expect(isLockValue(false)).toBe(false);
            expect(isLockValue(undefined)).toBe(false);
            expect(isLockValue('yes')).toBe(false);
            expect(isLockValue(1)).toBe(false);
        });
    });
});
describe('normalizeTitleValue', () => {
    it('accepts a plain string', () => {
        expect(normalizeTitleValue('My Title')).toBe('My Title');
    });

    it('trims and collapses every whitespace run (newlines, tabs, Unicode spaces) to one space', () => {
        expect(normalizeTitleValue('  A \n B\t\tC\u00a0D\u3000E  ')).toBe('A B C D E');
        expect(normalizeTitleValue('line one\nline two\n')).toBe('line one line two');
    });

    it('returns null for empty or whitespace-only strings', () => {
        expect(normalizeTitleValue('')).toBeNull();
        expect(normalizeTitleValue('  \n\t ')).toBeNull();
    });

    it('returns null for every non-string value (numbers are deliberately ignored)', () => {
        for (const v of [2025, 0, true, false, null, undefined, ['a'], [], { a: 1 }, NaN]) {
            expect(normalizeTitleValue(v)).toBeNull();
        }
    });
});


describe('extractFrontmatterTitle', () => {
    // Stand-in parser: returns whatever the test says the YAML parsed to.
    const parseTo = (v: unknown) => () => v;
    it('parses the leading block and normalizes the title', () => {
        const seen: string[] = [];
        const parse = (y: string) => {
            seen.push(y);
            return { title: '  A   B ' };
        };
        expect(extractFrontmatterTitle('---\ntitle: x\ntags: a\n---\nbody', parse)).toBe('A B');
        expect(seen).toEqual(['title: x\ntags: a']);
    });
    it('handles BOM and CRLF', () => {
        expect(extractFrontmatterTitle('\ufeff---\r\ntitle: x\r\n---\r\n', parseTo({ title: 'T' }))).toBe('T');
    });
    it('returns null without a leading block, with an unclosed block, or for empty content', () => {
        expect(extractFrontmatterTitle('body\n---\ntitle: x\n---', parseTo({ title: 'T' }))).toBeNull();
        expect(extractFrontmatterTitle('---\ntitle: x\nbody', parseTo({ title: 'T' }))).toBeNull();
        expect(extractFrontmatterTitle('', parseTo({ title: 'T' }))).toBeNull();
        expect(extractFrontmatterTitle(undefined, parseTo({ title: 'T' }))).toBeNull();
    });
    it('returns null when the parser throws or yields a non-mapping', () => {
        expect(extractFrontmatterTitle('---\n: [\n---\n', () => { throw new Error('bad yaml'); })).toBeNull();
        expect(extractFrontmatterTitle('---\na\n---\n', parseTo('str'))).toBeNull();
        expect(extractFrontmatterTitle('---\na\n---\n', parseTo(['title']))).toBeNull();
        expect(extractFrontmatterTitle('---\n---\n', parseTo(null))).toBeNull();
    });
    it('only a string title counts', () => {
        for (const v of [2025, true, null, ['a'], { x: 1 }, '', '  ']) {
            expect(extractFrontmatterTitle('---\nt\n---\n', parseTo({ title: v }))).toBeNull();
        }
    });
});

// metadataCache as measured on Obsidian 1.15.1: [type, start, end] sections,
// [start, end] of the H1 heading it reported (if any).
describe('extractFirstH1 and %% comments', () => {
    const at = (start: number, end: number) => ({
        start: { line: 0, col: 0, offset: start },
        end: { line: 0, col: 0, offset: end },
    });
    const cacheOf = (sections: [string, number, number][], h1?: [string, number, number]): CachedMetadata => ({
        sections: sections.map(([type, s, e]) => ({ type, position: at(s, e) })),
        ...(h1 ? { headings: [{ level: 1, heading: h1[0], position: at(h1[1], h1[2]) }] } : {}),
    });

    const cases: [string, string, CachedMetadata, string | null][] = [
        ['A closed comment', '%%\n# hidden\n%%\n', cacheOf([['comment', 0, 14]]), null],
        ['B comment then H1', 'text\n\n%%\n# hidden\n%%\n\n# Real', cacheOf([['paragraph', 0, 4], ['comment', 6, 20], ['heading', 22, 28]], ['Real', 22, 28]), 'Real'],
        ['C one-line comment', '%% one line %%\n# Real', cacheOf([['paragraph', 0, 14], ['heading', 15, 21]], ['Real', 15, 21]), 'Real'],
        ['D unclosed comment', '%%timeit\n\n# Real', cacheOf([['comment', 0, 16]]), null],
        ['D unclosed, final newline', '%%timeit\n\n# Real\n', cacheOf([['comment', 0, 16]]), null],
        // Obsidian's own reading: a mid-line %% opens nothing.
        ['E mid-line %%', 'text %%\n# hidden\n%%\n\n# Real', cacheOf([['paragraph', 0, 7], ['heading', 8, 16], ['comment', 17, 27]], ['hidden', 8, 16]), 'hidden'],
        ['F indented %% is code', 'text\n\n    %%\n\n# Real', cacheOf([['paragraph', 0, 4], ['code', 6, 12], ['heading', 14, 20]], ['Real', 14, 20]), 'Real'],
        ['G two pairs', '%%a%% b %%\n# Real', cacheOf([['paragraph', 0, 10], ['heading', 11, 17]], ['Real', 11, 17]), 'Real'],
        ['H comment in a list', '- item\n\n  %%\n  # hidden\n  %%\n', cacheOf([['list', 0, 28]]), null],
        ['I comment in a quote', '> %%\n> # hidden\n> %%\n', cacheOf([['blockquote', 0, 20]]), null],
        ['J %% inside code', '```\n%%\n```\n\n# Real', cacheOf([['code', 0, 10], ['heading', 12, 18]], ['Real', 12, 18]), 'Real'],
    ];
    it.each(cases)('%s', (_name, text, cache, h1) => {
        expect(extractFirstH1(cache, text).h1).toBe(h1);
    });

    it('CRLF offsets frame the same comment', () => {
        expect(extractFirstH1(cacheOf([['comment', 0, 16]]), '%%\r\n# hidden\r\n%%\r\n').h1).toBeNull();
    });

    it('a stale section hides nothing', () => {
        const stale = cacheOf([['comment', 0, 14]]);
        expect(extractFirstH1(stale, 'intro\n# Typed\nmore text\n').h1).toBe('Typed');
        expect(extractFirstH1(stale, '%%\nx\n%%\n\n# Typed\nmore\n').h1).toBe('Typed');
        // A column-0 heading ends a list: never part of it.
        expect(extractFirstH1(cacheOf([['list', 0, 16]]), '- %% a\n# Typed\n').h1).toBe('Typed');
    });

    it('without a cache the raw-content scan is unchanged', () => {
        expect(extractFirstH1(null, '%% one line %%\n# Real').h1).toBe('Real');
        expect(extractFirstH1({}, 'text\n# Typed\n').h1).toBe('Typed');
    });
});

describe('raw-content scan: prefer no name over a wrong name', () => {
    const at = (start: number, end: number) => ({
        start: { line: 0, col: 0, offset: start },
        end: { line: 0, col: 0, offset: end },
    });
    const cacheOf = (...sections: [string, number, number][]): CachedMetadata => ({
        sections: sections.map(([type, s, e]) => ({ type, position: at(s, e) })),
    });
    const h1 = (text: string, cache: CachedMetadata | null = null) => extractFirstH1(cache, text).h1;

    it.each([
        ['closed comment', '%%\n# hidden\n%%\n'],
        ['unclosed comment', '%%timeit\n\n# x\n'],
        ['closing line with more text', '%%\n# hidden\n%% tail\n'],
        ['comment in a list', '- item\n\n  %%\n  # hidden\n  %%\n'],
        ['math block', '$$\n# x\n$$\n'],
        ['html block', '<div>\n# x\n</div>\n'],
        ['html comment', '<!--\n# x\n-->\n'],
        ['footnote', '[^1]: a\n\n  # x\n'],
        ['fence on the list marker line', '- ```\n  # x\n  ```\n'],
        ['html block in a list', '- <div>\n  # x\n  </div>\n'],
    ])('no cache: %s gives no name', (_name, text) => {
        expect(h1(text)).toBeNull();
    });

    it.each([
        ['fence on the list marker line', '- ```\n  x\n  ```\n# Real\n'],
        ['an unclosed fence in a list', '- ```\n\n# Real\n'],
        ['a percent sign', '- progress 100%%\n\n  # Real\n'],
        ['one-line comment', '%% note %%\n# Real\n'],
        ['closed comment first', '%%\n# hidden\n%%\n\n# Real\n'],
        ['two bare markers', '%%\n%%\n# Real\n'],
        ['closed math first', '$$\nx\n$$\n# Real\n'],
        ['html after the heading', '# Real\n<br>\n'],
        ['autolink', '<https://example.com>\n# Real\n'],
        ['footnote before a heading', '[^1]: a\n# Real\n'],
        ['heading containing %%', '# Real\ntext\n'],
    ])('no cache: an ordinary note with %s is still named', (_name, text) => {
        expect(h1(text)).toBe('Real');
    });

    it('cached blocks are skipped, so a later heading (or title) can be used', () => {
        expect(h1('<div>\n# x\n</div>\n\n# Real\n', cacheOf(['html', 0, 16]))).toBe('Real');
        expect(extractFirstH1(cacheOf(['html', 0, 16]), '<div>\n# x\n</div>\n').source).toBe('none');
        expect(extractFirstH1(cacheOf(['yaml', 0, 20], ['html', 21, 37]), '---\ntitle: Title\n---\n<div>\n# x\n</div>\n').source).toBe('none');
        expect(extractFirstH1(cacheOf(['comment', 0, 14]), '%%\n# hidden\n%% tail\n').source).toBe('none');
    });

    it('a stale comment section whose offsets happen to fit does not hide the H1', () => {
        expect(h1('%%\n%%\n# Real\n', cacheOf(['comment', 0, 12]))).toBe('Real');
    });
});

describe('raw-content scan: a cache that describes the text is believed', () => {
    const at = (start: number, end: number) => ({
        start: { line: 0, col: 0, offset: start },
        end: { line: 0, col: 0, offset: end },
    });
    const cacheOf = (...sections: [string, number, number][]): CachedMetadata => ({
        sections: sections.map(([type, s, e]) => ({ type, position: at(s, e) })),
    });

    it('no H1 reported means none: never unsure, never a scanned name', () => {
        const text = '<span>a</span>\n\n- item\n\n  # x\n';
        expect(extractFirstH1(cacheOf(['paragraph', 0, 14], ['list', 16, 29]), text)).toEqual({ h1: null, source: 'none' });
    });

    it('a cache that misses text, or has a heading line in a paragraph, is stale', () => {
        expect(extractFirstH1(cacheOf(['paragraph', 0, 4]), 'text\n\n# Typed\n').h1).toBe('Typed');
        expect(extractFirstH1(cacheOf(['paragraph', 0, 12]), 'text\n# Typed\n').h1).toBe('Typed');
        // A heading section, yet no H1 reported: the cache is of an older text.
        expect(extractFirstH1(cacheOf(['heading', 0, 7]), '# Typed\n').h1).toBe('Typed');
    });

    it.each([
        ['one-line HTML comment', '<!-- -->\n# Real\n'],
        ['several on a line', '<!-- a --> <!-- b -->\n# Real\n'],
        ['closed HTML comment block', '<!--\n# hidden\n-->\n# Real\n'],
    ])('no cache: after a %s the H1 is still used', (_name, text) => {
        expect(extractFirstH1(null, text).h1).toBe('Real');
    });

    it('no cache: an unclosed $$ (or HTML after a comment) is unsure', () => {
        expect(extractFirstH1(null, '$$ x\n# Real\n').source).toBe('unsure');
        expect(extractFirstH1(null, '<!-- a --> <div>\n# x\n').source).toBe('unsure');
        expect(extractFirstH1(null, '$$\n# x\n').source).toBe('unsure');
    });
});

describe('raw-content scan: cost and closing sequences', () => {
    it('is linear on a heading line with a very long run of spaces', () => {
        const started = performance.now();
        expect(extractFirstH1(null, `# a${' '.repeat(100_000)}b`).h1).toHaveLength(100_002);
        expect(performance.now() - started).toBeLessThan(500);
    });

    it.each([
        ['# Title ###', 'Title'],
        ['# Title #  ', 'Title'],
        ['# C#', 'C#'],
        ['# a # b', 'a # b'],
        ['#\tT\t##', 'T'],
    ])('%j is named %j', (line, name) => {
        expect(extractFirstH1(null, line).h1).toBe(name);
    });
});

describe('a cache is not believed when a block shows a heading it never reported', () => {
    const cacheOf = (type: string, end: number): CachedMetadata => ({
        sections: [{ type, position: { start: { line: 0, col: 0, offset: 0 }, end: { line: 0, col: 0, offset: end } } }],
    });

    it.each([
        ['an indented H1 where a heading was', 'heading', ' # Real'],
        ['an indented H1 in a paragraph', 'paragraph', 'a\n   # Real'],
        ['an empty heading', 'paragraph', '# #\n# Real'],
    ])('%s', (_name, type, text) => {
        expect(extractFirstH1(cacheOf(type, text.length), `${text}\n`).h1).toBe('Real');
    });
});
