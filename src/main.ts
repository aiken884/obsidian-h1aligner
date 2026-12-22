import { Notice, Plugin, TFile, TFolder, getLanguage, normalizePath } from 'obsidian';
import { RenameService, foldName } from './rename-service';
import { getEditorContent } from './editor-content';
import { renameKeepingCase } from './case-rename';
import { EditIndexGate } from './edit-index-gate';
import { isLockValue } from './heading';
import {
    batchSettingsFingerprint,
    DEFAULT_SETTINGS,
    getExcludePatternsDraft,
    H1AlignerSettings,
    normalizeSettings,
    validateExcludePatterns,
} from './settings';
import { H1AlignerSettingTab } from './settings-tab';
import { countOutOfScope, isInScope, isUnderFolder, scopeOutReason, type ScopeSettings } from './scope';
import { explainNote } from './explain-note';
import { isIgnoredPath } from './ignore';
import { KeyedDebouncer } from './debounce';
import { noticeFor, offersUndo } from './notice';
import { RenameHistory, type RenameRecord } from './history';
import { ActivityLog, ActivitySource } from './activity-log';
import { ActivityModal } from './activity-modal';
import { OnboardingModal } from './onboarding-modal';
import { BatchPreviewModal, BatchItem } from './batch-modal';
import { classifyBatchItem } from './batch-triage';
import { t, setLocaleFromLanguage } from './i18n';
import { computeAllowTagMove, formatTagMoveDetail } from './tag-move-policy';

/**
 * H1Aligner — Obsidian plugin entry point.
 *
 * Responsibilities:
 *   1. Load/save settings (validated by normalizeSettings, v1 data migrated).
 *   2. Register SettingTab; show the one-time onboarding modal on first run.
 *   3. Trigger wiring: 'file-open' (debounced burst coalescing), 'edit'
 *      (editor-change — local typing only, never Sync/programmatic writes),
 *      or 'manual' (command only). Debounce callbacks re-validate the
 *      trigger mode and scope at fire time.
 *   4. Scope filter: .md + ignore/include folders + basename exclude patterns.
 *      The MANUAL command bypasses include/exclude scope (explicit action is
 *      consent) but still honours ignoreFolders (and the frontmatter lock).
 *   5. Delegate to RenameService (serial mutex + guard layers); every
 *      decision is recorded in the session ActivityLog.
 *   6. Notice policy lives in noticeFor(); manual actions always report.
 *   7. Commands: manual rename, batch dry-run preview, explain, undo, show activity.
 */
export default class H1AlignerPlugin extends Plugin {
    settings: H1AlignerSettings = { ...DEFAULT_SETTINGS };
    private renameService!: RenameService;
    private readonly history = new RenameHistory(20);
    private readonly activity = new ActivityLog(200);
    private readonly debouncer = new KeyedDebouncer<TFile>(DEFAULT_SETTINGS.fileOpenDebounceMs);
    private saveQueue: Promise<void> = Promise.resolve();
    /** Previous active file — the 'leave' trigger renames this one. */
    private lastActiveFile: TFile | null = null;

    /**
     * Source of the currently-pending debounced rename per file — lets
     * scheduleRename tell a stale/short reschedule apart from a genuinely
     * new one. Keyed like the debouncer itself (the TFile object), and
     * cleaned up on the same two paths: the timer firing, and
     * cancelPendingRenames()/onunload() cancelling everything.
     */
    private readonly pendingRenameSource: Map<TFile, ActivitySource> = new Map();

    /** Holds edit-triggered renames until metadataCache has the typed text. */
    private readonly editGate = new EditIndexGate(
        (file) => getEditorContent(this.app, file),
        (file) => this.app.vault.read(file),
        (file) => this.app.metadataCache.getFileCache(file),
    );

    /**
     * Last editor-change per file — guards the tag move against firing
     * mid-typing. Keyed by the TFile object itself (Obsidian mutates the
     * same TFile's .path in place on rename rather than creating a new
     * object), so entries never go stale across a rename and are reclaimed
     * automatically once a file is deleted and no longer strongly
     * referenced elsewhere — no manual cleanup needed.
     */
    private readonly lastEditAt: WeakMap<TFile, number> = new WeakMap();

    /**
     * Set in onunload(). Checked as the very first line of undoFromNotice():
     * the CORRECTNESS guarantee for the notice's Undo button, since a
     * button's click listener can outlive being evicted from `undoNotices`
     * below (eviction there is UI tidiness only — see trackUndoNotice()).
     */
    private unloaded = false;

    /**
     * Bounded tracking of undo-offering notices for onunload() UI tidiness
     * ONLY (cap 10; the oldest is shifted out with no hide() call — it is
     * left to expire naturally after its own 8s duration). This array is not
     * what makes a post-unload click safe; `unloaded` above is.
     */
    private readonly undoNotices: Notice[] = [];

    onload(): void {
        setLocaleFromLanguage(getLanguage());
        void this.initialize();
    }

    private async initialize(): Promise<void> {
        const raw: unknown = await this.loadData();
        this.settings = normalizeSettings(raw);
        this.renameService = new RenameService(
            this.app,
            () => this.settings,
            this.history,
            (file) => getEditorContent(this.app, file),
            (file) => this.editGate.isCurrent(file),
        );

        this.addSettingTab(new H1AlignerSettingTab(this.app, this));

        if (!this.settings.onboardingShown) {
            if (raw == null) {
                // Fresh install: ask before the first automatic rename.
                // Automatic triggers stay gated until onboardingShown is set.
                new OnboardingModal(this.app, async (trigger) => {
                    if (trigger !== null) this.settings.renameTrigger = trigger;
                    this.settings.onboardingShown = true;
                    await this.saveSettings();
                }).open();
            } else {
                // Upgrade from ≤0.4: the user already runs the plugin with
                // their chosen settings — never re-ask or rewrite them.
                this.settings.onboardingShown = true;
                await this.saveSettings();
            }
        }

        // file-open trigger — registerEvent required to avoid leaks.
        // Also drives 'leave' mode: switching to a note means leaving the
        // previous one, which is the moment that mode renames it (it never
        // touches the note the user is currently looking at).
        this.registerEvent(
            this.app.workspace.on('file-open', (file) => {
                if (!this.settings.onboardingShown) return; // consent pending
                const previous = this.lastActiveFile;
                this.lastActiveFile = file instanceof TFile ? file : null;
                const trigger = this.settings.renameTrigger;
                if (trigger === 'file-open' || trigger === 'both') {
                    this.scheduleRename(file, this.settings.fileOpenDebounceMs, trigger, 'file-open');
                } else if (trigger === 'leave' && previous && previous !== file) {
                    this.scheduleRename(previous, this.settings.fileOpenDebounceMs, trigger, 'leave');
                }
            }),
        );

        // edit trigger — long debounce; reschedules on every keystroke so the
        // rename only happens after a typing pause. editor-change fires ONLY
        // for local editor input — unlike vault 'modify', it is never emitted
        // for programmatic writes (backlink updates after our own renames) or
        // for Obsidian Sync applying a remote change to the open note, both of
        // which would otherwise cascade or rename from half-typed remote H1s.
        this.registerEvent(
            this.app.workspace.on('editor-change', (_editor, info) => {
                const file = (info as { file?: TFile | null } | null)?.file ?? null;
                if (!(file instanceof TFile)) return;
                // Every mode: no rename may use the cache until this is indexed.
                this.editGate.edited(file);
                if (!this.settings.onboardingShown) return; // consent pending
                // Tracked for every mode: the tag move must treat a recently
                // edited note as "typing in progress" even when the rename
                // that fires is file-open-sourced (both mode can overwrite a
                // pending edit schedule with a file-open one).
                this.lastEditAt.set(file, Date.now());
                const trigger = this.settings.renameTrigger;
                if (trigger !== 'edit' && trigger !== 'both') return;
                this.scheduleRename(file, this.settings.editDebounceMs, trigger, 'edit');
            }),
        );

        // The edit trigger waits for these (see edit-index-gate.ts). 'changed'
        // never starts a rename by itself, so synced writes still cannot.
        this.registerEvent(
            this.app.metadataCache.on('changed', (file, data) => this.editGate.indexed(file, data)),
        );

        // File context menu — explicit Lock/Unlock (never a toggle: the
        // label is read from metadataCache at menu-open time and can be
        // stale, but clicking either explicit item is idempotent and can
        // never accidentally unlock a note that is actually locked), plus a
        // conditional "Rename from first H1". `source` is deliberately not
        // filtered — fires on mobile long-press too.
        this.registerEvent(
            this.app.workspace.on('file-menu', (menu, file) => {
                if (file instanceof TFolder) {
                    const folderPath = file.path;
                    menu.addItem((item) => {
                        item.setTitle(t('menu.previewFolder'))
                            .setIcon('list')
                            .onClick(() => void this.openBatchPreview({ folderPath }));
                    });
                    return;
                }
                if (!(file instanceof TFile) || file.extension !== 'md') return;
                const cache = this.app.metadataCache.getFileCache(file);
                const locked = isLockValue(cache?.frontmatter?.['h1aligner-lock']);
                menu.addItem((item) => {
                    if (locked) {
                        item.setTitle(t('menu.unlock'))
                            .setIcon('lock-open')
                            .onClick(() => void this.setLock(file, false));
                    } else {
                        item.setTitle(t('menu.lock'))
                            .setIcon('lock')
                            .onClick(() => void this.setLock(file, true));
                    }
                });
                if (this.manualEligible(file)) {
                    menu.addItem((item) => {
                        item.setTitle(t('menu.renameFromH1'))
                            .setIcon('heading-1')
                            .onClick(() => void this.renameByHand(file));
                    });
                }
            }),
        );

        // Manual command — bypasses debounce, trigger mode, and include/
        // exclude scope (explicit user action); still honours ignoreFolders.
        this.addCommand({
            id: 'rename-active-file-from-h1',
            name: t('cmd.renameActive'),
            checkCallback: (checking: boolean) => {
                const file = this.app.workspace.getActiveFile();
                if (!file || !this.manualEligible(file)) return false;
                if (!checking) {
                    void this.renameByHand(file);
                }
                return true;
            },
        });

        this.addCommand({
            id: 'batch-preview-renames',
            name: t('cmd.batchPreview'),
            callback: () => void this.openBatchPreview(),
        });

        this.addCommand({
            id: 'explain-active-file',
            name: t('cmd.explain'),
            checkCallback: (checking: boolean) => {
                const file = this.app.workspace.getActiveFile();
                if (!file || file.extension !== 'md') return false;
                if (!checking) {
                    void this.explainActiveFile();
                }
                return true;
            },
        });

        this.addCommand({
            id: 'undo-last-rename',
            name: t('cmd.undo'),
            callback: () => void this.undoLastRename(),
        });

        this.addCommand({
            id: 'show-activity',
            name: t('cmd.showActivity'),
            callback: () => new ActivityModal(this.app, this.activity).open(),
        });

        // A command-palette name is static, so this is TOGGLE semantics —
        // but the toggle decision is made from the REAL frontmatter inside
        // setLock()'s processFrontMatter callback, never from
        // metadataCache, so cache staleness cannot affect it.
        this.addCommand({
            id: 'toggle-lock-active-file',
            name: t('cmd.toggleLock'),
            checkCallback: (checking: boolean) => {
                const file = this.app.workspace.getActiveFile();
                // Deliberately not manualEligible: locking a note inside an
                // ignored folder is harmless and reasonable.
                if (!file || file.extension !== 'md') return false;
                if (!checking) {
                    void this.setLock(file, 'toggle');
                }
                return true;
            },
        });
    }

    onunload(): void {
        this.unloaded = true;
        for (const n of this.undoNotices) n.hide();
        this.undoNotices.length = 0;
        this.debouncer.cancelAll();
        this.editGate.cancelAll();
        this.pendingRenameSource.clear();
    }

    /** Called by the settings tab when the trigger mode changes. */
    cancelPendingRenames(): void {
        this.debouncer.cancelAll();
        this.editGate.cancelAll();
        this.pendingRenameSource.clear();
    }

    private scheduleRename(
        file: TFile | null,
        delayMs: number,
        expectedTrigger: H1AlignerSettings['renameTrigger'],
        source: ActivitySource,
    ): void {
        if (!file || !this.shouldProcess(file)) return;
        // 'both' mode runs file-open and edit debounces off the same shared,
        // file-keyed debouncer. Without this guard, a file-open event on a
        // file the user is actively mid-edit in (e.g. refocusing a second
        // pane showing the same note) would replace the long, deliberately
        // generous edit-pause window with the much shorter file-open delay,
        // and could rename off a half-typed H1. The edit debounce already
        // owns deciding when this file is safe to rename — let it fire on
        // its own instead of being cut short by a same-file file-open event.
        if (source === 'file-open' && this.pendingRenameSource.get(file) === 'edit') {
            return;
        }
        this.pendingRenameSource.set(file, source);
        // Re-validated at fire time (and again after waiting for the index):
        // the user may have switched the trigger mode or moved the file out
        // of scope meanwhile.
        const stillWanted = (): boolean =>
            this.settings.renameTrigger === expectedTrigger && this.shouldProcess(file);
        const run = (): void => {
            this.pendingRenameSource.delete(file);
            if (!stillWanted()) return;
            // 'leave' mode must never touch the note currently being looked
            // at — the debounce that renames the note just left can still be
            // pending when the user switches straight back to it (a different
            // key, so it doesn't cancel this timer).
            if (source === 'leave' && this.app.workspace.getActiveFile() === file) return;
            void this.triggerRename(file, /* manual */ false, source);
        };
        this.debouncer.schedule(
            file,
            () => {
                if (source !== 'edit') {
                    void this.whenCurrent(file, run, () => this.pendingRenameSource.delete(file));
                } else if (stillWanted()) {
                    // pendingRenameSource stays 'edit' while waiting, so a
                    // file-open in 'both' mode cannot cut in with a stale H1.
                    // Current already (typed, then undone): run now, rather
                    // than leave a wait a synced write could complete.
                    void this.whenCurrent(file, run, () => this.pendingRenameSource.delete(file));
                } else {
                    this.editGate.cancel(file);
                    this.pendingRenameSource.delete(file);
                }
            },
            delayMs,
        );
    }

    /**
     * Run now if the cache can be trusted, else once the typed text is indexed
     * (see edit-index-gate.ts).
     */
    private async whenCurrent(file: TFile, run: () => void, abandoned: () => void): Promise<void> {
        const typedAt = this.lastEditAt.get(file);
        const current = await this.editGate.isCurrent(file);
        // Typed again meanwhile: the new keystroke schedules its own rename.
        if (this.lastEditAt.get(file) !== typedAt) return;
        if (current) run();
        else void this.editGate.whenIndexed(file, run, abandoned);
    }

    /** The manual rename, waiting for the index when typing is still unsaved. */
    private async renameByHand(file: TFile): Promise<void> {
        const run = (): void => void this.triggerRename(file, /* manual */ true, 'manual');
        if (await this.editGate.isCurrent(file)) {
            run();
            return;
        }
        // This request replaces whatever automatic rename was pending.
        this.debouncer.cancel(file);
        this.pendingRenameSource.delete(file);
        new Notice(t('notice.manualWaiting'));
        // Abandoned (the text changed under it): run() then reports why not.
        void this.editGate.whenIndexed(file, run, run);
    }

    /** normalizePath, but preserving the '/'-means-vault-root convention. */
    private static normalizeFolderEntry(this: void, f: string): string {
        return f === '/' || f === '\\' ? '/' : normalizePath(f);
    }

    /**
     * Whether an automatic rename firing for `file` may collect inline tags
     * (design doc §5). Applied uniformly across every mutating trigger path
     * — file-open, leave, manual, and batch — not just 'edit', so a
     * half-typed tag is never moved regardless of which path fired.
     */
    private allowAutoTagMove(source: ActivitySource, file: TFile): boolean {
        return computeAllowTagMove(
            source,
            this.lastEditAt.get(file),
            this.settings.editDebounceMs,
            Date.now(),
        );
    }

    /** Same scope object automatic triggers, batch, and explain use. */
    private scopeSettings(): ScopeSettings {
        return {
            ignoreFolders: [
                this.app.vault.configDir,
                ...this.settings.ignoreFolders.map(H1AlignerPlugin.normalizeFolderEntry),
            ],
            includeFolders: this.settings.includeFolders.map(H1AlignerPlugin.normalizeFolderEntry),
            excludePatterns: this.settings.excludePatterns,
        };
    }

    /** Full scope filter (automatic triggers + batch). */
    private shouldProcess(file: TFile): boolean {
        if (file.extension !== 'md') return false;
        return isInScope(file.path, file.basename, this.scopeSettings());
    }

    /** Read-only: why this note would or would not be renamed. Never writes. */
    private async explainActiveFile(): Promise<void> {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== 'md') return;
        // Same order as triggerRename: an invalid exclude-pattern draft pauses
        // every rename path, so report that before scope or a dry run.
        const paused = this.hasInvalidExcludePatterns();
        const scopeOut = paused
            ? null
            : scopeOutReason(file.path, file.basename, this.scopeSettings());
        // Ignored notes never get a dry run. Include/exclude misses do: the manual
        // command ignores those filters, so the dry run says whether it would rename.
        const dryRun = paused || scopeOut === 'ignored'
            ? null
            : await this.renameService.renameFromH1(file, { dryRun: true });
        const result = explainNote({
            path: file.path,
            basename: file.basename,
            scopeOut,
            dryRun,
            paused,
        });
        new Notice(result.text);
    }

    /** Manual command: only ignoreFolders applies (explicit action = consent). */
    private manualEligible(file: TFile): boolean {
        if (file.extension !== 'md') return false;
        return !isIgnoredPath(file.path, [
            this.app.vault.configDir,
            ...this.settings.ignoreFolders.map(H1AlignerPlugin.normalizeFolderEntry),
        ]);
    }

    private async triggerRename(
        file: TFile,
        manual: boolean,
        source: ActivitySource,
    ): Promise<void> {
        if (this.hasInvalidExcludePatterns()) {
            if (manual) new Notice(t('notice.invalidPatternsBlocked'));
            return;
        }
        const path = file.path;
        const outcome = await this.renameService.renameFromH1(file, {
            allowTagMove: this.allowAutoTagMove(source, file),
        });
        if (outcome.error) {
            console.error('[H1Aligner] rename failed:', outcome.error);
        }
        this.activity.record({
            ts: Date.now(),
            path,
            source,
            outcome: outcome.error
                ? 'error'
                : outcome.skipped === 'none'
                    ? 'renamed'
                    : outcome.skipped,
            newName: outcome.newName ?? undefined,
            detail: outcome.error?.message ?? formatTagMoveDetail(outcome.movedTags, outcome.staleTags),
        });
        const message = noticeFor(outcome, manual, this.settings.noticeLevel);
        if (!message) return;
        // Undo button (design doc §7): only a successful, non-skip/error
        // rename with a message earns it — the batch-apply summary and every
        // skip/error notice fall through offersUndo() and stay a plain,
        // default-duration Notice (a multi-file apply must not be one-tap
        // revertible).
        if (!offersUndo(outcome)) {
            new Notice(message);
            return;
        }
        const { record } = outcome;
        const notice = new Notice(message, 8000);
        const btn = notice.messageEl.createEl('button', {
            text: t('notice.undoButton'),
            cls: 'h1aligner-notice-undo',
        });
        btn.addEventListener('click', (evt) => {
            // Not required for correctness (see undoFromNotice's own
            // unload/identity checks) — just avoids a redundant
            // dismiss-notice reaction from whatever click listener Obsidian
            // itself binds on the notice.
            evt.stopPropagation();
            this.undoFromNotice(record, notice);
        });
        this.trackUndoNotice(notice);
    }

    /**
     * Undo-button click handler. Two independent unload-safety layers:
     *   1. `unloaded`, checked FIRST — the correctness guarantee. A notice's
     *      button listener can outlive being evicted from `undoNotices`
     *      (eviction there never calls hide()), so only this flag can be
     *      relied on to block a stale click after the plugin has unloaded.
     *   2. `undoNotices`'s cap-10 tracking (see trackUndoNotice) — UI
     *      tidiness only; onunload() hides and clears it, but that is not
     *      what makes this handler safe.
     * Compares by RECORD OBJECT IDENTITY, not TFile identity: Obsidian
     * mutates a TFile's `.path` in place on rename, so two consecutive
     * renames of the same file would fool a TFile-based comparison into
     * letting an older toast revert a newer rename. undoLastRename() re-peeks
     * and re-verifies on its own — a second line of defence, not bypassed.
     */
    private undoFromNotice(record: RenameRecord, notice: Notice): void {
        if (this.unloaded) return;
        notice.hide();
        void this.undoLastRename(record);
    }

    /**
     * UI-tidiness bookkeeping only (see `unloaded` for the correctness
     * layer): push + cap-10 shift, nothing else — no hide() on eviction, so
     * an evicted notice's button simply expires naturally after its own 8s
     * duration instead of being dismissed early.
     */
    private trackUndoNotice(notice: Notice): void {
        this.undoNotices.push(notice);
        if (this.undoNotices.length > 10) this.undoNotices.shift();
    }

    /**
     * Lock/unlock a note's `h1aligner-lock` frontmatter key. `lock` is a
     * plain boolean for the (explicit, never-toggle) file-menu items, or
     * `'toggle'` for the command-palette command. Exactly one
     * processFrontMatter write.
     */
    private async setLock(file: TFile, lock: boolean | 'toggle'): Promise<void> {
        // Cancel any pending debounced rename FIRST, unconditionally —
        // regardless of lock vs unlock. This removes the window in which a
        // debounce could fire during the await below (harmless for unlock:
        // the next trigger just reschedules); the raw-content L0 re-check in
        // rename-service.ts remains the last line of defence either way.
        this.debouncer.cancel(file);
        this.editGate.cancel(file);
        this.pendingRenameSource.delete(file);

        // Decided inside the callback from the REAL frontmatter, never from
        // metadataCache. `lock === 'toggle'` is truthy as a raw JS value, so
        // every step after this callback must read `shouldLock` — never the
        // `lock` parameter directly — or unlock would never be reachable.
        let shouldLock = false;
        try {
            await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
                const before = isLockValue(fm['h1aligner-lock']);
                shouldLock = lock === 'toggle' ? !before : lock;
                if (shouldLock) fm['h1aligner-lock'] = true;
                // Unlock deletes the key entirely rather than writing
                // false — heading.ts's raw-content LOCK_LINE only ever
                // recognises `true`, and the frontmatter stays clean.
                else delete fm['h1aligner-lock'];
            });
        } catch (err) {
            console.error('[H1Aligner] lock toggle failed:', err);
            new Notice(
                t('notice.error', {
                    message: err instanceof Error ? err.message : String(err),
                }),
            );
            // Early return: falling through would report the initial
            // shouldLock=false default as if the write had succeeded.
            return;
        }

        let message = shouldLock
            ? t('notice.locked', { name: file.basename })
            : t('notice.unlocked', { name: file.basename });
        if (!this.settings.skipIfFrontmatterLock) {
            message += ' ' + t('notice.lockDisabled');
        }
        new Notice(message);

        // 'lock-on'/'lock-off' — specifically NOT 'locked', which would
        // render identically to the existing skip-reason 'locked' in the
        // activity modal.
        this.activity.record({
            ts: Date.now(),
            path: file.path,
            source: 'manual',
            outcome: shouldLock ? 'lock-on' : 'lock-off',
        });
    }

    private batchInFlight = false;

    private async openBatchPreview(opts?: { folderPath?: string }): Promise<void> {
        if (this.batchInFlight) {
            new Notice(t('notice.batchRunning'));
            return;
        }
        this.batchInFlight = true;
        try {
            await this.runBatchPreview(opts?.folderPath);
        } finally {
            this.batchInFlight = false;
        }
    }

    private async runBatchPreview(folderPath?: string): Promise<void> {
        const previewFingerprint = this.batchSettingsFingerprint();
        const inFolder = this.app.vault
            .getMarkdownFiles()
            .filter((f) => (folderPath === undefined ? true : isUnderFolder(f.path, folderPath)));
        const scope = this.scopeSettings();
        const outOfScopeCount = countOutOfScope(inFolder, scope);
        const files = inFolder.filter((f) => isInScope(f.path, f.basename, scope));
        if (files.length > 200) {
            new Notice(t('notice.scanning', { count: files.length }));
        }
        const items: BatchItem[] = [];
        // Duplicate H1s would all "claim" the same target; only the first
        // one can actually get it, so later ones are shown as collisions.
        const claimedTargets = new Set<string>();
        let scanned = 0;
        for (const file of files) {
            // Cache-hit dry runs resolve on the microtask queue; yield a
            // macrotask periodically so the UI never freezes on big vaults.
            if (++scanned % 200 === 0) {
                await new Promise((r) => window.setTimeout(r, 0));
            }
            const outcome = await this.renameService.renameFromH1(file, { dryRun: true });
            let to = outcome.newName;
            let reason = outcome.error ? 'error' : outcome.skipped;
            let status = classifyBatchItem(outcome, false);
            if (status === 'rename' && to !== null) {
                const dir = file.parent ? file.parent.path : '';
                const key = dir + '|' + foldName(to + '.' + (file.extension || 'md'));
                if (claimedTargets.has(key)) {
                    status = 'conflict';
                    reason = 'duplicate-target';
                } else {
                    claimedTargets.add(key);
                }
            }
            items.push({
                file,
                from: file.path,
                to,
                status,
                reason,
                detail: outcome.error?.message,
                tagCount: outcome.movedTags,
            });
        }
        if (!this.isBatchPreviewCurrent(previewFingerprint)) {
            new Notice(t('notice.batchSettingsChanged'));
            return;
        }
        new BatchPreviewModal(
            this.app,
            items,
            this.canApplyBatchPreview(previewFingerprint),
            this.settings.moveTagsToFrontmatter && this.settings.bodyTagHandling !== 'keep',
            outOfScopeCount,
            async (renamable) => {
                if (!this.canApplyBatchPreview(previewFingerprint)) {
                    new Notice(this.batchPreviewBlockMessage(previewFingerprint));
                    return;
                }
                let done = 0;
                let changed = 0;
                let failed = 0;
                for (const item of renamable) {
                    if (!this.canApplyBatchPreview(previewFingerprint)) {
                        new Notice(this.batchPreviewBlockMessage(previewFingerprint));
                        return;
                    }
                    // Guard against H1s edited between preview and apply: only
                    // execute when a fresh dry run still matches what was shown.
                    const check = await this.renameService.renameFromH1(item.file, { dryRun: true });
                    if (!this.canApplyBatchPreview(previewFingerprint)) {
                        new Notice(this.batchPreviewBlockMessage(previewFingerprint));
                        return;
                    }
                    if (check.skipped !== 'none' || check.newName !== item.to) {
                        changed++;
                        continue;
                    }
                    const outcome = await this.renameService.renameFromH1(item.file, {
                        // Same "typing in progress" guard as the automatic
                        // triggers (adversarial-review finding): without it,
                        // returning to a stale batch preview and hitting
                        // Apply moments after editing a candidate note would
                        // sweep up a half-typed tag.
                        allowTagMove: this.allowAutoTagMove('batch', item.file),
                    });
                    this.activity.record({
                        ts: Date.now(),
                        path: item.from,
                        source: 'batch',
                        outcome: outcome.error
                            ? 'error'
                            : outcome.skipped === 'none'
                                ? 'renamed'
                                : outcome.skipped,
                        newName: outcome.newName ?? undefined,
                        detail: outcome.error?.message ?? formatTagMoveDetail(outcome.movedTags, outcome.staleTags),
                    });
                    if (outcome.skipped === 'none' && !outcome.error) done++;
                    else failed++;
                }
                const parts = [t('notice.batchDone', { done })];
                if (changed) parts.push(t('notice.batchChanged', { count: changed }));
                if (failed) parts.push(t('notice.batchFailed', { count: failed }));
                new Notice(parts.join(', '));
            },
            folderPath,
        ).open();
    }

    /**
     * Queued behind running renames, so the history is read once they are in
     * it. `expected` (the notice's button) undoes that rename or nothing.
     */
    private undoLastRename(expected?: RenameRecord): Promise<void> {
        return this.renameService.runExclusive(async () => {
            if (expected && this.history.peek() !== expected) {
                new Notice(t('notice.undoSuperseded'));
                return;
            }
            await this.undoNow();
        });
    }

    private async undoNow(): Promise<void> {
        let record = this.history.peek();
        if (!record) {
            new Notice(t('notice.nothingToUndo'));
            return;
        }
        // Identity check, not just path resolution: if the renamed file was
        // moved away and an unrelated note now sits at record.to, undoing
        // would rename the stranger. Unlike the occupied-name and write-
        // failure cases below (both potentially transient — retrying later
        // may succeed, so those records stay on the stack), an identity
        // mismatch can never resolve itself: that specific rename is
        // permanently un-undoable. Discard it and fall through to the next
        // record instead of leaving a single stuck entry that blocks undo
        // from ever reaching older, still-valid history beneath it.
        let file = this.app.vault.getAbstractFileByPath(record.to);
        while (!(file instanceof TFile) || (record.file !== undefined && record.file !== file)) {
            this.history.pop();
            record = this.history.peek();
            if (!record) {
                new Notice(t('notice.undoMoved'));
                return;
            }
            file = this.app.vault.getAbstractFileByPath(record.to);
        }
        // Occupancy check must be case- and NFC-insensitive (NTFS/APFS
        // resolve names that way; an index miss ≠ a free name).
        const fromName = record.from.split('/').pop() ?? record.from;
        let occupied = this.app.vault.getAbstractFileByPath(record.from) !== null;
        if (!occupied && file.parent && Array.isArray(file.parent.children)) {
            const key = foldName(fromName);
            occupied = file.parent.children.some(
                (sib) => sib !== file && foldName(sib.name) === key,
            );
        }
        if (occupied) {
            new Notice(t('notice.undoOccupied'));
            return;
        }
        try {
            await renameKeepingCase(this.app, file, record.from);
            // Pop only after success so a failed undo can be retried and
            // never silently discards (or misdirects) the history.
            this.history.pop();
            this.activity.record({
                ts: Date.now(),
                path: record.to,
                source: 'undo',
                outcome: 'renamed',
                newName: fromName.replace(/\.[^.]+$/, ''),
            });
            new Notice(t('notice.undone', { path: record.from }));
        } catch (err) {
            console.error('[H1Aligner] undo failed:', err);
            new Notice(t('notice.undoFailed'));
        }
    }

    async loadSettings(): Promise<void> {
        this.settings = normalizeSettings(await this.loadData());
    }

    async saveSettings(): Promise<void> {
        const snapshot: H1AlignerSettings = {
            ...this.settings,
            ignoreFolders: [...this.settings.ignoreFolders],
            includeFolders: [...this.settings.includeFolders],
            excludePatterns: [...this.settings.excludePatterns],
            tagsToIgnoreForMove: [...this.settings.tagsToIgnoreForMove],
        };
        const write = this.saveQueue
            .catch(() => undefined)
            .then(() => this.saveData(snapshot));
        this.saveQueue = write;
        await write;
    }

    private hasInvalidExcludePatterns(): boolean {
        return validateExcludePatterns(getExcludePatternsDraft(this.settings)).invalidPatterns.length > 0;
    }

    /** Settings that determine a batch preview's candidate set or side effects. */
    private batchSettingsFingerprint(): string {
        return batchSettingsFingerprint(this.settings);
    }

    private isBatchPreviewCurrent(previewFingerprint: string): boolean {
        return this.batchSettingsFingerprint() === previewFingerprint;
    }

    private canApplyBatchPreview(previewFingerprint: string): boolean {
        return !this.hasInvalidExcludePatterns() && this.isBatchPreviewCurrent(previewFingerprint);
    }

    private batchPreviewBlockMessage(previewFingerprint: string): string {
        return this.hasInvalidExcludePatterns()
            ? t('notice.invalidPatternsBlocked')
            : t('notice.batchSettingsChanged');
    }
}
