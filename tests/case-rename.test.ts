import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Notice } from './obsidian-stub';
import { renameKeepingCase } from '../src/case-rename';

/**
 * A case-insensitive store: renameFile (fileManager) and rename (vault) both
 * refuse a case-only change. `after` may throw once the move has happened.
 */
function store(
    paths: string[],
    refuse: (from: string, to: string) => boolean = () => false,
    after: (from: string, to: string) => boolean = () => false,
) {
    const files = new Set(paths);
    const calls: string[] = [];
    const file = { path: paths[0] };
    const move = async (via: string, f: { path: string }, to: string) => {
        const from = f.path;
        calls.push(`${via} ${from} > ${to}`);
        const key = (p: string) => p.normalize('NFC').toLowerCase();
        if ([...files].some((p) => key(p) === key(to)) || refuse(from, to)) {
            throw new Error('Destination file already exists!');
        }
        files.delete(from);
        files.add(to);
        f.path = to;
        if (after(from, to)) throw new Error('link update failed');
    };
    const app = {
        fileManager: { renameFile: (f: { path: string }, to: string) => move('links', f, to) },
        vault: {
            rename: (f: { path: string }, to: string) => move('vault', f, to),
            getAbstractFileByPath: () => null,
        },
    };
    return { app: app as any, file: file as any, files, calls };
}

describe('renameKeepingCase', () => {
    it('changes only the case through a temporary name', async () => {
        const s = store(['dir/caseonly.md']);
        await renameKeepingCase(s.app, s.file, 'dir/CaseOnly.md');
        expect([...s.files]).toEqual(['dir/CaseOnly.md']);
        expect(s.calls).toHaveLength(3);
        // Both temporary steps skip the link updater: no prompt, no link writes.
        expect(s.calls[1]).toMatch(/^vault dir\/caseonly\.md > dir\/h1aligner-tmp-\w+\.md$/);
        expect(s.calls[2]).toMatch(/^vault dir\/h1aligner-tmp-\w+\.md > dir\/CaseOnly\.md$/);
    });

    it('also covers a change of Unicode normalisation only', async () => {
        const s = store(['cafe\u0301.md']);
        await renameKeepingCase(s.app, s.file, 'caf\u00e9.md');
        expect([...s.files]).toEqual(['caf\u00e9.md']);
    });

    it('a rename that works directly is left as one call', async () => {
        const s = store(['a.md']);
        await renameKeepingCase(s.app, s.file, 'b.md');
        expect(s.calls).toEqual(['links a.md > b.md']);
    });

    it('another file at the destination: the error stands, nothing moves', async () => {
        const s = store(['a.md', 'b.md']);
        await expect(renameKeepingCase(s.app, s.file, 'b.md')).rejects.toThrow('already exists');
        expect(s.calls).toHaveLength(1);
        expect([...s.files]).toEqual(['a.md', 'b.md']);
    });

    it('renameFile threw after moving: the error stands, no temporary name', async () => {
        const s = store(['a.md'], undefined, () => true);
        await expect(renameKeepingCase(s.app, s.file, 'b.md')).rejects.toThrow('link update failed');
        expect(s.calls).toHaveLength(1);
        expect(s.file.path).toBe('b.md');
    });

    it('a temporary step that throws after moving is restored from where the file is', async () => {
        const s = store(['caseonly.md'], undefined, (_from, to) => to.startsWith('h1aligner-tmp-'));
        await expect(renameKeepingCase(s.app, s.file, 'CaseOnly.md')).rejects.toThrow('link update failed');
        expect([...s.files]).toEqual(['caseonly.md']);
    });

    it('second step fails: the old name is restored', async () => {
        const s = store(['caseonly.md'], (_from, to) => to === 'CaseOnly.md');
        await expect(renameKeepingCase(s.app, s.file, 'CaseOnly.md')).rejects.toThrow('already exists');
        expect([...s.files]).toEqual(['caseonly.md']);
    });

    it('restore fails too: the error names the temporary file', async () => {
        const s = store(['caseonly.md'], (from) => from.startsWith('h1aligner-tmp-'));
        await expect(renameKeepingCase(s.app, s.file, 'CaseOnly.md')).rejects.toThrow(/h1aligner-tmp-/);
        expect([...s.files][0]).toMatch(/^h1aligner-tmp-/);
    });
});

/**
 * Android storage (ignores case) with a file watcher that reports late: each
 * vault.rename queues a check of the OLD path, and if something on disk then
 * answers to it (any casing) the old entry is indexed again — a ghost.
 */
function watched(opts: { delay?: number; raw?: boolean; queue?: boolean; refuseTo?: string; saveEventAt?: number } = {}) {
    const { delay = 20, raw = true, queue = true, refuseTo, saveEventAt } = opts;
    let disk = 'caseonly.md';
    const index = new Set([disk]);
    const file = { path: disk };
    const listeners = new Map<object, (path: string) => void>();
    let work: Promise<unknown> = Promise.resolve();
    const move = async (f: { path: string }, to: string) => {
        const from = f.path;
        if (from.toLowerCase() === to.toLowerCase() || to === refuseTo) {
            throw new Error('Destination file already exists!');
        }
        disk = to;
        index.delete(from);
        index.add(to);
        f.path = to;
        // A late report of an earlier SAVE of the same path: nothing to undo.
        if (saveEventAt !== undefined && from === 'caseonly.md') {
            window.setTimeout(() => {
                for (const cb of [...listeners.values()]) cb(from);
            }, saveEventAt);
        }
        window.setTimeout(() => {
            work = work.then(() => {
                if (disk.toLowerCase() === from.toLowerCase()) index.add(from);
            });
            if (raw) for (const cb of [...listeners.values()]) cb(from);
        }, delay);
    };
    const app = {
        fileManager: { renameFile: move },
        vault: {
            rename: move,
            on(name: string, cb: (path: string) => void) {
                const ref = { name };
                if (name === 'raw') listeners.set(ref, cb);
                return ref;
            },
            offref: (ref: object) => listeners.delete(ref),
            getAbstractFileByPath: (p: string) => (index.has(p) ? (p === file.path ? file : { path: p }) : null),
            adapter: queue ? { queue: async (fn: () => Promise<void>) => { await work; await fn(); } } : {},
        },
    };
    return { app: app as any, file: file as any, index, listeners };
}

describe('case-only rename with a late file watcher', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        Notice.shown.length = 0;
    });
    afterEach(() => vi.useRealTimers());

    async function run(s: ReturnType<typeof watched>) {
        const done = renameKeepingCase(s.app, s.file, 'CaseOnly.md').then(() => 'ok', (e: Error) => e.message);
        await vi.advanceTimersByTimeAsync(10_000);
        return done;
    }

    it.each([
        ['the raw event', {}],
        ['a fixed delay when there is no adapter queue', { queue: false, delay: 400 }],
    ])('waits for %s before the second step, so no ghost appears', async (_name, opts) => {
        const s = watched(opts);
        expect(await run(s)).toBe('ok');
        expect([...s.index]).toEqual(['CaseOnly.md']);
        expect(s.listeners.size).toBe(0);
        expect(Notice.shown).toEqual([]);
    });

    it.each([20, 60])('a late save event does not stand in for the rename event (%i ms)', async (delay) => {
        const s = watched({ saveEventAt: 5, delay });
        expect(await run(s)).toBe('ok');
        expect([...s.index]).toEqual(['CaseOnly.md']);
    });

    it('goes on after a second without the event', async () => {
        const s = watched({ raw: false });
        expect(await run(s)).toBe('ok');
        expect(s.file.path).toBe('CaseOnly.md');
        expect(s.listeners.size).toBe(0);
    });

    it('a ghost that shows up anyway is reported and left alone', async () => {
        const s = watched({ raw: false, delay: 1500 });
        // The event arrives after the second step, before the check.
        const late = renameKeepingCase(s.app, s.file, 'CaseOnly.md');
        await vi.advanceTimersByTimeAsync(10_000);
        await late;
        expect([...s.index].sort()).toEqual(['CaseOnly.md', 'caseonly.md']);
        expect(Notice.shown).toHaveLength(1);
        expect(Notice.shown[0]).toContain('caseonly.md');
    });

    it('a failed second step is restored and the listeners are removed', async () => {
        const s = watched({ refuseTo: 'CaseOnly.md' });
        expect(await run(s)).toContain('already exists');
        expect(s.file.path).toBe('caseonly.md');
        expect([...s.index]).toEqual(['caseonly.md']);
        expect(s.listeners.size).toBe(0);
    });
});
