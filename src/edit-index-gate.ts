/**
 * edit-index-gate.ts — holds an edit-triggered rename until Obsidian has
 * indexed what the user typed.
 *
 * The edit debounce can expire before Obsidian's autosave (~2 s), when
 * metadataCache still describes the previous H1. A file counts as indexed
 * when the `data` of a `metadataCache` 'changed' event received after the
 * last keystroke equals its current text (the open editor's content, else the
 * file). Otherwise the rename waits for the 'changed' event that makes it so.
 *
 * 'changed' may never come (e.g. an edit typed and then undone leaves nothing
 * to save), so each wait has ONE fallback check: it runs the rename only if
 * the file matches the editor AND the cache matches that text. Disk == editor
 * alone proves nothing about the cache (indexing can lag the save), so
 * anything else keeps waiting for 'changed'. From then on only a 'changed'
 * carrying exactly that text may finish the wait; any other data (a synced
 * write) abandons it, so it never renames.
 *
 * Every local edit is remembered until its text is indexed, so other renames
 * can ask isCurrent() before trusting the cache.
 *
 * Keyed by the TFile object, which Obsidian keeps across renames.
 */
import type { CachedMetadata, TFile } from 'obsidian';
import { blankOpaqueBlocks, extractFirstH1 } from './heading';

export const INDEX_FALLBACK_MS = 5000;

interface Entry {
    /** `data` of the latest 'changed' event since the last keystroke. */
    indexed?: string;
    /** Set while a rename is waiting. */
    done?: () => void;
    abandoned?: () => void;
    timer?: number;
    /** Text the fallback saw on disk while the cache did not match it. */
    expected?: string;
}

/** Editor text is LF without BOM; file data may carry either. */
function normalize(text: string): string {
    return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

/** A Setext H1 underline below some text (the raw scan does not read Setext). */
function hasSetextH1(text: string): boolean {
    // Line by line: one regular expression for both lines is quadratic.
    const lines = text.split('\n');
    return lines.some((line, i) => i > 0 && /^ {0,3}=+[ \t]*$/.test(line) && /\S/.test(lines[i - 1]));
}

/**
 * Whether `cache` can be the index of `text`, as far as the H1 goes: the
 * cached H1 is still exactly the line(s) at its offsets, or neither has one.
 * A consistency check only. The name comes from the cache or, without a cached
 * H1, from rename-service's raw-content scan (and the title fallback).
 */
export function cacheMatches(cache: CachedMetadata | null, text: string): boolean {
    if (!cache) return false;
    const body = text.replace(/^\uFEFF/, '');
    const h1 = cache.headings?.find((h) => h.level === 1 && h.heading.trim());
    if (!h1) {
        // The same scan that would name the note, plus Setext.
        return (
            extractFirstH1(cache, body).source === 'none' &&
            !hasSetextH1(normalize(blankOpaqueBlocks(cache, body)))
        );
    }
    const { start, end } = h1.position;
    return (
        (start.offset === 0 || body[start.offset - 1] === '\n') &&
        /^(\r?\n|$)/.test(body.slice(end.offset, end.offset + 2)) &&
        body.slice(start.offset, end.offset).includes(h1.heading.trim())
    );
}

export class EditIndexGate {
    private readonly entries: Map<TFile, Entry> = new Map();

    constructor(
        private readonly editorText: (file: TFile) => string | undefined,
        private readonly fileText: (file: TFile) => Promise<string>,
        private readonly cacheOf: (file: TFile) => CachedMetadata | null,
    ) {}

    /** A keystroke: start tracking, forget older indexes, abandon any wait. */
    edited(file: TFile): void {
        window.clearTimeout(this.entries.get(file)?.timer);
        this.entries.set(file, {});
    }

    /** metadataCache 'changed'. Ignored for files without a local edit. */
    indexed(file: TFile, data: string): void {
        const entry = this.entries.get(file);
        if (!entry) return;
        if (entry.expected !== undefined && normalize(data) !== entry.expected) {
            const { abandoned } = entry;
            this.cancel(file);
            entry.indexed = data;
            abandoned?.();
            return;
        }
        entry.indexed = data;
        void this.settleIfCurrent(file, entry);
    }

    /**
     * Call `done` once the file's locally edited text is indexed (at once if
     * there is none), or `abandoned` if the text changed without that ever being
     * confirmed.
     */
    async whenIndexed(file: TFile, done: () => void, abandoned?: () => void): Promise<void> {
        const entry = this.entries.get(file);
        // Forgotten = its text was indexed: nothing to wait for.
        if (!entry) return done();
        window.clearTimeout(entry.timer);
        entry.done = done;
        entry.abandoned = abandoned;
        entry.expected = undefined;
        entry.timer = window.setTimeout(() => void this.fallback(file, entry), INDEX_FALLBACK_MS);
        await this.settleIfCurrent(file, entry);
    }

    /** Drop a wait. The note stays known as edited until it is indexed. */
    cancel(file: TFile): void {
        const entry = this.entries.get(file);
        if (!entry) return;
        window.clearTimeout(entry.timer);
        entry.done = entry.abandoned = entry.expected = undefined;
    }

    cancelAll(): void {
        for (const file of this.entries.keys()) this.cancel(file);
    }

    /** May the cache be used right now? False while local typing is unindexed. */
    async isCurrent(file: TFile): Promise<boolean> {
        const entry = this.entries.get(file);
        if (!entry) return true;
        const disk = await this.read(file);
        const buffer = this.editorText(file);
        const current = buffer ?? disk;
        if (this.entries.get(file) !== entry || current === undefined) return false;
        const indexed = entry.indexed !== undefined && normalize(entry.indexed) === normalize(current);
        // Nothing unsaved and the cache fits. A closed editor proves nothing:
        // the disk may still be behind what was typed.
        const ok =
            indexed ||
            (buffer !== undefined &&
                disk !== undefined &&
                normalize(disk) === normalize(current) &&
                cacheMatches(this.cacheOf(file), disk));
        // Confirmed: forget it, unless a wait still needs the entry.
        if (ok && !entry.done) this.entries.delete(file);
        return ok;
    }

    private async settleIfCurrent(file: TFile, entry: Entry): Promise<void> {
        const { done, indexed } = entry;
        if (indexed === undefined) return;
        const current = this.editorText(file) ?? (await this.read(file));
        // A keystroke, cancel or newer 'changed' may have arrived during the read.
        if (this.entries.get(file) !== entry || entry.done !== done || entry.indexed !== indexed) return;
        // With no wait this just forgets the note (and the text held for it).
        if (current !== undefined && normalize(indexed) === normalize(current)) {
            this.settle(file, entry);
        }
    }

    private async fallback(file: TFile, entry: Entry): Promise<void> {
        const { done } = entry;
        const disk = await this.read(file);
        if (this.entries.get(file) !== entry || entry.done !== done || disk === undefined) return;
        const buffer = this.editorText(file);
        if (buffer !== undefined && normalize(buffer) !== normalize(disk)) return;
        if (cacheMatches(this.cacheOf(file), disk)) this.settle(file, entry);
        else entry.expected = normalize(disk);
    }

    private settle(file: TFile, entry: Entry): void {
        const { done } = entry;
        window.clearTimeout(entry.timer);
        this.entries.delete(file);
        done?.();
    }

    private async read(file: TFile): Promise<string | undefined> {
        try {
            return await this.fileText(file);
        } catch {
            return undefined;
        }
    }
}
