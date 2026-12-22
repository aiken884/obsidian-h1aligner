/**
 * edit-index-gate.ts — holds an edit-triggered rename until Obsidian has
 * indexed what the user typed.
 *
 * The edit debounce can expire before Obsidian's autosave (~2 s), when
 * metadataCache still describes the previous H1. A file counts as indexed
 * when the `data` of its last `metadataCache` 'changed' event equals its
 * current text (the open editor's content, else the file). Otherwise the
 * rename waits for the 'changed' event that makes it so.
 *
 * 'changed' may never come (e.g. an edit typed and then undone leaves nothing
 * to save), so each wait has ONE fallback timer: if the file on disk then
 * matches the editor, the cache is current and the rename runs; if the edit is
 * still unsaved, it is dropped and the next edit starts over.
 *
 * Keyed by the TFile object, which Obsidian keeps across renames.
 */
import type { TFile } from 'obsidian';

export const INDEX_FALLBACK_MS = 5000;

interface Entry {
    /** `data` of the latest 'changed' event since the edit began. */
    indexed?: string;
    /** Set while a rename is waiting; `false` = gave up. */
    done?: (indexed: boolean) => void;
    timer?: number;
}

/** Editor text is LF without BOM; file data may carry either. */
function normalize(text: string): string {
    return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

export class EditIndexGate {
    private readonly entries: Map<TFile, Entry> = new Map();

    constructor(
        private readonly editorText: (file: TFile) => string | undefined,
        private readonly fileText: (file: TFile) => Promise<string>,
        private readonly fallbackMs: number = INDEX_FALLBACK_MS,
    ) {}

    /** A local edit: start (or keep) tracking, and abandon any wait. */
    edited(file: TFile): void {
        const entry = this.entries.get(file);
        if (!entry) {
            this.entries.set(file, {});
            return;
        }
        window.clearTimeout(entry.timer);
        entry.done = undefined;
    }

    /** metadataCache 'changed'. Ignored for files without a local edit. */
    indexed(file: TFile, data: string): void {
        const entry = this.entries.get(file);
        if (!entry) return;
        entry.indexed = data;
        const buffer = this.editorText(file);
        if (buffer === undefined || normalize(buffer) === normalize(data)) {
            this.settle(file, entry, true);
        }
    }

    /** Call `done(true)` once the file's current text is indexed. */
    async whenIndexed(file: TFile, done: (indexed: boolean) => void): Promise<void> {
        let entry = this.entries.get(file);
        if (!entry) {
            entry = {};
            this.entries.set(file, entry);
        }
        window.clearTimeout(entry.timer);
        entry.done = done;
        entry.timer = window.setTimeout(() => void this.fallback(file, done), this.fallbackMs);
        if (entry.indexed === undefined) return;
        const current = this.editorText(file) ?? (await this.read(file));
        // A 'changed' event or a new edit may have arrived during the read.
        if (this.entries.get(file)?.done !== done || current === undefined) return;
        if (normalize(entry.indexed) === normalize(current)) this.settle(file, entry, true);
    }

    isWaiting(file: TFile): boolean {
        return this.entries.get(file)?.done !== undefined;
    }

    cancel(file: TFile): void {
        window.clearTimeout(this.entries.get(file)?.timer);
        this.entries.delete(file);
    }

    cancelAll(): void {
        for (const entry of this.entries.values()) window.clearTimeout(entry.timer);
        this.entries.clear();
    }

    private async fallback(file: TFile, done: (indexed: boolean) => void): Promise<void> {
        const disk = await this.read(file);
        const entry = this.entries.get(file);
        if (!entry || entry.done !== done) return;
        const buffer = this.editorText(file);
        const saved =
            disk !== undefined && (buffer === undefined || normalize(buffer) === normalize(disk));
        this.settle(file, entry, saved);
    }

    private settle(file: TFile, entry: Entry, indexed: boolean): void {
        const { done } = entry;
        if (!done) return;
        window.clearTimeout(entry.timer);
        this.entries.delete(file);
        done(indexed);
    }

    private async read(file: TFile): Promise<string | undefined> {
        try {
            return await this.fileText(file);
        } catch {
            return undefined;
        }
    }
}
