import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EditIndexGate, INDEX_FALLBACK_MS } from '../src/edit-index-gate';

const file = { path: 'a.md' } as any;

describe('EditIndexGate', () => {
    let buffer: string | undefined;
    let disk: string;
    let gate: EditIndexGate;
    let done: ReturnType<typeof vi.fn<(indexed: boolean) => void>>;

    beforeEach(() => {
        vi.useFakeTimers();
        buffer = '# New\n';
        disk = '# Old\n';
        gate = new EditIndexGate(() => buffer, async () => disk);
        done = vi.fn<(indexed: boolean) => void>();
        gate.edited(file);
    });
    afterEach(() => vi.useRealTimers());

    it('already indexed (long debounce): runs at once, ignoring CRLF and BOM', async () => {
        gate.indexed(file, '\uFEFF# New\r\n');
        await gate.whenIndexed(file, done);
        expect(done).toHaveBeenCalledWith(true);
    });

    it('waits for the matching changed event; a stale one does not count', async () => {
        await gate.whenIndexed(file, done);
        gate.indexed(file, '# Old\n');
        expect(done).not.toHaveBeenCalled();
        expect(gate.isWaiting(file)).toBe(true);
        gate.indexed(file, '# New\n');
        expect(done).toHaveBeenCalledTimes(1);
        expect(gate.isWaiting(file)).toBe(false);
    });

    it('note closed: an older indexed text does not match the newer file', async () => {
        gate.indexed(file, '# Old\n');
        buffer = undefined;
        disk = '# New\n';
        await gate.whenIndexed(file, done);
        expect(done).not.toHaveBeenCalled();
        gate.indexed(file, '# New\n');
        expect(done).toHaveBeenCalledWith(true);
    });

    it('a new edit or cancel abandons the wait and its timer', async () => {
        await gate.whenIndexed(file, done);
        gate.edited(file);
        gate.indexed(file, '# New\n');
        await gate.whenIndexed(file, done);
        done.mockClear();
        gate.cancel(file);
        await vi.advanceTimersByTimeAsync(INDEX_FALLBACK_MS * 2);
        expect(done).not.toHaveBeenCalled();
    });

    it('fallback: file matches the editor → run', async () => {
        await gate.whenIndexed(file, done);
        disk = '# New\n';
        await vi.advanceTimersByTimeAsync(INDEX_FALLBACK_MS);
        expect(done).toHaveBeenCalledWith(true);
    });

    it('fallback: edit still unsaved → give up', async () => {
        await gate.whenIndexed(file, done);
        await vi.advanceTimersByTimeAsync(INDEX_FALLBACK_MS);
        expect(done).toHaveBeenCalledWith(false);
        expect(gate.isWaiting(file)).toBe(false);
    });

    it('fallback: unreadable file → give up', async () => {
        gate = new EditIndexGate(() => undefined, async () => { throw new Error('gone'); });
        await gate.whenIndexed(file, done);
        await vi.advanceTimersByTimeAsync(INDEX_FALLBACK_MS);
        expect(done).toHaveBeenCalledWith(false);
    });

    it('changed for a file without a local edit is ignored', () => {
        const other = { path: 'b.md' } as any;
        gate.indexed(other, 'x');
        expect(gate.isWaiting(other)).toBe(false);
    });
});
