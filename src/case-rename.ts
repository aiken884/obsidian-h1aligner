/**
 * case-rename.ts — rename that also works for case-only changes on stores that
 * ignore case (seen on Android: renameFile refuses `a.md` → `A.md` with
 * "Destination file already exists!"). Only then, and only if the file did not
 * move, it goes through a temporary name with vault.rename: no link updater,
 * so no prompt and no link source rewritten. Links keep the old casing, which
 * Obsidian resolves regardless of case (getLinkpathDest lowercases both sides).
 *
 * The file watcher reports each step late. If the next step has already run,
 * the old casing still answers on disk and gets indexed again: a ghost entry
 * whose deletion deletes the note (measured on an Android emulator). So each
 * step waits for the watcher: the 'raw' event of the old path, then the
 * adapter queue (both undocumented; a fixed delay without the queue). Never
 * adapter.fs.rename: it lost the file there.
 *
 * renameFile moves the file before it updates links, so a throw alone does not
 * mean nothing moved: always go by file.path.
 */
import { Notice } from 'obsidian';
import type { App, EventRef, TFile } from 'obsidian';
import { t } from './i18n';
import { foldName } from './tag-mover';

/** How long to wait for 'raw' before going on. */
const EVENT_TIMEOUT_MS = 1000;
/** Least wait per step, and all of it without a queue (measured safe from 100 ms). */
const SETTLE_DELAY_MS = 500;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

/** vault.rename, returning once the watcher has dealt with the old path. */
async function renameAndSettle(app: App, file: TFile, to: string): Promise<void> {
    const adapter = app.vault.adapter as unknown as { queue?: (task: () => Promise<void>) => Promise<unknown> } | undefined;
    if (typeof adapter?.queue !== 'function') {
        await app.vault.rename(file, to);
        await sleep(SETTLE_DELAY_MS);
        return;
    }
    const events = app.vault as unknown as {
        on(name: 'raw', callback: (path: string) => void): EventRef;
        offref(ref: EventRef): void;
    };
    const from = file.path;
    let seen: () => void = () => undefined;
    const reported = new Promise<void>((resolve) => (seen = resolve));
    // Listening before the rename, so the event cannot be missed.
    const ref = events.on('raw', (path) => {
        if (path === from) seen();
    });
    try {
        await app.vault.rename(file, to);
        // The floor as well: a late 'raw' of an earlier save of this path must
        // not stand in for the rename's own.
        await Promise.all([sleep(SETTLE_DELAY_MS), Promise.race([reported, sleep(EVENT_TIMEOUT_MS)])]);
        await adapter.queue(async () => undefined);
    } finally {
        events.offref(ref);
    }
}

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
        await renameAndSettle(app, file, `${dir}h1aligner-tmp-${Date.now().toString(36)}${ext}`);
        await renameAndSettle(app, file, newPath);
    } catch (err) {
        if (file.path === oldPath) throw err;
        try {
            await renameAndSettle(app, file, oldPath);
        } catch {
            // Reported below from where the file really is.
        }
        if (file.path === oldPath) throw err;
        const failure = err instanceof Error ? err : new Error('Rename failed');
        failure.message += ` (the note is now at ${file.path})`;
        throw failure;
    }
    // Still indexed under the old casing: say so, and leave it (see above).
    const ghost = app.vault.getAbstractFileByPath(oldPath);
    if (ghost && ghost !== file) new Notice(t('notice.ghostEntry', { path: oldPath }), 0);
}
