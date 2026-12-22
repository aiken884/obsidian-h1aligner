import { describe, it, expect } from 'vitest';
import { renameKeepingCase } from '../src/case-rename';

/** fileManager on a case-insensitive store: a case-only rename is refused. */
function store(paths: string[], refuse: (from: string, to: string) => boolean = () => false) {
    const files = new Set(paths);
    const calls: string[] = [];
    const file = { path: paths[0] };
    const app = {
        fileManager: {
            async renameFile(f: { path: string }, to: string) {
                calls.push(`${f.path} > ${to}`);
                const taken = [...files].some((p) => p.normalize('NFC').toLowerCase() === to.normalize('NFC').toLowerCase());
                if (taken || refuse(f.path, to)) throw new Error('Destination file already exists!');
                files.delete(f.path);
                files.add(to);
                f.path = to;
            },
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
        expect(s.calls[1]).toMatch(/^dir\/caseonly\.md > dir\/h1aligner-tmp-\w+\.md$/);
    });

    it('also covers a change of Unicode normalisation only', async () => {
        const s = store(['cafe\u0301.md']);
        await renameKeepingCase(s.app, s.file, 'caf\u00e9.md');
        expect([...s.files]).toEqual(['caf\u00e9.md']);
    });

    it('a rename that works directly is left as one call', async () => {
        const s = store(['a.md']);
        await renameKeepingCase(s.app, s.file, 'b.md');
        expect(s.calls).toEqual(['a.md > b.md']);
    });

    it('another file at the destination: the error stands, nothing moves', async () => {
        const s = store(['a.md', 'b.md']);
        await expect(renameKeepingCase(s.app, s.file, 'b.md')).rejects.toThrow('already exists');
        expect(s.calls).toHaveLength(1);
        expect([...s.files]).toEqual(['a.md', 'b.md']);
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
