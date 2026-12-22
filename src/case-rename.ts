/**
 * case-rename.ts — rename that also works for case-only changes on stores that
 * ignore case (seen on Android: renameFile refuses `a.md` → `A.md` with
 * "Destination file already exists!"). Only then, and only if the file did not
 * move, it goes through a temporary name with vault.rename: no link updater,
 * so no prompt and no link source rewritten. Links keep the old casing, which
 * Obsidian resolves regardless of case (getLinkpathDest lowercases both sides).
 *
 * renameFile moves the file before it updates links, so a throw alone does not
 * mean nothing moved: always go by file.path.
 */
import type { App, TFile } from 'obsidian';
import { foldName } from './tag-mover';

export async function renameKeepingCase(app: App, file: TFile, newPath: string): Promise<void> {
    const oldPath = file.path;
    try {
        await app.fileManager.renameFile(file, newPath);
        return;
    } catch (err) {
        // Only an unmoved file renamed onto "itself": any other refusal may be
        // a real file.
        if (file.path !== oldPath || foldName(oldPath) !== foldName(newPath)) throw err;
    }
    const dir = newPath.slice(0, newPath.lastIndexOf('/') + 1);
    const ext = newPath.slice(newPath.lastIndexOf('.'));
    try {
        await app.vault.rename(file, `${dir}h1aligner-tmp-${Date.now().toString(36)}${ext}`);
        await app.vault.rename(file, newPath);
    } catch (err) {
        if (file.path === oldPath) throw err;
        try {
            await app.vault.rename(file, oldPath);
        } catch {
            // Reported below from where the file really is.
        }
        if (file.path === oldPath) throw err;
        const failure = err instanceof Error ? err : new Error('Rename failed');
        failure.message += ` (the note is now at ${file.path})`;
        throw failure;
    }
}
