/**
 * edit-index-gate.ts — holds a rename until Obsidian has indexed what the
 * user typed.
 *
 * The edit debounce can expire before Obsidian's autosave (~2 s), when
 * metadataCache still describes the previous H1. After a local edit the cache
 * is trusted only when
 *   - a `metadataCache` 'changed' event carried the file's current text (the
 *     open editor's content, else the file), or
 *   - the file has not been written since the note was last clean (mtime;
 *     typed then undone), disk and editor agree and the cache fits the text.
 *     A closed note must also be past the point where a save was still due.
 * Otherwise the rename waits for the 'changed' event that makes it so.
 *
 * 'changed' may never come, so each wait has ONE fallback check (5 s). If the
 * cache still cannot be trusted, only a 'changed' carrying exactly the text
 * seen then may finish the wait; any other data abandons it.
 *
 * Synced writes: for a closed note, text other than what was typed never
 * finishes a wait. For an OPEN note the editor shows the synced text too, so a
 * synced write that arrives while a rename is pending or waiting can be what
 * that rename reads; it cannot be told apart from our own save.
 *
 * Keyed by the TFile object, which Obsidian keeps across renames.
 */
import type { CachedMetadata, TFile } from 'obsidian';
import { blankOpaqueBlocks, extractFirstH1 } from './heading';

export const INDEX_FALLBACK_MS = 5000;

interface Entry {
    /** `data` of the latest 'changed' event since the last keystroke. */
    indexed?: string;
    /** `data` of the latest 'changed' event before that keystroke. */
    seen?: string;
    /** mtime at the first keystroke on a clean note: unchanged = never saved. */
    mtime?: number;
    /** Editor text and time at the last keystroke. */
    typed?: string;
    typedAt: number;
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
        const old = this.entries.get(file);
        window.clearTimeout(old?.timer);
        const typed = this.editorText(file);
        this.entries.set(file, {
            mtime: old ? old.mtime : file.stat?.mtime,
            seen: old?.indexed ?? old?.seen,
            typed: typed === undefined ? undefined : normalize(typed),
            typedAt: Date.now(),
        });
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
        if (this.entries.get(file) !== entry) return false;
        const buffer = this.editorText(file);
        const recent = Date.now() - entry.typedAt < INDEX_FALLBACK_MS;
        // Shortly after typing, a closed note must still read what was typed.
        if (recent && this.otherTextWhileClosed(entry, buffer, disk)) return false;
        const ok = this.trusted(file, entry, buffer, disk, !recent);
        // Confirmed: forget it, unless a wait still needs the entry.
        if (ok && !entry.done) this.entries.delete(file);
        return ok;
    }

    /** Closed, and the file is not what the user last typed (e.g. synced). */
    private otherTextWhileClosed(entry: Entry, buffer: string | undefined, disk: string | undefined): boolean {
        return (
            buffer === undefined &&
            disk !== undefined &&
            entry.typed !== undefined &&
            normalize(disk) !== entry.typed
        );
    }

    private trusted(
        file: TFile,
        entry: Entry,
        buffer: string | undefined,
        disk: string | undefined,
        saveNoLongerDue: boolean,
    ): boolean {
        const current = buffer ?? disk;
        if (current === undefined) return false;
        const text = normalize(current);
        const is = (data: string | undefined): boolean => data !== undefined && normalize(data) === text;
        if (is(entry.indexed ?? entry.seen)) return true; // the newest index only
        // Never written since it was clean: the cache is of that text.
        if (disk === undefined || file.stat?.mtime !== entry.mtime) return false;
        if (buffer === undefined ? !saveNoLongerDue : normalize(disk) !== text) return false;
        return cacheMatches(this.cacheOf(file), disk);
    }

    private async settleIfCurrent(file: TFile, entry: Entry): Promise<void> {
        const { done, indexed } = entry;
        if (indexed === undefined) return;
        const buffer = this.editorText(file);
        const current = buffer ?? (await this.read(file));
        // A keystroke, cancel or newer 'changed' may have arrived during the read.
        if (this.entries.get(file) !== entry || entry.done !== done || entry.indexed !== indexed) return;
        if (current === undefined || normalize(indexed) !== normalize(current)) return;
        const recent = Date.now() - entry.typedAt < INDEX_FALLBACK_MS;
        if ((done || recent) && this.otherTextWhileClosed(entry, buffer, current)) return;
        // With no wait this just forgets the note (and the text held for it).
        this.settle(file, entry);
    }

    private async fallback(file: TFile, entry: Entry): Promise<void> {
        const { done } = entry;
        const disk = await this.read(file);
        if (this.entries.get(file) !== entry || entry.done !== done || disk === undefined) return;
        const buffer = this.editorText(file);
        if (buffer !== undefined && normalize(buffer) !== normalize(disk)) return;
        if (this.otherTextWhileClosed(entry, buffer, disk)) {
            const { abandoned } = entry;
            this.cancel(file);
            abandoned?.();
        } else if (this.trusted(file, entry, buffer, disk, true)) {
            this.settle(file, entry);
        } else {
            entry.expected = normalize(disk);
        }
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
