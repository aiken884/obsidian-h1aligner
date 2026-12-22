import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { CachedMetadata } from 'obsidian';
import { cacheMatches, EditIndexGate, INDEX_FALLBACK_MS } from '../src/edit-index-gate';
import { blankOpaqueBlocks } from '../src/heading';

const file = { path: 'a.md' } as any;

/** Cache as Obsidian would report it for `indexedText` (first `# ` line). */
function cacheFor(indexedText: string): CachedMetadata {
    const m = /^# (.*?)\r?$/m.exec(indexedText);
    if (!m) return {};
    const end = m.index + 2 + m[1].length;
    return {
        headings: [{
            level: 1,
            heading: m[1],
            position: { start: { line: 0, col: 0, offset: m.index }, end: { line: 0, col: 0, offset: end } },
        }],
    };
}

describe('EditIndexGate', () => {
    let buffer: string | undefined;
    let disk: string;
    let cache: CachedMetadata;
    let gate: EditIndexGate;
    let done: ReturnType<typeof vi.fn<() => void>>;

    beforeEach(() => {
        vi.useFakeTimers();
        buffer = '# New\n';
        disk = '# Old\n';
        cache = cacheFor(disk);
        gate = new EditIndexGate(() => buffer, async () => disk, () => cache);
        done = vi.fn<() => void>();
        gate.edited(file);
    });
    afterEach(() => vi.useRealTimers());

    const flush = () => vi.advanceTimersByTimeAsync(0);
    const fallback = () => vi.advanceTimersByTimeAsync(INDEX_FALLBACK_MS);
    const changed = async (data: string) => { gate.indexed(file, data); await flush(); };

    it('already indexed (long debounce): runs at once, ignoring CRLF and BOM', async () => {
        await changed('\uFEFF# New\r\n');
        await gate.whenIndexed(file, done);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('waits for the matching changed event; a stale one does not count', async () => {
        await gate.whenIndexed(file, done);
        await changed('# Old\n');
        expect(done).not.toHaveBeenCalled();
        await changed('# New\n');
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('only a changed after the last keystroke counts', async () => {
        await changed('# New\n');
        gate.edited(file);
        buffer = undefined;
        disk = '# New\n';
        await gate.whenIndexed(file, done);
        expect(done).not.toHaveBeenCalled();
    });

    it('note closed: changed data must equal the file', async () => {
        buffer = undefined;
        disk = '# New\n';
        await gate.whenIndexed(file, done);
        await changed('# Ne\n');
        expect(done).not.toHaveBeenCalled();
        await changed('# New\n');
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('a new edit or cancel abandons the wait and its timer', async () => {
        await gate.whenIndexed(file, done);
        gate.edited(file);
        await changed('# New\n');
        gate.edited(file);
        await gate.whenIndexed(file, done);
        gate.cancel(file);
        await fallback();
        expect(done).not.toHaveBeenCalled();
    });

    it('fallback: file, editor and cache agree → run', async () => {
        await gate.whenIndexed(file, done);
        disk = '# New\n';
        cache = cacheFor(disk);
        await fallback();
        expect(done).toHaveBeenCalledTimes(1);
    });

    it('fallback: saved but the cache still lags → keep waiting for changed', async () => {
        await gate.whenIndexed(file, done);
        disk = '# New\n';
        await fallback();
        expect(done).not.toHaveBeenCalled();
        await changed('# New\n');
        expect(done).toHaveBeenCalledTimes(1);
    });

    // N1: the fallback cannot vouch for the cache (here: a '# ' line it cannot
    // rule out), so only the text it saw may still finish the wait.
    it('fallback mismatch: a different changed (synced write) abandons the wait', async () => {
        const abandoned = vi.fn<() => void>();
        buffer = disk = '<div>\n# comment\n</div>\n';
        cache = {};
        await gate.whenIndexed(file, done, abandoned);
        await fallback();
        buffer = undefined;
        disk = '# Remote\n';
        cache = cacheFor(disk);
        await changed(disk);
        expect(done).not.toHaveBeenCalled();
        expect(abandoned).toHaveBeenCalledTimes(1);
        await changed('<div>\n# comment\n</div>\n');
        expect(done).not.toHaveBeenCalled();
    });

    // isCurrent: may a rename that did not wait use the cache?
    it('is current until a local edit, and again once that text is indexed', async () => {
        const other = { path: 'b.md' } as any;
        expect(await gate.isCurrent(other)).toBe(true);
        expect(await gate.isCurrent(file)).toBe(false); // unsaved
        disk = '# New\n';
        expect(await gate.isCurrent(file)).toBe(false); // saved, not indexed
        cache = cacheFor(disk);
        await changed(disk);
        expect(await gate.isCurrent(file)).toBe(true);
    });

    it('is current when nothing was saved and the cache fits (typed, then undone)', async () => {
        buffer = disk;
        expect(await gate.isCurrent(file)).toBe(true);
    });

    it('closed and not indexed: the disk may be behind the typing', async () => {
        buffer = undefined;
        expect(await gate.isCurrent(file)).toBe(false);
    });

    it('a matching changed with no wait forgets the note; no wait is needed then', async () => {
        disk = buffer = '# New\n';
        await changed(disk);
        buffer = disk = '# Other\n'; // a later write we did not type
        expect(await gate.isCurrent(file)).toBe(true);
        await gate.whenIndexed(file, done);
        expect(done).toHaveBeenCalledTimes(1);
    });

    describe('the file was saved since it was last known indexed', () => {
        const saved = () => ({ path: 'a.md', stat: { mtime: 1 } }) as any;

        it('a cache that only looks right is not trusted, by isCurrent or the fallback', async () => {
            const f = saved();
            buffer = disk = '# Old\n';
            gate.edited(f);
            f.stat.mtime = 2;
            expect(await gate.isCurrent(f)).toBe(false);
            await gate.whenIndexed(f, done);
            await fallback();
            expect(done).not.toHaveBeenCalled();
        });

        it('an older match does not count once a newer text has been indexed', async () => {
            const f = saved();
            const type = (text: string) => { buffer = text; gate.edited(f); };
            const save = (text: string) => { disk = text; f.stat.mtime += 1; };
            type('# Ne\n');
            save('# Ne\n');
            type('# New\n');
            gate.indexed(f, '# Ne\n'); // late index of the first save
            save('# New\n');
            type('# Ne\n'); // undone before that save is indexed
            cache = cacheFor('# New\n');
            gate.indexed(f, '# New\n');
            save('# Ne\n'); // saved, not indexed: the cache still says New
            expect(await gate.isCurrent(f)).toBe(false);
            await gate.whenIndexed(f, done);
            expect(done).not.toHaveBeenCalled();
            cache = cacheFor('# Ne\n');
            gate.indexed(f, '# Ne\n');
            await flush();
            expect(done).toHaveBeenCalledTimes(1);
        });

        it('unless that very text was indexed before the last keystroke (then undone)', async () => {
            const f = saved();
            buffer = '# New\n';
            gate.edited(f);
            f.stat.mtime = 2;
            disk = '# Ne\n';
            gate.indexed(f, '# Ne\n');
            buffer = '# Ne\n';
            gate.edited(f);
            expect(await gate.isCurrent(f)).toBe(true);
        });
    });

    it('closed, typed then undone, never saved: current once a save can no longer be due', async () => {
        buffer = disk;
        gate.edited(file);
        buffer = undefined;
        expect(await gate.isCurrent(file)).toBe(false);
        await fallback();
        expect(await gate.isCurrent(file)).toBe(true);
    });

    it('closed: a changed that is not what was typed does not finish the wait', async () => {
        buffer = disk;
        gate.edited(file);
        buffer = undefined;
        const abandoned = vi.fn<() => void>();
        await gate.whenIndexed(file, done, abandoned);
        disk = '# Synced\n';
        cache = cacheFor(disk);
        await changed(disk);
        expect(done).not.toHaveBeenCalled();
        await fallback();
        expect(done).not.toHaveBeenCalled();
        expect(abandoned).toHaveBeenCalledTimes(1);
    });

    it('cancel drops the wait but still knows the note is unindexed', async () => {
        await gate.whenIndexed(file, done);
        gate.cancelAll();
        expect(await gate.isCurrent(file)).toBe(false);
    });

    it('fallback: edit still unsaved, or file unreadable → no run', async () => {
        await gate.whenIndexed(file, done);
        await fallback();
        expect(done).not.toHaveBeenCalled();
        gate = new EditIndexGate(() => undefined, async () => { throw new Error('gone'); }, () => cache);
        gate.edited(file);
        await gate.whenIndexed(file, done);
        await fallback();
        expect(done).not.toHaveBeenCalled();
    });
});

describe('cacheMatches', () => {
    it('the cached H1 must be exactly that whole line of the text', () => {
        const cache = cacheFor('# Old\n');
        expect(cacheMatches(cache, '# Old\nbody\n')).toBe(true);
        expect(cacheMatches(cache, '# Old\r\n')).toBe(true);
        expect(cacheMatches(cache, '# Old!\n')).toBe(false);
        expect(cacheMatches(cache, '# New\n')).toBe(false);
        expect(cacheMatches(cache, 'x\n# Old\n')).toBe(false);
    });

    it('a cache without an H1 matches only text without an H1-looking line', () => {
        expect(cacheMatches({}, '## sub\n#tag\n')).toBe(true);
        expect(cacheMatches({}, 'a\n# Typed\n')).toBe(false);
        expect(cacheMatches({}, 'Typed\r\n===\r\n')).toBe(false);
        expect(cacheMatches(null, 'a\n')).toBe(false);
    });

    const section = (type: string, text: string, block: string) => {
        const start = text.indexOf(block);
        return {
            type,
            position: {
                start: { line: 0, col: 0, offset: start },
                end: { line: 0, col: 0, offset: start + block.length },
            },
        };
    };

    it('ignores H1-looking lines inside cached code, frontmatter and comment sections', () => {
        for (const [type, block] of [
            ['code', '```sh\n# comment\n```'],
            ['code', '~~~~\n# comment\n~~~~'],
            ['yaml', '---\n# comment\n---'],
            ['comment', '%%\n# hidden\n%%'],
        ]) {
            const text = `${block}\n\nbody\n`;
            const cache = { sections: [section(type, text, block)] };
            expect(cacheMatches(cache, text), block).toBe(true);
            const crlf = text.replace(/\n/g, '\r\n');
            expect(blankOpaqueBlocks(cache, crlf), 'stale offsets').toBe(crlf);
            expect(cacheMatches(cache, `${text}# Real\n`), 'H1 outside').toBe(false);
        }
    });

    it('is linear on one very long line', () => {
        const texts = ['a'.repeat(200_000), `# ${' '.repeat(200_000)}`, `${' '.repeat(200_000)}x`];
        const started = performance.now();
        for (const text of texts) cacheMatches({}, text);
        expect(performance.now() - started).toBeLessThan(500);
    });

    it('a section that no longer looks like that block hides nothing', () => {
        const block = '```\ncode\n```';
        const cache = { sections: [section('code', `${block}\n`, block)] };
        expect(cacheMatches(cache, '# Typed\nmore text\n')).toBe(false);
        expect(cacheMatches(cache, '```\n```\n# Typed\n')).toBe(false);
    });
});
