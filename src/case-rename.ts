/**
 * case-rename.ts — rename that also works for case-only changes on stores that
 * ignore case (seen on Android: renameFile refuses `a.md` → `A.md` with
 * "Destination file already exists!"). Only then the file goes through a
 * temporary name; fileManager.renameFile keeps backlinks right at each step.
 */
import type { App, TFile } from 'obsidian';
import { foldName } from './tag-mover';

export async function renameKeepingCase(app: App, file: TFile, newPath: string): Promise<void> {
    const oldPath = file.path;
    try {
        await app.fileManager.renameFile(file, newPath);
        return;
    } catch (err) {
        // Only a rename onto "itself": any other refusal may be a real file.
        if (foldName(oldPath) !== foldName(newPath)) throw err;
    }
    const dir = newPath.slice(0, newPath.lastIndexOf('/') + 1);
    const ext = newPath.slice(newPath.lastIndexOf('.'));
    const temp = `${dir}h1aligner-tmp-${Date.now().toString(36)}${ext}`;
    await app.fileManager.renameFile(file, temp);
    try {
        await app.fileManager.renameFile(file, newPath);
    } catch (err) {
        try {
            await app.fileManager.renameFile(file, oldPath);
        } catch {
            throw new Error(`${err instanceof Error ? err.message : String(err)} (the note is now at ${temp})`);
        }
        throw err;
    }
}
