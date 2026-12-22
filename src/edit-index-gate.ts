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
 * Keyed by the TFile object, which Obsidian keeps across renames.
 */
import type { CachedMetadata, TFile } from 'obsidian';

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

/** A line that could be an H1: ATX `# `, or a Setext `===` underline. */
const H1_LOOKING_LINE = /^ {0,3}(#([ \t]|$)|=+[ \t]*$)/m;

/**
 * Root blocks that both Obsidian and rename-service's raw-content scan read as
 * holding no heading: how each must still look. `%%` comments are absent on
 * purpose: that scan does not know them.
 */
const OPAQUE_BLOCKS: Record<string, RegExp> = {
    code: /^ {0,3}(`{3,}|~{3,})[^\n]*\n([\s\S]*\n)? {0,3}\1[`~]*[ \t]*$/,
    yaml: /^---[ \t]*\n([\s\S]*\n)?---[ \t]*$/,
};

/**
 * `text` without the cached code/frontmatter blocks. A block whose offsets no
 * longer frame such a block (stale cache) is left in.
 */
function withoutOpaqueBlocks(cache: CachedMetadata, text: string): string {
    let out = '';
    let from = 0;
    for (const { type, position } of cache.sections ?? []) {
        const { start, end } = position;
        const whole =
            (start.offset === 0 || text[start.offset - 1] === '\n') &&
            /^(\r?\n|$)/.test(text.slice(end.offset, end.offset + 2));
        const block = normalize(text.slice(start.offset, end.offset));
        if (!whole || !OPAQUE_BLOCKS[type]?.test(block)) continue;
        out += text.slice(from, start.offset);
        from = end.offset;
    }
    return out + text.slice(from);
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
    if (!h1) return !H1_LOOKING_LINE.test(normalize(withoutOpaqueBlocks(cache, body)));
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
            abandoned?.();
            return;
        }
        entry.indexed = data;
        void this.settleIfCurrent(file, entry);
    }

    /**
     * Call `done` once the file's current text is indexed, or `abandoned` if
     * the text changed without that ever being confirmed.
     */
    async whenIndexed(file: TFile, done: () => void, abandoned?: () => void): Promise<void> {
        const entry = this.entries.get(file) ?? {};
        this.entries.set(file, entry);
        window.clearTimeout(entry.timer);
        entry.done = done;
        entry.abandoned = abandoned;
        entry.expected = undefined;
        entry.timer = window.setTimeout(() => void this.fallback(file, entry), INDEX_FALLBACK_MS);
        await this.settleIfCurrent(file, entry);
    }

    cancel(file: TFile): void {
        window.clearTimeout(this.entries.get(file)?.timer);
        this.entries.delete(file);
    }

    cancelAll(): void {
        for (const entry of this.entries.values()) window.clearTimeout(entry.timer);
        this.entries.clear();
    }

    private async settleIfCurrent(file: TFile, entry: Entry): Promise<void> {
        const { done, indexed } = entry;
        if (!done || indexed === undefined) return;
        const current = this.editorText(file) ?? (await this.read(file));
        // A keystroke, cancel or newer 'changed' may have arrived during the read.
        if (this.entries.get(file) !== entry || entry.done !== done || entry.indexed !== indexed) return;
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
