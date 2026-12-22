import { describe, it, expect } from 'vitest';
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
        vault: { rename: (f: { path: string }, to: string) => move('vault', f, to) },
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
