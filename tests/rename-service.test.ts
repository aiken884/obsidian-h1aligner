import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RenameService } from '../src/rename-service';
import { RenameHistory } from '../src/history';
import { DEFAULT_SETTINGS, type H1AlignerSettings } from '../src/settings';

interface FakeTFile {
    path: string;
    name: string;
    basename: string;
    extension: string;
    parent: { path: string } | null;
    stat: { ctime: number };
}

function makeFile(opts: { basename: string; folder?: string; ext?: string; ctime?: number }): FakeTFile {
    const folder = opts.folder ?? '';
    const ext = opts.ext ?? 'md';
    const name = opts.basename + '.' + ext;
    const path = folder ? folder + '/' + name : name;
    return {
        path,
        name,
        basename: opts.basename,
        extension: ext,
        parent: { path: folder },
        stat: { ctime: opts.ctime ?? 0 },
    };
}

interface FakeApp {
    metadataCache: { getFileCache: ReturnType<typeof vi.fn> };
    vault: {
        cachedRead: ReturnType<typeof vi.fn>;
        read: ReturnType<typeof vi.fn>;
        getAbstractFileByPath: ReturnType<typeof vi.fn>;
    };
    fileManager: {
        renameFile: ReturnType<typeof vi.fn>;
        processFrontMatter: ReturnType<typeof vi.fn>;
    };
}

function makeApp(): FakeApp {
    return {
        metadataCache: { getFileCache: vi.fn().mockReturnValue(null) },
        vault: {
            cachedRead: vi.fn().mockResolvedValue(''),
            read: vi.fn().mockResolvedValue(''),
            getAbstractFileByPath: vi.fn().mockReturnValue(null),
        },
        fileManager: {
            renameFile: vi.fn().mockResolvedValue(undefined),
            processFrontMatter: vi.fn().mockResolvedValue(undefined),
        },
    };
}

describe('RenameService', () => {
    let app: FakeApp;
    let settings: H1AlignerSettings;

    beforeEach(() => {
        app = makeApp();
        settings = { ...DEFAULT_SETTINGS };
    });

    describe('happy path', () => {
        it('renames when H1 differs from basename', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New Title' }],
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
            expect(out.newName).toBe('New Title');
            expect(app.fileManager.renameFile).toHaveBeenCalledWith(file, 'New Title.md');
        });

        it('uses fileManager.renameFile (not vault.rename) per PPLX Q2', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            const svc = new RenameService(app as any, () => settings);
            await svc.renameFromH1(file as any);
            expect(app.fileManager.renameFile).toHaveBeenCalledOnce();
        });

        it('falls back to vault.cachedRead when cache has no H1', async () => {
            const file = makeFile({ basename: 'doc' });
            app.metadataCache.getFileCache.mockReturnValue(null);
            app.vault.cachedRead.mockResolvedValue('# From Scan\nbody');
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
            expect(out.newName).toBe('From Scan');
            expect(app.vault.cachedRead).toHaveBeenCalled();
        });

        it('reads content when the only cached H1 trims to empty (contract with extractFirstH1)', async () => {
            const file = makeFile({ basename: 'doc' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: '   ' }],
            });
            app.vault.cachedRead.mockResolvedValue('# Real Title\nbody');
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(app.vault.cachedRead).toHaveBeenCalled();
            expect(out.skipped).toBe('none');
            expect(out.newName).toBe('Real Title');
        });

        it('does not read content for H1 extraction when the cache already has a usable H1 (lock check off)', async () => {
            // skipIfFrontmatterLock is off here so the only reason left to
            // read raw content would be H1-extraction fallback — which a
            // usable cached H1 (after an empty one) makes unnecessary. With
            // the lock check on, a read is required regardless (see the
            // 'frontmatter lock' describe block) — that is intentional, not
            // a regression of this test's H1-extraction-fallback intent.
            const file = makeFile({ basename: 'doc' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [
                    { level: 1, heading: '   ' },
                    { level: 1, heading: 'Usable' },
                ],
            });
            const custom = { ...settings, skipIfFrontmatterLock: false };
            const svc = new RenameService(app as any, () => custom);
            const out = await svc.renameFromH1(file as any);
            expect(app.vault.cachedRead).not.toHaveBeenCalled();
            expect(out.newName).toBe('Usable');
        });

        it('caps the final filename to 255 UTF-8 bytes including extension', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: '標'.repeat(150) }],
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
            const newPath = app.fileManager.renameFile.mock.calls[0][1] as string;
            expect(new TextEncoder().encode(newPath).length).toBeLessThanOrEqual(255);
        });

        it('keeps file in subfolder when renaming', async () => {
            const file = makeFile({ basename: 'old', folder: 'notes' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Renamed' }],
            });
            const svc = new RenameService(app as any, () => settings);
            await svc.renameFromH1(file as any);
            expect(app.fileManager.renameFile).toHaveBeenCalledWith(file, 'notes/Renamed.md');
        });
    });

    describe('4-layer protection', () => {
        it('L1 no-h1: skips when neither cache nor content has H1', async () => {
            const file = makeFile({ basename: 'doc' });
            // cache=null, vault.cachedRead='' (default mocks)
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('no-h1');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it.each([false, true])('unfilled template variable: skips (dryRun %s)', async (dryRun) => {
            const file = makeFile({ basename: 'New note' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: '{{title}}' }],
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any, { dryRun });
            expect(out).toEqual({ skipped: 'unfilled-template', newName: null });
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('L2 empty-after-sanitize: skips when H1 sanitises to empty', async () => {
            const file = makeFile({ basename: 'doc' });
            // All-illegal H1 → replace with spaces → trim → empty
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: '<<<>>>' }],
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('empty-after-sanitize');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('L3 same-name: skips when new name equals current basename', async () => {
            const file = makeFile({ basename: 'My Title' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'My Title' }],
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('same-name');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('L4 collision: skips when a sibling already owns the target name', async () => {
            const file = makeFile({ basename: 'old', folder: 'notes' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Renamed' }],
            });
            app.vault.getAbstractFileByPath.mockReturnValue({ path: 'notes/Renamed.md' });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('collision');
            expect(out.newName).toBe('Renamed');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('L4 collision: catches case-insensitive sibling conflicts (NTFS/APFS semantics)', async () => {
            const file = makeFile({ basename: 'note', folder: 'notes' });
            const sibling = makeFile({ basename: 'Readme', folder: 'notes' });
            (file.parent as any).children = [file, sibling];
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'README' }],
            });
            // exact-path index lookup misses (index stores 'Readme.md')
            app.vault.getAbstractFileByPath.mockReturnValue(null);
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('collision');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('L4 collision: catches NFC/NFD-equivalent sibling conflicts (APFS semantics)', async () => {
            const file = makeFile({ basename: 'note', folder: 'notes' });
            const sibling = makeFile({ basename: 'café', folder: 'notes' }); // NFD café
            (file.parent as any).children = [file, sibling];
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'café' }], // NFC café
            });
            app.vault.getAbstractFileByPath.mockReturnValue(null);
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('collision');
        });

        it('L4 collision: still allows the documented case-only self-rename', async () => {
            const file = makeFile({ basename: 'linker', folder: 'notes' });
            (file.parent as any).children = [file];
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Linker' }],
            });
            app.vault.getAbstractFileByPath.mockReturnValue(null);
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
            expect(app.fileManager.renameFile).toHaveBeenCalledWith(file, 'notes/Linker.md');
        });

        it('rejects a newBase that still contains a path separator (defence in depth)', async () => {
            const file = makeFile({ basename: 'doc' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Project/Alpha' }],
            });
            const custom = { ...settings, replaceIllegalCharacters: false };
            const svc = new RenameService(app as any, () => custom);
            const out = await svc.renameFromH1(file as any);
            // sanitizeFileName now strips separators unconditionally, so this
            // renames to a flat sibling — never a cross-folder move.
            const target = app.fileManager.renameFile.mock.calls[0]?.[1] as string | undefined;
            if (target !== undefined) {
                expect(target).toBe('Project Alpha.md');
            } else {
                expect(out.skipped).not.toBe('none');
            }
        });

        it('L4 collision: does NOT trigger when getAbstractFileByPath returns the file itself', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            // Hypothetical: same-path match — should not block
            app.vault.getAbstractFileByPath.mockImplementation((p: string) => {
                return p === file.path ? file : null;
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
        });
    });

    describe('concurrency / serial chain', () => {
        it('serialises concurrent renames in submission order', async () => {
            const file1 = makeFile({ basename: 'a' });
            const file2 = makeFile({ basename: 'b' });
            app.metadataCache.getFileCache.mockImplementation((f: FakeTFile) => ({
                headings: [{ level: 1, heading: f.basename + '-new' }],
            }));

            const calls: string[] = [];
            app.fileManager.renameFile.mockImplementation(
                async (_f: FakeTFile, newPath: string) => {
                    calls.push(newPath);
                    await new Promise((r) => setTimeout(r, 5));
                },
            );

            const svc = new RenameService(app as any, () => settings);
            const p1 = svc.renameFromH1(file1 as any);
            const p2 = svc.renameFromH1(file2 as any);
            await Promise.all([p1, p2]);

            expect(calls).toEqual(['a-new.md', 'b-new.md']);
        });

        it('one failure does not poison the queue', async () => {
            const file1 = makeFile({ basename: 'a' });
            const file2 = makeFile({ basename: 'b' });
            app.metadataCache.getFileCache.mockImplementation((f: FakeTFile) => ({
                headings: [{ level: 1, heading: f.basename + '-new' }],
            }));
            // First rename throws, second should still proceed
            app.fileManager.renameFile
                .mockImplementationOnce(async () => { throw new Error('first fails'); })
                .mockImplementationOnce(async () => { /* second succeeds */ });

            const svc = new RenameService(app as any, () => settings);
            const out1 = await svc.renameFromH1(file1 as any);
            const out2 = await svc.renameFromH1(file2 as any);

            expect(out1.error).toBeInstanceOf(Error);
            expect(out2.skipped).toBe('none');
            expect(out2.newName).toBe('b-new');
        });
    });

    describe('frontmatter lock', () => {
        it('skips a locked file when skipIfFrontmatterLock is on', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
                frontmatter: { 'h1aligner-lock': true },
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('locked');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('accepts quoted YAML capitalisations ("True", "TRUE") like the raw scan does', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
                frontmatter: { 'h1aligner-lock': 'True' },
            });
            const svc = new RenameService(app as any, () => settings);
            expect((await svc.renameFromH1(file as any)).skipped).toBe('locked');
        });

        it('accepts the string form "true"', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
                frontmatter: { 'h1aligner-lock': 'true' },
            });
            const svc = new RenameService(app as any, () => settings);
            expect((await svc.renameFromH1(file as any)).skipped).toBe('locked');
        });

        it('honours a lock found only in raw content when the cache is unpopulated', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue(null);
            app.vault.cachedRead.mockResolvedValue(
                '---\nh1aligner-lock: true\n---\n# New Title\n',
            );
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('locked');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('blocks the rename when the cache has a usable H1 but stale frontmatter lags a just-added lock (race)', async () => {
            // Regression for the "cacheHasUsableH1 used as a freshness proxy"
            // bug: cached headings are unaffected by a frontmatter-only edit,
            // so a note can have BOTH a perfectly usable cached H1 AND a
            // stale cache.frontmatter that hasn't caught up to a lock the
            // user just added. The raw-content re-check must still catch it.
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
                frontmatter: {}, // stale snapshot: no lock key indexed yet
            });
            app.vault.cachedRead.mockResolvedValue(
                '---\nh1aligner-lock: true\n---\n# New\n',
            );
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(app.vault.cachedRead).toHaveBeenCalled();
            expect(out.skipped).toBe('locked');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('renames a locked file when the setting is off', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
                frontmatter: { 'h1aligner-lock': true },
            });
            const custom = { ...settings, skipIfFrontmatterLock: false };
            const svc = new RenameService(app as any, () => custom);
            expect((await svc.renameFromH1(file as any)).skipped).toBe('none');
        });

        it('ignores other frontmatter values', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
                frontmatter: { 'h1aligner-lock': false, tags: ['x'] },
            });
            const svc = new RenameService(app as any, () => settings);
            expect((await svc.renameFromH1(file as any)).skipped).toBe('none');
        });
    });

    describe('case-only rename policy', () => {
        it('performs case-only renames by default', async () => {
            const file = makeFile({ basename: 'linker' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Linker' }],
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
        });

        it('skips case-only renames when allowCaseOnlyRename is off', async () => {
            const file = makeFile({ basename: 'linker' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Linker' }],
            });
            const custom = { ...settings, allowCaseOnlyRename: false };
            const svc = new RenameService(app as any, () => custom);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('case-only');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('still renames when the name differs beyond case', async () => {
            const file = makeFile({ basename: 'old name' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New Name' }],
            });
            const custom = { ...settings, allowCaseOnlyRename: false };
            const svc = new RenameService(app as any, () => custom);
            expect((await svc.renameFromH1(file as any)).skipped).toBe('none');
        });
    });

    describe('collision strategy: number', () => {
        it('appends the first free number when the target is taken', async () => {
            const file = makeFile({ basename: 'note', folder: 'notes' });
            const sibling = makeFile({ basename: 'Title', folder: 'notes' });
            (file.parent as any).children = [file, sibling];
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Title' }],
            });
            app.vault.getAbstractFileByPath.mockImplementation((p: string) =>
                p === 'notes/Title.md' ? sibling : null,
            );
            const custom = { ...settings, collisionStrategy: 'number' as const };
            const svc = new RenameService(app as any, () => custom);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
            expect(out.newName).toBe('Title 1');
            expect(app.fileManager.renameFile).toHaveBeenCalledWith(file, 'notes/Title 1.md');
        });

        it('skips numbers that are also taken', async () => {
            const file = makeFile({ basename: 'note', folder: 'notes' });
            const s0 = makeFile({ basename: 'Title', folder: 'notes' });
            const s1 = makeFile({ basename: 'Title 1', folder: 'notes' });
            (file.parent as any).children = [file, s0, s1];
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Title' }],
            });
            app.vault.getAbstractFileByPath.mockImplementation((p: string) => {
                if (p === 'notes/Title.md') return s0;
                if (p === 'notes/Title 1.md') return s1;
                return null;
            });
            const custom = { ...settings, collisionStrategy: 'number' as const };
            const svc = new RenameService(app as any, () => custom);
            const out = await svc.renameFromH1(file as any);
            expect(out.newName).toBe('Title 2');
        });

        it('skips as same-name when numbering resolves to the file\'s own current name', async () => {
            // file "Note 1.md" whose H1 is "Note", sibling "Note.md" occupies
            // the target: numbering must not "rename" the file onto itself.
            const file = makeFile({ basename: 'Note 1', folder: 'notes' });
            const sibling = makeFile({ basename: 'Note', folder: 'notes' });
            (file.parent as any).children = [file, sibling];
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Note' }],
            });
            app.vault.getAbstractFileByPath.mockImplementation((p: string) =>
                p === 'notes/Note.md' ? sibling : null,
            );
            const custom = { ...settings, collisionStrategy: 'number' as const };
            const svc = new RenameService(app as any, () => custom);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('same-name');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('applies the case-only policy to numbered candidates too', async () => {
            const file = makeFile({ basename: 'note 1', folder: 'notes' });
            const sibling = makeFile({ basename: 'Note', folder: 'notes' });
            (file.parent as any).children = [file, sibling];
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Note' }],
            });
            app.vault.getAbstractFileByPath.mockImplementation((p: string) =>
                p === 'notes/Note.md' ? sibling : null,
            );
            const custom = {
                ...settings,
                collisionStrategy: 'number' as const,
                allowCaseOnlyRename: false,
            };
            const svc = new RenameService(app as any, () => custom);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('case-only');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it("still skips under the default 'skip' strategy", async () => {
            const file = makeFile({ basename: 'note', folder: 'notes' });
            const sibling = makeFile({ basename: 'Title', folder: 'notes' });
            (file.parent as any).children = [file, sibling];
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Title' }],
            });
            app.vault.getAbstractFileByPath.mockImplementation((p: string) =>
                p === 'notes/Title.md' ? sibling : null,
            );
            const svc = new RenameService(app as any, () => settings);
            expect((await svc.renameFromH1(file as any)).skipped).toBe('collision');
        });
    });

    describe('name template', () => {
        it('applies a {{date}} {{h1}} template using the file creation time', async () => {
            const ctime = new Date(2026, 0, 15).getTime();
            const file = makeFile({ basename: 'old', ctime });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Title' }],
            });
            const custom = { ...settings, nameTemplate: '{{date}} {{h1}}' };
            const svc = new RenameService(app as any, () => custom);
            const out = await svc.renameFromH1(file as any);
            expect(out.newName).toBe('2026-01-15 Title');
        });

        it('is idempotent: a file already matching the template is skipped as same-name', async () => {
            const ctime = new Date(2026, 0, 15).getTime();
            const file = makeFile({ basename: '2026-01-15 Title', ctime });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Title' }],
            });
            const custom = { ...settings, nameTemplate: '{{date}} {{h1}}' };
            const svc = new RenameService(app as any, () => custom);
            expect((await svc.renameFromH1(file as any)).skipped).toBe('same-name');
        });
    });

    describe('dry run', () => {
        it('computes the outcome without renaming', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New Title' }],
            });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any, { dryRun: true });
            expect(out.skipped).toBe('none');
            expect(out.newName).toBe('New Title');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('reports skip reasons in dry run too', async () => {
            const file = makeFile({ basename: 'doc' });
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any, { dryRun: true });
            expect(out.skipped).toBe('no-h1');
        });
    });

    describe('preserve old name as alias', () => {
        const withAlias = () => ({ ...settings, preserveOldNameAsAlias: true });

        async function runAliasCase(app2: FakeApp, initialFm: Record<string, unknown>) {
            const file = makeFile({ basename: 'old name' });
            app2.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New Title' }],
            });
            const svc = new RenameService(app2 as any, withAlias);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
            expect(app2.fileManager.processFrontMatter).toHaveBeenCalledOnce();
            const cb = app2.fileManager.processFrontMatter.mock.calls[0][1] as (
                fm: Record<string, unknown>,
            ) => void;
            cb(initialFm);
            return initialFm;
        }

        it('appends the old basename to aliases after a successful rename', async () => {
            const fm = await runAliasCase(app, {});
            expect(fm.aliases).toEqual(['old name']);
        });

        it('appends to an existing aliases array without duplicating', async () => {
            const fm = await runAliasCase(app, { aliases: ['existing', 'old name'] });
            expect(fm.aliases).toEqual(['existing', 'old name']);
        });

        it('normalises a scalar aliases value into an array', async () => {
            const fm = await runAliasCase(app, { aliases: 'solo' });
            expect(fm.aliases).toEqual(['solo', 'old name']);
        });

        it('does not add an alias equal to the new name (case-insensitive)', async () => {
            const file = makeFile({ basename: 'new title' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New Title' }],
            });
            const svc = new RenameService(app as any, withAlias);
            await svc.renameFromH1(file as any);
            expect(app.fileManager.processFrontMatter).not.toHaveBeenCalled();
        });

        it('does nothing when the setting is off, on dry runs, or on skips', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            const svcOff = new RenameService(app as any, () => settings);
            await svcOff.renameFromH1(file as any);
            expect(app.fileManager.processFrontMatter).not.toHaveBeenCalled();

            const file2 = makeFile({ basename: 'old2' });
            const svcDry = new RenameService(app as any, withAlias);
            await svcDry.renameFromH1(file2 as any, { dryRun: true });
            expect(app.fileManager.processFrontMatter).not.toHaveBeenCalled();
        });

        it('a failing frontmatter write does not fail the rename outcome', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            app.fileManager.processFrontMatter.mockRejectedValue(new Error('fm boom'));
            const svc = new RenameService(app as any, withAlias);
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('none');
            expect(out.error).toBeUndefined();
        });
    });

    describe('rename history (undo support)', () => {
        it('records successful renames', async () => {
            const { RenameHistory } = await import('../src/history');
            const history = new RenameHistory();
            const file = makeFile({ basename: 'old', folder: 'notes' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            const svc = new RenameService(app as any, () => settings, history);
            await svc.renameFromH1(file as any);
            const rec = history.peek();
            expect(rec?.from).toBe('notes/old.md');
            expect(rec?.to).toBe('notes/New.md');
            // Undo must be able to verify identity, not just resolve a path.
            expect(rec?.file).toBe(file);
        });

        it('does not record dry runs or skips', async () => {
            const { RenameHistory } = await import('../src/history');
            const history = new RenameHistory();
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            const svc = new RenameService(app as any, () => settings, history);
            await svc.renameFromH1(file as any, { dryRun: true });
            expect(history.size).toBe(0);
            const same = makeFile({ basename: 'Same' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Same' }],
            });
            await svc.renameFromH1(same as any);
            expect(history.size).toBe(0);
        });

        it('outcome.record is the SAME object as history.peek() (undo button identity)', async () => {
            const { RenameHistory } = await import('../src/history');
            const history = new RenameHistory();
            const file = makeFile({ basename: 'old', folder: 'notes' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            const svc = new RenameService(app as any, () => settings, history);
            const out = await svc.renameFromH1(file as any);
            expect(out.record).toBeDefined();
            // Object identity, not deep equality: the notice's Undo click
            // handler compares outcome.record to history.peek() by `===`.
            expect(out.record).toBe(history.peek());
        });

        it('leaves outcome.record undefined on a dry run and on a skip', async () => {
            const { RenameHistory } = await import('../src/history');
            const history = new RenameHistory();
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            const svc = new RenameService(app as any, () => settings, history);
            const dry = await svc.renameFromH1(file as any, { dryRun: true });
            expect(dry.record).toBeUndefined();

            const same = makeFile({ basename: 'Same' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'Same' }],
            });
            const skip = await svc.renameFromH1(same as any);
            expect(skip.record).toBeUndefined();
        });
    });

    describe('error handling', () => {
        it('captures fileManager.renameFile error in outcome', async () => {
            const file = makeFile({ basename: 'old' });
            app.metadataCache.getFileCache.mockReturnValue({
                headings: [{ level: 1, heading: 'New' }],
            });
            app.fileManager.renameFile.mockRejectedValue(new Error('disk full'));
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            expect(out.error).toBeInstanceOf(Error);
            expect(out.error?.message).toBe('disk full');
        });

        it('captures vault.cachedRead error gracefully (treats as no content)', async () => {
            const file = makeFile({ basename: 'doc' });
            app.metadataCache.getFileCache.mockReturnValue(null);
            app.vault.cachedRead.mockRejectedValue(new Error('read fail'));
            const svc = new RenameService(app as any, () => settings);
            const out = await svc.renameFromH1(file as any);
            // No content + no cache → L1 no-h1
            expect(out.skipped).toBe('no-h1');
        });
    });
});
describe('frontmatter title fallback (batch 3)', () => {
    let app: FakeApp;
    let settings: H1AlignerSettings;
    let svc: RenameService;

    beforeEach(() => {
        app = makeApp();
        settings = { ...DEFAULT_SETTINGS, useFrontmatterTitle: true };
        svc = new RenameService(app as any, () => settings);
    });

    const cacheWith = (fm: Record<string, unknown> | undefined, h1?: string) => ({
        headings: h1 === undefined ? [] : [{ level: 1, heading: h1 }],
        frontmatter: fm,
    });

    // The title is read from the file's CURRENT content (not metadataCache),
    // so a "note" is a cache entry plus matching raw content. Values are
    // written as JSON flow scalars, which is valid YAML (see obsidian-stub).
    const contentWith = (fm: Record<string, unknown> | undefined, h1?: string) => {
        const lines = fm ? Object.entries(fm).map(([k, v]) => `${k}: ${JSON.stringify(v)}`) : [];
        const front = fm ? `---\n${lines.join('\n')}\n---\n` : '';
        return `${front}${h1 === undefined ? 'body text' : `# ${h1}`}\n`;
    };
    // Cache and content agree.
    const setNote = (fm: Record<string, unknown> | undefined, h1?: string) => {
        app.metadataCache.getFileCache.mockReturnValue(cacheWith(fm, h1));
        app.vault.read.mockResolvedValue(contentWith(fm, h1));
        app.vault.cachedRead.mockResolvedValue(contentWith(fm, h1));
    };

    it('renames from the title when there is no H1, and reports the source', async () => {
        const file = makeFile({ basename: 'untitled' });
        setNote({ title: 'From Title' });
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('none');
        expect(out.newName).toBe('From Title');
        expect(out.nameSource).toBe('title');
        expect(app.fileManager.renameFile).toHaveBeenCalledWith(file, 'From Title.md');
    });

    it('does nothing new while the setting is off (no-h1 as before)', async () => {
        settings.useFrontmatterTitle = false;
        const file = makeFile({ basename: 'untitled' });
        setNote({ title: 'From Title' });
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('no-h1');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it('an H1 always wins over the title', async () => {
        const file = makeFile({ basename: 'old' });
        setNote({ title: 'Ignored Title' }, 'Real H1');
        const out = await svc.renameFromH1(file as any);
        expect(out.newName).toBe('Real H1');
        expect(out.nameSource).toBeUndefined();
    });

    it('an unfilled title value is skipped, not used as the name', async () => {
        const file = makeFile({ basename: 'New note' });
        setNote({ title: '{{title}}' });
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('unfilled-template');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it('an H1 that sanitizes to empty stays empty-after-sanitize — the title is NOT used', async () => {
        const file = makeFile({ basename: 'old' });
        setNote({ title: 'From Title' }, '???');
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('empty-after-sanitize');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it.each([[['a', 'b']], [2025], [true], [''], ['   \n '], [null], [{ x: 1 }]])(
        'an unusable title value %j is skipped as no-h1',
        async (value) => {
            const file = makeFile({ basename: 'untitled' });
            setNote({ title: value });
            const out = await svc.renameFromH1(file as any);
            expect(out.skipped).toBe('no-h1');
            expect(app.fileManager.renameFile).not.toHaveBeenCalled();
        },
    );

    it('collapses a multi-line title into one filename', async () => {
        const file = makeFile({ basename: 'untitled' });
        setNote({ title: 'Part one\nPart two' });
        const out = await svc.renameFromH1(file as any);
        expect(out.newName).toBe('Part one Part two');
    });

    it('the title goes through the name template like an H1', async () => {
        settings.nameTemplate = '{{date}} {{h1}}';
        const file = makeFile({ basename: 'untitled', ctime: new Date(2026, 0, 15).getTime() });
        setNote({ title: 'Meeting' });
        const out = await svc.renameFromH1(file as any);
        expect(out.newName).toBe('2026-01-15 Meeting');
    });

    it('is idempotent: a title that already matches the filename is same-name (no rename, no loop)', async () => {
        const file = makeFile({ basename: 'From Title' });
        setNote({ title: '  From   Title ' });
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('same-name');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it('an unpopulated cache yields no title: no-h1, no write', async () => {
        const file = makeFile({ basename: 'untitled' });
        app.metadataCache.getFileCache.mockReturnValue(null);
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('no-h1');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it('stale metadataCache: the title comes from the file content, not the cache (regression for Mac #22)', async () => {
        const file = makeFile({ basename: 'untitled' });
        // The cache still holds the previous title; the file already has the new one.
        app.metadataCache.getFileCache.mockReturnValue(cacheWith({ title: 'Previous Title' }));
        app.vault.read.mockResolvedValue(contentWith({ title: 'New Title' }));
        app.vault.cachedRead.mockResolvedValue(contentWith({ title: 'New Title' }));
        const out = await svc.renameFromH1(file as any);
        expect(out.newName).toBe('New Title');
        expect(app.fileManager.renameFile).toHaveBeenCalledTimes(1);
        expect(app.fileManager.renameFile).toHaveBeenCalledWith(file, 'New Title.md');
    });

    it('stale cache with the OLD title filename: the new content title still wins (no same-name from the old cache)', async () => {
        const file = makeFile({ basename: 'Previous Title' });
        app.metadataCache.getFileCache.mockReturnValue(cacheWith({ title: 'Previous Title' }));
        app.vault.read.mockResolvedValue(contentWith({ title: 'New Title' }));
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('none');
        expect(out.newName).toBe('New Title');
    });

    it('the cache has a title but the content has none: no-h1 (content is the truth)', async () => {
        const file = makeFile({ basename: 'untitled' });
        app.metadataCache.getFileCache.mockReturnValue(cacheWith({ title: 'Cache Only' }));
        app.vault.read.mockResolvedValue('body only\n');
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('no-h1');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it('a content read failure yields no title: no-h1, no write', async () => {
        const file = makeFile({ basename: 'untitled' });
        app.metadataCache.getFileCache.mockReturnValue(cacheWith({ title: 'From Title' }));
        app.vault.read.mockRejectedValue(new Error('read fail'));
        app.vault.cachedRead.mockRejectedValue(new Error('read fail'));
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('no-h1');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it('a quoted title with other keys present is parsed from content when the cache is empty', async () => {
        const file = makeFile({ basename: 'untitled' });
        app.metadataCache.getFileCache.mockReturnValue(null);
        app.vault.read.mockResolvedValue('---\ntitle: "Quoted Title"\ntags: [a]\n---\nbody\n');
        const out = await svc.renameFromH1(file as any);
        expect(out.newName).toBe('Quoted Title');
    });

    it('a locked note is still skipped when the fallback would apply', async () => {
        const file = makeFile({ basename: 'untitled' });
        setNote({ title: 'From Title', 'h1aligner-lock': true });
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('locked');
    });

    it('a dry run reports the title source without renaming', async () => {
        const file = makeFile({ basename: 'untitled' });
        setNote({ title: 'From Title' });
        const out = await svc.renameFromH1(file as any, { dryRun: true });
        expect(out.newName).toBe('From Title');
        expect(out.nameSource).toBe('title');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it('title fallback together with alias-preserve renames exactly once and leaves the title untouched', async () => {
        settings.preserveOldNameAsAlias = true;
        const file = makeFile({ basename: 'untitled' });
        setNote({ title: 'From Title' });
        let fm: Record<string, unknown> = { title: 'From Title' };
        app.fileManager.processFrontMatter.mockImplementation(async (_f: unknown, cb: (o: Record<string, unknown>) => void) => cb(fm));
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('none');
        expect(app.fileManager.renameFile).toHaveBeenCalledTimes(1);
        expect(fm.title).toBe('From Title');
        expect(fm.aliases).toEqual(['untitled']);
        // The second pass (as the edit trigger would run after the alias write) is a no-op.
        file.basename = 'From Title';
        file.name = 'From Title.md';
        file.path = 'From Title.md';
        const again = await svc.renameFromH1(file as any);
        expect(again.skipped).toBe('same-name');
        expect(app.fileManager.renameFile).toHaveBeenCalledTimes(1);
    });
});

describe('frontmatter title: editor buffer ahead of disk (Mac #22 real timeline)', () => {
    // Real order on Obsidian: the plugin's debounce fires BEFORE the autosave,
    // so disk and metadataCache still hold the previous title while the open
    // editor already holds the new one.
    const cacheWith = (title: string) => ({ headings: [], frontmatter: { title } });
    const body = (title: string) => `---\ntitle: ${JSON.stringify(title)}\n---\nbody\n`;
    let app: FakeApp;
    let settings: H1AlignerSettings;

    beforeEach(() => {
        app = makeApp();
        settings = { ...DEFAULT_SETTINGS, useFrontmatterTitle: true };
    });

    it('file open in an editor: the buffer (new title) wins over stale disk and stale cache', async () => {
        const file = makeFile({ basename: 'untitled' });
        app.metadataCache.getFileCache.mockReturnValue(cacheWith('Old Title'));
        app.vault.read.mockResolvedValue(body('Old Title'));
        app.vault.cachedRead.mockResolvedValue(body('Old Title'));
        const getEditorContent = vi.fn().mockReturnValue(body('New Title'));
        const svc = new RenameService(app as any, () => settings, undefined, getEditorContent);
        const out = await svc.renameFromH1(file as any);
        expect(getEditorContent).toHaveBeenCalledWith(file);
        expect(out.newName).toBe('New Title');
        expect(app.fileManager.renameFile).toHaveBeenCalledWith(file, 'New Title.md');
    });

    it('file not open in an editor: falls back to disk, same as before', async () => {
        const file = makeFile({ basename: 'untitled' });
        app.metadataCache.getFileCache.mockReturnValue(cacheWith('Old Title'));
        app.vault.read.mockResolvedValue(body('Disk Title'));
        const svc = new RenameService(app as any, () => settings, undefined, () => undefined);
        const out = await svc.renameFromH1(file as any);
        expect(out.newName).toBe('Disk Title');
    });

    it('the editor buffer is not consulted when the cache has a usable H1', async () => {
        const file = makeFile({ basename: 'old' });
        app.metadataCache.getFileCache.mockReturnValue({ headings: [{ level: 1, heading: 'Cached H1' }] });
        const getEditorContent = vi.fn().mockReturnValue(body('New Title'));
        const svc = new RenameService(app as any, () => settings, undefined, getEditorContent);
        const out = await svc.renameFromH1(file as any);
        expect(getEditorContent).not.toHaveBeenCalled();
        expect(out.newName).toBe('Cached H1');
    });

    it('the editor buffer is not consulted while the title setting is off', async () => {
        settings.useFrontmatterTitle = false;
        const file = makeFile({ basename: 'untitled' });
        app.metadataCache.getFileCache.mockReturnValue(cacheWith('Old Title'));
        const getEditorContent = vi.fn().mockReturnValue(body('New Title'));
        const svc = new RenameService(app as any, () => settings, undefined, getEditorContent);
        const out = await svc.renameFromH1(file as any);
        expect(getEditorContent).not.toHaveBeenCalled();
        expect(out.skipped).toBe('no-h1');
    });

    it('the lock check uses the same buffer snapshot (a lock just typed in the editor)', async () => {
        const file = makeFile({ basename: 'untitled' });
        app.metadataCache.getFileCache.mockReturnValue(cacheWith('Old Title'));
        app.vault.read.mockResolvedValue(body('Old Title'));
        const locked = '---\ntitle: "New Title"\nh1aligner-lock: true\n---\nbody\n';
        const svc = new RenameService(app as any, () => settings, undefined, () => locked);
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('locked');
    });
});

describe('case-only rename on a case-insensitive store', () => {
    function setup(existing: string[]) {
        const app = makeApp();
        const file = makeFile({ basename: 'caseonly' });
        const sib = existing.map((n) => ({ name: n }));
        (file as any).parent = { path: '', children: [file, ...sib] };
        app.metadataCache.getFileCache.mockReturnValue({ headings: [{ level: 1, heading: 'CaseOnly' }] });
        app.fileManager.renameFile.mockImplementation(async (f: FakeTFile, to: string) => {
            if (f.path.toLowerCase() === to.toLowerCase()) throw new Error('Destination file already exists!');
            f.path = to;
        });
        (app.vault as any).rename = async (f: FakeTFile, to: string) => { f.path = to; };
        const history = new RenameHistory();
        const settings = { ...DEFAULT_SETTINGS, preserveOldNameAsAlias: true };
        return { app, file, history, svc: new RenameService(app as any, () => settings, history) };
    }

    it('succeeds, records one undo step and writes no alias', async () => {
        const { app, file, history, svc } = setup([]);
        const out = await svc.renameFromH1(file as any);
        expect(out.error).toBeUndefined();
        expect(file.path).toBe('CaseOnly.md');
        expect(history.size).toBe(1);
        expect(history.peek()).toMatchObject({ from: 'caseonly.md', to: 'CaseOnly.md' });
        expect(app.fileManager.processFrontMatter).not.toHaveBeenCalled();
    });

    it('a different file that already has the name is never overwritten', async () => {
        const { app, file, svc } = setup(['CASEONLY.md']);
        const out = await svc.renameFromH1(file as any);
        expect(out.skipped).toBe('collision');
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });
});

describe('a note whose index is behind', () => {
    it('is skipped as not-indexed, also on a dry run, with no write', async () => {
        const app = makeApp();
        app.metadataCache.getFileCache.mockReturnValue({ headings: [{ level: 1, heading: 'Stale' }] });
        const svc = new RenameService(app as any, () => DEFAULT_SETTINGS, undefined, undefined, async () => false);
        for (const dryRun of [true, false]) {
            const out = await svc.renameFromH1(makeFile({ basename: 'old' }) as any, { dryRun });
            expect(out.skipped).toBe('not-indexed');
        }
        expect(app.fileManager.renameFile).not.toHaveBeenCalled();
    });

    it('a scan that cannot tell is not-indexed, and the title does not replace it', async () => {
        const app = makeApp();
        app.vault.read.mockResolvedValue('---\ntitle: T\n---\n<div>\n# x\n</div>\n');
        app.vault.cachedRead.mockResolvedValue('---\ntitle: T\n---\n<div>\n# x\n</div>\n');
        const svc = new RenameService(app as any, () => ({ ...DEFAULT_SETTINGS, useFrontmatterTitle: true }));
        const out = await svc.renameFromH1(makeFile({ basename: 'old' }) as any);
        expect(out.skipped).toBe('not-indexed');
    });
});
