/**
 * debounce.ts — per-key debounce scheduler (no obsidian import; uses
 * window.* timers for popout-window compatibility — the test setup shims
 * `window` onto globalThis under Node). Used by main.ts to coalesce
 * trigger bursts per file.
 */
export class KeyedDebouncer<K = string> {
    private readonly timers: Map<K, ReturnType<typeof setTimeout>> = new Map();

    constructor(private readonly delayMs: number) {}

    /**
     * (Re)start the timer for `key`; only the latest callback fires.
     * `delayMs` overrides the constructor default for this call (used for
     * runtime-configurable debounce settings).
     */
    schedule(key: K, fn: () => void, delayMs: number = this.delayMs): void {
        const existing = this.timers.get(key);
        if (existing !== undefined) window.clearTimeout(existing);
        this.timers.set(
            key,
            window.setTimeout(() => {
                this.timers.delete(key);
                fn();
            }, delayMs),
        );
    }

    cancel(key: K): void {
        const t = this.timers.get(key);
        if (t !== undefined) {
            window.clearTimeout(t);
            this.timers.delete(key);
        }
    }

    cancelAll(): void {
        for (const t of this.timers.values()) window.clearTimeout(t);
        this.timers.clear();
    }
}
