/**
 * E2E smoke test v0.4.0: load the REAL production bundle (main.js) with a
 * stubbed `obsidian` module and drive the plugin through its runtime paths.
 */
if (typeof global.window === 'undefined') global.window = global; // window.* timer shim
const Module = require('module');
const path = require('path');
const assert = require('assert');

// ---------- minimal DOM-ish element for Modal rendering ----------
class FakeEl {
    constructor(tag, opts) {
        this.tag = tag || 'div';
        this.text = opts && opts.text ? opts.text : '';
        this.children = [];
        this.style = {};
        this.listeners = {};
        this.attributes = {};
        this.classes = new Set();
        const self = this;
        this.classList = {
            add(...cs) { cs.forEach((c) => self.classes.add(c)); },
            remove(...cs) { cs.forEach((c) => self.classes.delete(c)); },
            contains(c) { return self.classes.has(c); },
            toggle(c, force) {
                if (force === true) self.classes.add(c);
                else if (force === false) self.classes.delete(c);
                else if (self.classes.has(c)) self.classes.delete(c);
                else self.classes.add(c);
            },
        };
    }
    createEl(tag, opts) { const el = new FakeEl(tag, opts); this.children.push(el); return el; }
    createDiv(opts) { return this.createEl('div', opts); }
    createSpan(opts) { return this.createEl('span', opts); }
    empty() { this.children = []; }
    remove() { this.children = []; this.removed = true; }
    setText(t) { this.text = t; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    addClass(...cs) { this.classList.add(...cs); }
    toggleClass(c, force) { this.classList.toggle(c, force); }
    addEventListener(evt, cb) { (this.listeners[evt] = this.listeners[evt] || []).push(cb); }
    *walk() { yield this; for (const c of this.children) yield* c.walk(); }
}

// ---------- obsidian stub ----------
class Plugin {
    constructor(app, manifest) { this.app = app; this.manifest = manifest; this._events = []; this._commands = []; }
    registerEvent(ref) { this._events.push(ref); }
    addSettingTab(tab) { this._settingTab = tab; }
    addCommand(cmd) { this._commands.push(cmd); }
    async loadData() { return this._data ?? null; }
    async saveData(d) { this._data = d; }
}
class PluginSettingTab {
    constructor(app, plugin) {
        this.app = app;
        this.plugin = plugin;
        this.containerEl = new FakeEl('div');
    }
    // Real PluginSettingTab defaults (per obsidian.d.ts): read/write
    // this.plugin.settings directly. H1AlignerSettingTab.getControlValue's
    // default branch calls super.getControlValue(key) for every key it
    // doesn't special-case, so this must exist for that path to work.
    getControlValue(key) { return this.plugin.settings[key]; }
    setControlValue(key, value) { this.plugin.settings[key] = value; }
    refreshDomState() {}
    update() {}
}
class TextAreaComponent {
    constructor(settingEl) {
        this.inputEl = new FakeEl('textarea');
        settingEl.children.push(this.inputEl);
    }
    setPlaceholder(value) { this.inputEl.placeholder = value; return this; }
    setValue(value) { this.inputEl.value = value; return this; }
    onChange(cb) { this.inputEl.onChange = cb; return this; }
}
class TextComponent {
    constructor(settingEl) {
        this.inputEl = new FakeEl('input');
        settingEl.children.push(this.inputEl);
    }
    setPlaceholder(value) { this.inputEl.placeholder = value; return this; }
    setValue(value) { this.inputEl.value = value; return this; }
    onChange(cb) { this.inputEl.onChange = cb; return this; }
}
class Setting {
    constructor(containerEl) {
        this.settingEl = new FakeEl('div');
        this.settingEl.addClass('setting-item');
        containerEl.children.push(this.settingEl);
    }
    setName(name) {
        this.name = name;
        if (!this.nameEl) {
            this.nameEl = this.settingEl.createDiv();
            this.nameEl.addClass('setting-item-name');
        }
        this.nameEl.setText(name || '');
        return this;
    }
    setDesc(desc) {
        const text = typeof desc === 'string' ? desc : '';
        this.desc = text;
        if (!this.descEl) {
            this.descEl = this.settingEl.createDiv();
            this.descEl.addClass('setting-item-description');
        }
        this.descEl.setText(text);
        return this;
    }
    setHeading() { return this; }
    addToggle() { return this; }
    addText(cb) {
        if (typeof cb === 'function') cb(new TextComponent(this.settingEl));
        return this;
    }
    addTextArea(cb) { cb(new TextAreaComponent(this.settingEl)); return this; }
    addDropdown() { return this; }
}
class Modal {
    constructor(app) { this.app = app; this.contentEl = new FakeEl('div'); }
    open() { global.__lastModal = this; this.onOpen && this.onOpen(); }
    close() { this.onClose && this.onClose(); }
}
// Minimal file-menu fakes (design doc §6): addItem(cb) hands the callback a
// MenuItem whose setTitle/setIcon/onClick each return `this` (chainable, like
// the real API) and record what was set so scenario 25d can assert on it.
class FakeMenuItem {
    setTitle(title) { this.title = title; return this; }
    setIcon(icon) { this.icon = icon; return this; }
    onClick(cb) { this.handler = cb; return this; }
}
class FakeMenu {
    constructor() { this.items = []; }
    addItem(cb) { const item = new FakeMenuItem(); cb(item); this.items.push(item); return this; }
}
const notices = [];
const noticeObjs = [];
class Notice {
    constructor(msg, duration) {
        notices.push(String(msg));
        this.messageEl = new FakeEl('div');
        this.duration = duration;
        noticeObjs.push(this);
    }
    hide() { this.hidden = true; }
}
class TAbstractFile {}
class TFile extends TAbstractFile {}
class TFolder extends TAbstractFile {}
function getLanguage() { return 'en'; }
function normalizePath(p) {
    return String(p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
}

// Stand-in for Obsidian's parseYaml: flat `key: value` lines, JSON-valued
// (quoted strings, arrays, numbers) or raw strings. Enough for title tests.
// Simplified: does NOT represent real YAML behaviour (comments, single quotes,
// block scalars, dates, syntax errors, duplicate keys) — verified on a device.
function parseYaml(text) {
    const out = {};
    for (const line of String(text).split(/\r?\n/)) {
        const m = line.match(/^([\w-]+):\s*(.*)$/);
        if (!m) continue;
        const raw = m[2].trim();
        if (raw === '') { out[m[1]] = null; continue; }
        try { out[m[1]] = JSON.parse(raw); } catch { out[m[1]] = raw; }
    }
    return out;
}

const obsidianStub = { Plugin, PluginSettingTab, Setting, Modal, Notice, TAbstractFile, TFile, TFolder, normalizePath, getLanguage, parseYaml };

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
    if (request === 'obsidian') return 'obsidian';
    return origResolve.call(this, request, ...rest);
};
require.cache['obsidian'] = { id: 'obsidian', filename: 'obsidian', loaded: true, exports: obsidianStub };

// ---------- fake app ----------
function makeFakeApp() {
    const wsHandlers = {};
    const vaultHandlers = {};
    const renameCalls = [];
    const files = new Map(); // path -> { file, content, cache }

    const app = {
        workspace: {
            on(evt, cb) { wsHandlers[evt] = cb; return { evt }; },
            getActiveFile() { return app._activeFile ?? null; },
            // Open editors: app._editors maps path -> unsaved buffer text.
            getLeavesOfType() {
                return [...(app._editors ?? new Map())].map(([p, text]) => ({
                    view: { file: { path: p }, editor: { getValue: () => text } },
                }));
            },
        },
        metadataCache: {
            on(evt, cb) { wsHandlers['cache:' + evt] = cb; return { evt }; },
            getFileCache(file) { return files.get(file.path)?.cache ?? null; },
        },
        vault: {
            configDir: '.obsidian',
            on(evt, cb) { vaultHandlers[evt] = cb; return { evt }; },
            async cachedRead(file) {
                const e = files.get(file.path);
                if (!e) throw new Error('ENOENT ' + file.path);
                return e.content;
            },
            async read(file) {
                // Always the file's current content (like a real disk read).
                const e = files.get(file.path);
                if (!e) throw new Error('ENOENT ' + file.path);
                return e.content;
            },
            async process(file, cb) {
                const e = files.get(file.path);
                if (!e) throw new Error('ENOENT ' + file.path);
                e.content = cb(e.content);
                return e.content;
            },
            getAbstractFileByPath(p) { return files.get(p)?.file ?? null; },
            getMarkdownFiles() { return [...files.values()].map((e) => e.file).filter((f) => f.extension === 'md'); },
        },
        fileManager: {
            async processFrontMatter(file, cb) {
                const e = files.get(file.path);
                if (!e) throw new Error('ENOENT ' + file.path);
                e.fm = e.fm || {};
                cb(e.fm);
            },
            async renameFile(file, newPath) {
                renameCalls.push({ from: file.path, to: newPath });
                // Capture BEFORE deleting: content must survive the rename —
                // reading files.get(newPath) here would always miss (that
                // path doesn't exist yet) and silently wipe the body.
                const oldEntry = files.get(file.path);
                files.delete(file.path);
                file.path = newPath;
                file.basename = path.basename(newPath, '.md');
                file.name = path.basename(newPath);
                files.set(newPath, {
                    file,
                    content: oldEntry ? oldEntry.content : '',
                    // The cache carries over, not null: Obsidian's
                    // metadataCache does not synchronously re-index on
                    // rename (confirmed during this feature's design
                    // research — rename does not fire a 'changed' event).
                    // The last-known cache is still contentually valid
                    // since a rename changes the path, not the file body.
                    cache: oldEntry ? oldEntry.cache : null,
                });
                vaultHandlers.rename?.(file, renameCalls.at(-1).from);
            },
        },
        _ws: wsHandlers,
        _vault: vaultHandlers,
        _renameCalls: renameCalls,
        _files: files,
    };
    return app;
}

/** A cached H1 as Obsidian reports it: text plus the offsets of its line. */
function h1Heading(content, heading) {
    const start = Math.max(content.indexOf(`# ${heading}`), 0);
    const end = start + heading.length + 2;
    return { level: 1, heading, position: { start: { offset: start }, end: { offset: end } } };
}

function addFile(app, p, content, h1InCache, frontmatter) {
    const f = new TFile();
    f.path = p;
    f.basename = path.basename(p, '.md');
    f.name = path.basename(p);
    f.extension = 'md';
    f.stat = { ctime: new Date(2026, 0, 15).getTime(), mtime: 1 };
    const dir = path.dirname(p);
    const parentPath = dir === '.' ? '/' : dir;
    f.parent = {
        path: parentPath,
        // Live-computed, like real Obsidian's TFolder.children: derived from
        // the vault's CURRENT file set (not a snapshot taken at addFile()
        // time), so later addFile()/renameFile()/_files.delete() calls in
        // the same scenario keep it correct automatically — no separate
        // bookkeeping to keep in sync, and no stale entries after a test
        // frees a name via app._files.delete().
        get children() {
            return [...app._files.values()]
                .map((e) => e.file)
                .filter((sib) => {
                    const sd = path.dirname(sib.path);
                    return (sd === '.' ? '/' : sd) === parentPath;
                });
        },
    };
    let cache = null;
    if (h1InCache || frontmatter) {
        cache = {};
        if (h1InCache) cache.headings = [h1Heading(content ?? '', h1InCache)];
        if (frontmatter) cache.frontmatter = frontmatter;
    }
    // A frontmatter `title` lives in the file content too (the plugin reads
    // the title from content, not from the cache). Written as JSON values,
    // which is valid YAML.
    let body = content ?? '';
    if (frontmatter && Object.prototype.hasOwnProperty.call(frontmatter, 'title')) {
        body = `---\ntitle: ${JSON.stringify(frontmatter.title)}\n---\n` + body;
    }
    app._files.set(p, { file: f, content: body, cache });
    return f;
}

/**
 * A local keystroke whose text is already saved and indexed: editor-change,
 * then the 'changed' event Obsidian sends after the autosave.
 */
function typeAndIndex(app, file) {
    app._ws['editor-change'](null, { file });
    indexFile(app, file);
}

/** The autosave + re-index: 'changed' carries the file's current content. */
function indexFile(app, file) {
    app._ws['cache:changed'](file, app._files.get(file.path).content, app._files.get(file.path).cache);
}

/** Change a note's title in its CONTENT only, leaving metadataCache stale. */
function setContentTitle(app, p, title) {
    const e = app._files.get(p);
    e.content = e.content.replace(/^---\ntitle: .*\n---\n/, `---\ntitle: ${JSON.stringify(title)}\n---\n`);
}

/**
 * Minimal declarative-Settings-API render engine for the fake obsidian
 * module: walks tab.getSettingDefinitions() and materializes it into
 * tab.containerEl via the same Setting/FakeEl stubs display() used to use,
 * so the same containerEl.walk() assertions still work. NOT a faithful
 * reproduction of Obsidian's real renderer (no search indexing, no
 * disabled-predicate handling) — only what this test suite's scenarios
 * actually need: control.key get/set wiring and `render` callbacks
 * (renderExcludePatterns is the one scenario 4b actually exercises).
 */
function renderDeclarativeSettings(tab) {
    tab.containerEl.empty();
    const renderItems = (items, containerEl, pruneToSettingEls = false) => {
        const kept = [];
        for (const item of items) {
            if (item.visible === false) continue;
            if (typeof item.visible === 'function' && !item.visible()) continue;
            if (item.type === 'group' || item.type === 'list') {
                if (item.heading) new Setting(containerEl).setName(item.heading).setHeading();
                // Real 1.13.7 SettingGroup.listEl: after every item.render,
                // the renderer re-parents and keeps only each item's settingEl.
                const listEl = containerEl.createDiv();
                if (item.items) renderItems(item.items, listEl, true);
                continue;
            }
            const setting = new Setting(containerEl);
            kept.push(setting.settingEl);
            if (item.name) setting.setName(item.name);
            if (item.desc) setting.setDesc(item.desc);
            if (item.render) {
                item.render(setting, { listEl: containerEl });
                continue;
            }
            const c = item.control;
            if (!c) continue;
            const currentValue = tab.getControlValue(c.key);
            if (c.type === 'toggle') {
                setting.addToggle((tg) => {
                    tg.setValue(currentValue);
                    tg.onChange((v) => tab.setControlValue(c.key, v));
                });
            } else if (c.type === 'dropdown') {
                setting.addDropdown((d) => {
                    for (const [k, label] of Object.entries(c.options || {})) d.addOption(k, label);
                    d.setValue(currentValue);
                    d.onChange((v) => tab.setControlValue(c.key, v));
                });
            } else if (c.type === 'textarea') {
                setting.addTextArea((txt) => {
                    txt.setPlaceholder(c.placeholder || '');
                    txt.setValue(String(currentValue ?? ''));
                    txt.onChange((v) => tab.setControlValue(c.key, v));
                });
            } else {
                setting.addText((txt) => {
                    txt.setPlaceholder(c.placeholder || '');
                    txt.setValue(String(currentValue ?? ''));
                    txt.onChange((v) => tab.setControlValue(c.key, v));
                });
            }
        }
        if (pruneToSettingEls) containerEl.children = kept;
    };
    renderItems(tab.getSettingDefinitions(), tab.containerEl);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Build an InlineTag whose position matches its literal place inside `body`. */
function tagAt(body, tag) {
    const offset = body.indexOf(tag);
    if (offset < 0) throw new Error(`tag ${tag} not found in body`);
    const before = body.slice(0, offset);
    const line = (before.match(/\n/g) || []).length;
    const col = offset - (before.lastIndexOf('\n') + 1);
    return {
        tag,
        position: {
            start: { line, col, offset },
            end: { line, col: col + tag.length, offset: offset + tag.length },
        },
    };
}

/** addFile() + a cache carrying both an H1 heading (with position) and inline tags. */
function addTaggedFile(app, p, h1, body, tagNames) {
    const content = `# ${h1}\n\n${body}`;
    const f = addFile(app, p, content, null);
    const headingLine = `# ${h1}`;
    const tags = tagNames.map((t) => tagAt(content, t));
    app._files.get(p).cache = {
        headings: [{
            level: 1,
            heading: h1,
            position: {
                start: { line: 0, col: 0, offset: 0 },
                end: { line: 0, col: headingLine.length, offset: headingLine.length },
            },
        }],
        tags,
    };
    return f;
}

// ---------- run ----------
(async () => {
    const bundlePath = path.resolve(process.argv[2] || 'main.js');
    const mod = require(bundlePath);
    const PluginClass = mod.default ?? mod;
    assert.equal(typeof PluginClass, 'function', 'bundle exports a plugin class');

    const app = makeFakeApp();
    const plugin = new PluginClass(app, { id: 'heading-aligner' });
    plugin.onload();
    await sleep(80); // initialize() is async behind the void boundary
    assert.ok(app._ws['file-open'], 'file-open handler registered');
    assert.ok(app._ws['editor-change'], 'editor-change handler registered');
    assert.equal(app._vault['modify'], undefined, 'no raw vault modify handler (sync/backlink writes ignored)');
    assert.equal(plugin._commands.length, 6, 'six commands registered');
    const onboarding = global.__lastModal;
    assert.ok(onboarding, 'onboarding modal shown on first run');
    // Before the user answers, automatic triggers must stay gated.
    const fgate = addFile(app, 'notes/pre-consent.md', '# Consent Gate\n', 'Consent Gate');
    app._ws['file-open'](fgate);
    await sleep(180);
    assert.equal(app._renameCalls.length, 0, 'no auto-rename before onboarding consent');
    const keepBtn = [...onboarding.contentEl.walk()].find((e) => e.tag === 'button' && e.text.includes('Keep automatic'));
    assert.ok(keepBtn, 'keep-automatic button present');
    keepBtn.listeners.click[0]();
    onboarding.close();
    await sleep(20);
    assert.equal(plugin.settings.onboardingShown, true, 'onboarding flag persisted');
    assert.equal(plugin.settings.renameTrigger, 'file-open', 'kept automatic trigger');
    console.log('✓ 1. onload：settings v2、editor-change 事件、6 個指令、onboarding 首次顯示並保存選擇');

    // --- 2: happy path via cache (file-open trigger) ---
    const fa = addFile(app, 'notes/old-name.md', '# New Title\nbody', 'New Title');
    app._ws['file-open'](fa);
    await sleep(180);
    assert.deepEqual(app._renameCalls.at(-1), { from: 'notes/old-name.md', to: 'notes/New Title.md' });
    console.log('✓ 2. file-open + debounce → 依 cache H1 改名');

    // --- 3: ignored folder ---
    let before = app._renameCalls.length;
    const fb = addFile(app, '.trash/dead.md', '# Alive\n', 'Alive');
    app._ws['file-open'](fb);
    await sleep(180);
    assert.equal(app._renameCalls.length, before, 'no rename inside .trash');
    console.log('✓ 3. ignoreFolders（.trash）→ 不改名');

    // --- 3b: includeFolders allowlist — vault root plus a numbered dotted
    // folder (the Mac-side report: "/", "04.archive" together). Restore the
    // empty allowlist afterwards so later scenarios in notes/ stay in scope.
    plugin.settings.includeFolders = ['/', '04.archive'];
    before = app._renameCalls.length;
    const fRootInc = addFile(app, 'root-include.md', '# Root Include Title\n', 'Root Include Title');
    app._ws['file-open'](fRootInc);
    await sleep(180);
    assert.deepEqual(app._renameCalls.at(-1), { from: 'root-include.md', to: 'Root Include Title.md' }, 'root-layer file is in scope when / is listed');
    const fArchInc = addFile(app, '04.archive/arch-old.md', '# Archived Include\n', 'Archived Include');
    app._ws['file-open'](fArchInc);
    await sleep(180);
    assert.deepEqual(app._renameCalls.at(-1), { from: '04.archive/arch-old.md', to: '04.archive/Archived Include.md' }, '04.archive file is in scope alongside /');
    before = app._renameCalls.length;
    const fOutInc = addFile(app, 'notes/out-of-include.md', '# Out Of Include\n', 'Out Of Include');
    app._ws['file-open'](fOutInc);
    await sleep(180);
    assert.equal(app._renameCalls.length, before, 'a folder not on the allowlist is left untouched');
    plugin.settings.includeFolders = [];
    // Undo the two allowlist renames so later undo scenarios still see the
    // original scenario-2 history entry on top of an otherwise empty stack.
    const undoAfterInclude = plugin._commands.find((c) => c.id === 'undo-last-rename');
    undoAfterInclude.callback();
    await sleep(50);
    undoAfterInclude.callback();
    await sleep(50);
    console.log('✓ 3b. includeFolders（/, 04.archive）→ 根目錄與該資料夾會改名，其他資料夾不改');

    // --- 4: daily-note default exclude pattern ---
    before = app._renameCalls.length;
    const fdaily = addFile(app, 'daily/2026-07-03.md', '# 週五工作日誌\n', '週五工作日誌');
    app._ws['file-open'](fdaily);
    await sleep(180);
    assert.equal(app._renameCalls.length, before, 'daily note untouched');
    console.log('✓ 4. 預設排除 pattern 保護 daily note（2026-07-03.md 不被改名）');

    // --- 4b: Settings validate exclude-pattern drafts inline ---
    renderDeclarativeSettings(plugin._settingTab);
    const excludeInput = [...plugin._settingTab.containerEl.walk()].find(
        (e) => e.tag === 'textarea' && e.placeholder === '^\\d{4}-\\d{2}-\\d{2}$',
    );
    assert.ok(excludeInput, 'exclude-pattern textarea rendered in Settings');
    const noticesBeforePatternEdit = notices.length;
    await excludeInput.onChange('^stable$\n[broken');
    assert.deepEqual(plugin.settings.excludePatterns, ['^\\d{4}-\\d{2}-\\d{2}$'], 'invalid draft keeps active patterns');
    assert.equal(plugin.settings.excludePatternsDraft, '^stable$\n[broken', 'invalid draft persists separately');
    assert.equal(excludeInput.attributes['aria-invalid'], 'true', 'textarea exposes invalid state');
    const settingTexts = [...plugin._settingTab.containerEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(settingTexts.some((t) => t.includes('Invalid pattern(s)')), 'inline validation message rendered');
    assert.ok(settingTexts.some((t) => t.includes('Currently active rules')), 'active rules remain visible while the draft is invalid');
    assert.equal(notices.length, noticesBeforePatternEdit, 'typing invalid patterns does not show a Notice');
    await excludeInput.onChange('^stable$');
    assert.deepEqual(plugin.settings.excludePatterns, ['^stable$'], 'valid draft becomes active');
    assert.equal(plugin.settings.excludePatternsDraft, undefined, 'valid draft clears pending state');
    assert.equal(excludeInput.attributes['aria-invalid'], 'false', 'textarea clears invalid state');
    await excludeInput.onChange('^\\d{4}-\\d{2}-\\d{2}$');
    console.log('✓ 4b. 設定頁：無效 pattern 即時 inline 驗證、保留有效規則、修正後才套用');

    // --- 4c: include/ignore overlap warning survives 1.13.7 listEl prune ---
    const prevInclude = plugin.settings.includeFolders;
    const prevIgnore = plugin.settings.ignoreFolders;
    plugin.settings.includeFolders = ['/', 'H1A-SCOPE-sub'];
    plugin.settings.ignoreFolders = ['.trash', 'H1A-SCOPE-sub'];
    renderDeclarativeSettings(plugin._settingTab);
    const conflictRow = [...plugin._settingTab.containerEl.walk()].find(
        (e) => e.classes && e.classes.has('h1aligner-scope-conflict'),
    );
    assert.ok(conflictRow, 'conflict warning settingEl is still in the DOM after listEl prune');
    assert.equal(conflictRow.classes.has('is-hidden'), false, 'overlapping folders show the conflict row');
    const conflictTexts = [...conflictRow.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(conflictTexts.some((t) => t.includes('H1A-SCOPE-sub')), 'conflict description names the overlapping folder');
    plugin.settings.includeFolders = ['/'];
    plugin.settings.ignoreFolders = ['.trash'];
    renderDeclarativeSettings(plugin._settingTab);
    const hiddenConflict = [...plugin._settingTab.containerEl.walk()].find(
        (e) => e.classes && e.classes.has('h1aligner-scope-conflict'),
    );
    assert.ok(hiddenConflict, 'conflict settingEl still exists when lists do not overlap');
    assert.equal(hiddenConflict.classes.has('is-hidden'), true, 'non-overlapping lists hide the conflict row');
    plugin.settings.includeFolders = prevInclude;
    plugin.settings.ignoreFolders = prevIgnore;
    console.log('✓ 4c. 設定頁：忽略與僅套用重疊時衝突提示仍在 settingEl 上（1.13.7 listEl 重排）');

    // --- 4d: filename preview lives on settingEl, not group.listEl ---
    renderDeclarativeSettings(plugin._settingTab);
    const previewInput = [...plugin._settingTab.containerEl.walk()].find(
        (e) => e.tag === 'input' && e.placeholder === '# My note: draft/v2',
    );
    assert.ok(previewInput, 'filename preview input rendered');
    previewInput.onChange('# Hello world');
    const previewEl = [...plugin._settingTab.containerEl.walk()].find(
        (e) => e.classes && e.classes.has('h1aligner-preview'),
    );
    assert.ok(previewEl, 'preview element is still in the DOM after listEl prune');
    assert.equal(previewEl.text, '→ Hello world.md', 'preview updates from the typed H1');
    console.log('✓ 4d. 設定頁：名稱即時預覽掛在 settingEl，listEl 重排後仍顯示');

    // --- 4e: experimental warning stays on settingEl ---
    const expWarn = [...plugin._settingTab.containerEl.walk()].find(
        (e) => e.classes && e.classes.has('h1aligner-experimental-warning'),
    );
    assert.ok(expWarn, 'experimental warning settingEl is still in the DOM after listEl prune');
    const expTexts = [...expWarn.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(expTexts.length > 0, 'experimental warning still has visible text');
    const longExpTexts = expTexts.filter((t) => t.length > 40);
    assert.equal(longExpTexts.length, 1, 'warning body is the name only — not duplicated as description');
    console.log('✓ 4e. 設定頁：實驗性功能警告掛在 settingEl，listEl 重排後仍顯示');

    // --- 5: frontmatter lock ---
    before = app._renameCalls.length;
    const flock = addFile(app, 'notes/locked.md', '# Locked Title\n', 'Locked Title', { 'h1aligner-lock': true });
    app._ws['file-open'](flock);
    await sleep(180);
    assert.equal(app._renameCalls.length, before, 'locked note untouched');
    console.log('✓ 5. frontmatter 鎖（h1aligner-lock: true）→ 不改名');

    // --- 6: no-H1 via cachedRead scan; same-name idempotent; collision ---
    before = app._renameCalls.length;
    const fc = addFile(app, 'notes/plain.md', 'no heading here\n', null);
    app._ws['file-open'](fc);
    const fd = addFile(app, 'notes/Same.md', '# Same\n', 'Same');
    app._ws['file-open'](fd);
    addFile(app, 'notes/Taken.md', '# whatever\n', 'whatever');
    const fe = addFile(app, 'notes/will-collide.md', '# Taken\n', 'Taken');
    app._ws['file-open'](fe);
    await sleep(200);
    assert.equal(app._renameCalls.length, before, 'no-h1 / same-name / collision all skipped');
    console.log('✓ 6. 無 H1、冪等、碰撞保護 → 皆不改名');

    // --- 7: manual command with trigger=manual ---
    plugin.settings.renameTrigger = 'manual';
    const ff = addFile(app, 'notes/manual.md', '# Manual Works\n', 'Manual Works');
    app._ws['file-open'](ff);
    await sleep(180);
    assert.equal(app._renameCalls.filter((c) => c.from === 'notes/manual.md').length, 0, 'auto off in manual mode');
    app._activeFile = ff;
    const cmd = plugin._commands.find((c) => c.id === 'rename-active-file-from-h1');
    assert.equal(cmd.checkCallback(true), true, 'command available');
    cmd.checkCallback(false);
    await sleep(80);
    assert.deepEqual(app._renameCalls.at(-1), { from: 'notes/manual.md', to: 'notes/Manual Works.md' });
    assert.ok(notices.some((n) => n.includes('Manual Works')), 'manual command notifies');
    console.log('✓ 7. renameTrigger=manual：file-open 不動作、手動指令改名並通知');

    // --- 8: undo last rename ---
    const undoCmd = plugin._commands.find((c) => c.id === 'undo-last-rename');
    undoCmd.callback();
    await sleep(50);
    assert.deepEqual(app._renameCalls.at(-1), { from: 'notes/Manual Works.md', to: 'notes/manual.md' });
    assert.ok(notices.some((n) => n.includes('undone')), 'undo notifies');
    console.log('✓ 8. undo 指令 → 檔名還原 notes/manual.md');

    // --- 8b: manual command bypasses exclude patterns; failed undo keeps its record ---
    app._activeFile = fdaily; // 'daily/2026-07-03.md' — excluded from AUTO renames
    assert.equal(cmd.checkCallback(true), true, 'manual command available on daily note');
    cmd.checkCallback(false);
    await sleep(80);
    assert.deepEqual(app._renameCalls.at(-1), { from: 'daily/2026-07-03.md', to: 'daily/週五工作日誌.md' });
    addFile(app, 'daily/2026-07-03.md', 'occupier\n', null); // occupy the original name
    undoCmd.callback();
    await sleep(50);
    assert.ok(notices.some((n) => n.includes('occupied')), 'undo reports occupied');
    assert.ok(app._files.has('daily/週五工作日誌.md'), 'file untouched after failed undo');
    app._files.delete('daily/2026-07-03.md'); // free the name and retry
    undoCmd.callback();
    await sleep(50);
    assert.ok(app._files.has('daily/2026-07-03.md'), 'retry succeeds — record was kept');
    console.log('✓ 8b. manual 指令可對 daily note 執行（bypass exclude）；undo 失敗保留紀錄、可重試');

    // --- 8c: undo verifies file identity, not just the path ---
    // Drain the one still-valid, older entry left on the stack after 8b
    // first: Fix A makes an invalidated TOP entry fall through to the next
    // valid entry beneath it instead of stopping (see scenario 23), so this
    // scenario — which tests the identity-rejection notice in isolation —
    // needs a stack containing ONLY the one entry it is about to corrupt.
    undoCmd.callback();
    await sleep(50);
    assert.deepEqual(
        app._renameCalls.at(-1),
        { from: 'notes/New Title.md', to: 'notes/old-name.md' },
        'setup: drain the older valid history entry so 8c starts from an empty stack',
    );
    app._activeFile = addFile(app, 'notes/idcheck.md', '# ID Check\n', 'ID Check');
    cmd.checkCallback(false);
    await sleep(80);
    assert.ok(app._files.has('notes/ID Check.md'), 'idcheck renamed');
    addFile(app, 'notes/ID Check.md', 'impostor\n', null); // unrelated new file takes the path
    const impostorFile = app._files.get('notes/ID Check.md').file;
    undoCmd.callback();
    await sleep(50);
    assert.ok(notices.some((n) => n.includes('moved or deleted')), 'undo refuses a different file at the same path');
    assert.equal(app._files.get('notes/ID Check.md').file, impostorFile, 'impostor untouched');
    console.log('✓ 8c. undo 身分驗證：路徑被別的檔案占據時拒絕回退');

    // --- 9: edit trigger — active file only, debounce coalescing, mode-switch cancels ---
    plugin.settings.renameTrigger = 'edit';
    plugin.settings.editDebounceMs = 120;
    const fedit = addFile(app, 'notes/editing.md', '# Edited Title\n', 'Edited Title');
    app._activeFile = fedit;
    typeAndIndex(app, fedit);
    await sleep(60);
    typeAndIndex(app, fedit); // re-typing resets the timer
    await sleep(60);
    assert.equal(app._renameCalls.filter((c) => c.from === 'notes/editing.md').length, 0, 'debounce still pending');
    await sleep(100);
    assert.deepEqual(app._renameCalls.at(-1), { from: 'notes/editing.md', to: 'notes/Edited Title.md' });
    // trigger switched while a timer is pending → fire-time re-check cancels it
    const fswitch = addFile(app, 'notes/switching.md', '# Switched Away\n', 'Switched Away');
    app._activeFile = fswitch;
    typeAndIndex(app, fswitch);
    plugin.settings.renameTrigger = 'manual';
    await sleep(200);
    assert.equal(app._renameCalls.filter((c) => c.from === 'notes/switching.md').length, 0, 'pending timer dropped after mode switch');
    console.log('✓ 9. edit 觸發：editor-change（本地輸入限定，Sync/backlink 寫入不觸發）、debounce 重置、切換模式取消 pending');

    // --- 9b: 'both' trigger — file-open AND editor-change both rename ---
    plugin.settings.renameTrigger = 'both';
    const fboth1 = addFile(app, 'notes/both-open.md', '# Both Open\n', 'Both Open');
    app._ws['file-open'](fboth1);
    await sleep(180);
    assert.ok(app._files.has('notes/Both Open.md'), 'both: file-open renames');
    const fboth2 = addFile(app, 'notes/both-edit.md', '# Both Edit\n', 'Both Edit');
    plugin.settings.editDebounceMs = 120;
    typeAndIndex(app, fboth2);
    await sleep(250);
    assert.ok(app._files.has('notes/Both Edit.md'), 'both: editor-change renames');
    console.log('✓ 9b. both 模式：開檔與編輯後兩種事件都會改名');

    // --- 9c: 'leave' trigger — renames the note you switched AWAY from ---
    plugin.settings.renameTrigger = 'leave';
    const fl = addFile(app, 'notes/leave-me.md', '# Left Behind\n', 'Left Behind');
    app._ws['file-open'](fl); // becomes the active note
    await sleep(180);
    assert.ok(app._files.has('notes/leave-me.md'), 'leave: current note untouched while open');
    const felse = addFile(app, 'notes/elsewhere.md', '# elsewhere\n', 'elsewhere');
    app._ws['file-open'](felse); // switching away → previous note renames
    await sleep(180);
    assert.ok(app._files.has('notes/Left Behind.md'), 'leave: previous note renamed after switching away');
    plugin.settings.renameTrigger = 'file-open';
    console.log('✓ 9c. leave 模式：正在看的檔案不動，切走後前一個檔案改名');

    // --- 10: BOM safety ---
    plugin.settings.renameTrigger = 'file-open';
    before = app._renameCalls.length;
    const fbom = addFile(app, 'notes/bom.md', '﻿---\n# TODO add tags\ntitle: x\n---\nplain body\n', null);
    app._ws['file-open'](fbom);
    await sleep(180);
    assert.equal(app._renameCalls.filter((c) => c.from === 'notes/bom.md').length, 0, 'BOM frontmatter comment not adopted');
    const fbom2 = addFile(app, 'notes/bom2.md', '﻿# BOM Title\n', null);
    app._ws['file-open'](fbom2);
    await sleep(180);
    assert.deepEqual(app._renameCalls.at(-1), { from: 'notes/bom2.md', to: 'notes/BOM Title.md' });
    console.log('✓ 10. BOM 檔案：不誤抓 YAML 註解、真 H1 正常改名');

    // --- 11: 255-byte NAME_MAX ---
    const flong = addFile(app, 'notes/long.md', null, '標'.repeat(150));
    app._ws['file-open'](flong);
    await sleep(180);
    const longCall = app._renameCalls.find((c) => c.from === 'notes/long.md');
    assert.ok(longCall, 'long CJK title renamed');
    assert.ok(Buffer.byteLength(path.basename(longCall.to), 'utf8') <= 255, 'fits NAME_MAX');
    console.log('✓ 11. 150 字 CJK 標題 → 檔名 ≤ 255 bytes（APFS/ext4 安全）');

    // --- 12: name template ---
    plugin.settings.nameTemplate = '{{date}} {{h1}}';
    const ftpl = addFile(app, 'notes/tpl.md', '# Meeting\n', 'Meeting');
    app._ws['file-open'](ftpl);
    await sleep(180);
    assert.deepEqual(app._renameCalls.at(-1), { from: 'notes/tpl.md', to: 'notes/2026-01-15 Meeting.md' });
    plugin.settings.nameTemplate = '{{h1}}';
    console.log('✓ 12. 檔名模板 {{date}} {{h1}} → 2026-01-15 Meeting.md（用檔案建立日，冪等）');

    // --- 13: invalid exclude-pattern drafts block all writes but keep preview available ---
    plugin.settings.excludePatternsDraft = '[broken';
    const finvalid = addFile(app, 'notes/invalid-config.md', '# Must Stay\n', 'Must Stay');
    before = app._renameCalls.length;
    app._ws['file-open'](finvalid);
    await sleep(180);
    assert.equal(app._renameCalls.length, before, 'invalid pattern draft blocks automatic renames');
    app._activeFile = finvalid;
    cmd.checkCallback(false);
    await sleep(80);
    assert.equal(app._renameCalls.length, before, 'invalid pattern draft blocks manual renames');
    const batchCmd = plugin._commands.find((c) => c.id === 'batch-preview-renames');
    batchCmd.callback();
    await sleep(120);
    const invalidModal = global.__lastModal;
    const invalidTexts = [...invalidModal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(invalidTexts.some((t) => t.includes('Fix the invalid exclude patterns')), 'preview explains that writes are paused');
    const blockedApply = [...invalidModal.contentEl.walk()].find((e) => e.tag === 'button' && e.text.startsWith('Apply'));
    assert.equal(blockedApply.disabled, true, 'apply is disabled while the pattern draft is invalid');
    assert.equal(blockedApply.attributes['aria-disabled'], 'true', 'disabled apply exposes its state to assistive technology');
    invalidModal.close();
    delete plugin.settings.excludePatternsDraft;
    console.log('✓ 13. 無效排除規則草稿：仍可預覽，但自動、手動與批次改名都被安全暫停');

    // --- 14: batch dry-run preview + grouped apply ---
    const fb1 = addFile(app, 'batch/a.md', '# Alpha Report\n', 'Alpha Report');
    const fb2 = addFile(app, 'batch/b.md', '# Beta Report\n', 'Beta Report');
    const fbConflict = addFile(app, 'batch/duplicate.md', '# Alpha Report\n', 'Alpha Report');
    addFile(app, 'batch/c.md', 'no h1\n', null);
    batchCmd.callback();
    await sleep(120);
    const modal = global.__lastModal;
    assert.ok(modal, 'batch modal opened');
    const texts = [...modal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(texts.some((t) => t.includes('batch/a.md → Alpha Report.md')), 'dry-run lists a.md');
    const oosLine = texts.find((t) => /note\(s\) are outside the current folder\/pattern filters/.test(t));
    assert.ok(oosLine, 'vault-wide preview reports an out-of-scope count (ignored/not-included/exclude)');
    // Asserting the number (not just the sentence) is what catches an out-of-scope note
    // leaking into the rows: the Skipped group shows counts, never paths.
    const expectedOos = app.vault
        .getMarkdownFiles()
        .filter((f) => f.path.startsWith('.trash/') || /^\d{4}-\d{2}-\d{2}$/.test(f.basename)).length;
    assert.ok(expectedOos >= 1, 'setup: the vault holds out-of-scope notes');
    assert.equal(Number.parseInt(oosLine, 10), expectedOos, 'the out-of-scope count equals the ignored + date-named notes in the vault');
    assert.ok(!texts.some((t) => t.includes('.trash/')), 'out-of-scope files are counted, not listed as skipped rows');
    assert.ok(texts.some((t) => t.startsWith('Rename (')), 'renames have their own review group');
    assert.ok(texts.some((t) => t.startsWith('Conflicts (')), 'conflicts have their own review group');
    assert.ok(texts.some((t) => t.startsWith('Skipped (')), 'skips have their own review group');
    assert.ok(texts.some((t) => t.includes('Duplicate target in this batch')), 'duplicate targets explain the conflict');
    const applyBtn = [...modal.contentEl.walk()].find((e) => e.tag === 'button' && e.text.startsWith('Apply'));
    assert.ok(applyBtn, 'apply button present');
    plugin.settings.excludePatterns = ['^a$'];
    applyBtn.listeners.click[0]();
    await sleep(100);
    assert.ok(app._files.has('batch/a.md') && app._files.has('batch/b.md'), 'changed settings prevent applying a stale preview');
    assert.ok(notices.some((n) => n.includes('settings changed since this preview')), 'stale preview explains why apply stopped');
    plugin.settings.excludePatterns = ['^\\d{4}-\\d{2}-\\d{2}$'];
    batchCmd.callback();
    await sleep(120);
    const refreshedModal = global.__lastModal;
    const refreshedApply = [...refreshedModal.contentEl.walk()].find(
        (e) => e.tag === 'button' && e.text.startsWith('Apply'),
    );
    assert.ok(refreshedApply, 'fresh preview restores apply');
    refreshedApply.listeners.click[0]();
    await sleep(150);
    assert.ok(app._files.has('batch/Alpha Report.md') && app._files.has('batch/Beta Report.md'), 'batch applied');
    assert.equal(fbConflict.path, 'batch/duplicate.md', 'batch conflict stays untouched');
    assert.ok(!app._files.has('batch/c.md') || app._files.get('batch/c.md'), 'no-h1 file untouched');
    assert.ok(app._renameCalls.some((c) => c.from === 'batch/a.md') && app._renameCalls.some((c) => c.from === 'batch/b.md'), 'both batch files renamed');
    assert.ok(app._renameCalls.every((c) => c.from !== 'batch/c.md'), 'skip stays skipped');
    assert.ok(notices.some((n) => n.includes('batch renamed')), 'batch summary notice');
    console.log('✓ 14. 批次 dry-run 預覽依可改名、衝突、略過分流 → 設定變更拒絕舊預覽，Apply 只改可改名項目');

    // --- 15: v1 data migration on load ---
    const app2 = makeFakeApp();
    const plugin2 = new PluginClass(app2, { id: 'heading-aligner' });
    plugin2._data = { renameOnFileOpen: false, showNoticeOnRename: true, skipIfFrontmatterLock: false };
    plugin2.onload();
    await sleep(80);
    assert.equal(plugin2.settings.renameTrigger, 'manual', 'v1 renameOnFileOpen=false → manual');
    assert.equal(plugin2.settings.noticeLevel, 'all', 'v1 showNoticeOnRename=true → all');
    assert.equal(plugin2.settings.skipIfFrontmatterLock, true, 'v1 meaningless lock=false → new default true');
    const app3 = makeFakeApp();
    const plugin3 = new PluginClass(app3, { id: 'heading-aligner' });
    plugin3._data = { onboardingShown: true };
    global.__lastModal = null;
    plugin3.onload();
    await sleep(80);
    assert.equal(global.__lastModal, null, 'onboarding not shown again once flagged');
    console.log('✓ 15. v1 data.json 遷移正確；onboardingShown=true 不再顯示 onboarding');

    // --- 16: aliases + activity log ---
    plugin.settings.preserveOldNameAsAlias = true;
    const fal = addFile(app, 'notes/alias-src.md', '# Alias Target\n', 'Alias Target');
    app._ws['file-open'](fal);
    await sleep(180);
    assert.ok(app._files.has('notes/Alias Target.md'), 'alias case renamed');
    const fmEntry = app._files.get('notes/Alias Target.md').fm;
    assert.deepEqual(fmEntry.aliases, ['alias-src'], 'old basename preserved as alias');
    plugin.settings.preserveOldNameAsAlias = false;
    const actCmd = plugin._commands.find((c) => c.id === 'show-activity');
    actCmd.callback();
    await sleep(20);
    const actModal = global.__lastModal;
    const actTexts = [...actModal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(actTexts.some((t) => t.includes('notes/alias-src.md') && t.includes('Alias Target')), 'activity lists the rename');
    assert.ok(actTexts.some((t) => t.includes('[file-open]')), 'activity records the trigger source');
    console.log('✓ 16. aliases：舊檔名寫入 frontmatter；activity 紀錄含來源與結果');

    // --- 17: unload cancels pending debounce ---
    const fg = addFile(app, 'notes/pending.md', '# Pending Rename\n', 'Pending Rename');
    app._ws['file-open'](fg);
    plugin.onunload();
    await sleep(180);
    assert.equal(app._renameCalls.filter((c) => c.from === 'notes/pending.md').length, 0, 'no rename after unload');
    console.log('✓ 17. onunload 取消未觸發的 debounce → 卸載後不再改名');

    // --- 18: experimental tag move — main.ts wiring (adversarial-review findings) ---
    plugin.settings.moveTagsToFrontmatter = true;
    plugin.settings.bodyTagHandling = 'remove-hash';

    // 18a: edit-triggered rename must NEVER move tags, even though the H1
    // still differs from the basename (so the rename itself does fire).
    plugin.settings.renameTrigger = 'edit';
    plugin.settings.editDebounceMs = 60;
    const ftagEdit = addTaggedFile(app, 'notes/tag-edit-src.md', 'Tag Edit Target', 'text #keepme here', ['#keepme']);
    app._activeFile = ftagEdit;
    typeAndIndex(app, ftagEdit);
    await sleep(140);
    assert.ok(app._files.has('notes/Tag Edit Target.md'), 'edit trigger still renames by H1');
    const editedEntry = app._files.get('notes/Tag Edit Target.md');
    assert.ok(editedEntry.content.includes('#keepme'), 'edit-triggered rename never moves tags — body untouched');
    assert.ok(!editedEntry.fm || !editedEntry.fm.tags, 'edit-triggered rename writes no frontmatter tags');
    console.log('✓ 18a. edit 觸發：H1 驅動的改名照常執行，但 tag 搬移的安全閘門擋下（main.ts allowTagMove 接線）');

    // 18b: file-open trigger with no recent edit → tag DOES move, and the
    // activity log records the formatted detail ('+1 tags').
    plugin.settings.renameTrigger = 'file-open';
    const ftagOpen = addTaggedFile(app, 'notes/tag-open-src.md', 'Tag Open Target', 'text #moveme here', ['#moveme']);
    app._ws['file-open'](ftagOpen);
    await sleep(180);
    assert.ok(app._files.has('notes/Tag Open Target.md'), 'file-open trigger renames by H1');
    const openedEntry = app._files.get('notes/Tag Open Target.md');
    assert.ok(!openedEntry.content.includes('#moveme') && openedEntry.content.includes('moveme'), 'remove-hash strips # but keeps the word');
    assert.ok(openedEntry.fm && openedEntry.fm.tags && openedEntry.fm.tags.includes('moveme'), 'tag written into frontmatter');
    actCmd.callback();
    await sleep(20);
    const tagActTexts = [...global.__lastModal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(tagActTexts.some((t) => t.includes('Tag Open Target') && t.includes('+1 tags')), 'activity log shows the tagMoveDetail formatted string');
    console.log('✓ 18b. file-open 觸發（未在打字中）：tag 正確搬移，activity log 顯示 +1 tags');

    // 18c: batch apply must honour the SAME "typing in progress" guard as
    // every other trigger (adversarial-review finding — this was the actual
    // bug: batch apply used to call renameFromH1() with no options at all,
    // so allowTagMove silently defaulted to true regardless of a moments-ago edit).
    plugin.settings.renameTrigger = 'file-open';
    // Generous window: the batch scan below walks every file accumulated
    // across this whole suite before Apply even runs, which on its own can
    // take longer than a short debounce — a tight window would let the
    // guard "pass" this test for the wrong reason (elapsed, not enforced).
    plugin.settings.editDebounceMs = 30_000;
    const ftagBatch = addTaggedFile(app, 'batch/tag-guard-src.md', 'Tag Guard Renamed', 'text #halftype here', ['#halftype']);
    typeAndIndex(app, ftagBatch); // marks it "just edited" — no rename fires from this alone (trigger is file-open)
    batchCmd.callback();
    await sleep(120);
    const guardApply = [...global.__lastModal.contentEl.walk()].find((e) => e.tag === 'button' && e.text.startsWith('Apply'));
    assert.ok(guardApply, 'batch apply button present for the tag-guard candidate');
    guardApply.listeners.click[0]();
    await sleep(150);
    assert.ok(app._files.has('batch/Tag Guard Renamed.md'), 'batch apply still renames by H1');
    const batchGuardEntry = app._files.get('batch/Tag Guard Renamed.md');
    assert.ok(batchGuardEntry.content.includes('#halftype'), 'batch apply honours the typing-in-progress guard — body untouched');
    assert.ok(!batchGuardEntry.fm || !batchGuardEntry.fm.tags, 'batch apply honours the typing-in-progress guard — no frontmatter tags written');
    console.log('✓ 18c. batch apply：套用前一刻剛編輯過的候選檔案，tag 搬移比照其他觸發路徑被安全閘門擋下（修正繞過漏洞）');

    plugin.settings.moveTagsToFrontmatter = false;
    plugin.settings.bodyTagHandling = 'keep';

    // --- 19: 'leave' race — switching straight back to the note you just
    // left, before its debounced rename fires, must NOT rename the note
    // currently being viewed (bug fix #1 regression). Opening a DIFFERENT
    // file schedules a 'leave' rename keyed by the PATH being left; switching
    // back to that file is a file-open event for a DIFFERENT path (whatever
    // was active in between), so it does not cancel the already-pending
    // timer — only the fire-time getActiveFile() re-check can still catch it.
    plugin.settings.renameTrigger = 'leave';
    plugin.settings.fileOpenDebounceMs = 150;
    const fLeaveAnchor = addFile(app, 'notes/leave-anchor.md', '# Leave Anchor\n', 'Leave Anchor');
    app._activeFile = fLeaveAnchor;
    app._ws['file-open'](fLeaveAnchor); // establish a known "previous" file
    await sleep(200);
    const fLeaveRace = addFile(app, 'notes/leave-race.md', '# Leave Race\n', 'Leave Race');
    app._activeFile = fLeaveRace;
    app._ws['file-open'](fLeaveRace); // switch to the race file (schedules the anchor's own, unrelated leave-rename)
    await sleep(200);
    before = app._renameCalls.length;
    app._activeFile = fLeaveAnchor;
    app._ws['file-open'](fLeaveAnchor); // leave the race file → schedules renaming it after 150ms
    await sleep(50);
    app._activeFile = fLeaveRace;
    app._ws['file-open'](fLeaveRace); // switch straight back before that 150ms timer fires
    await sleep(220); // well past the 150ms — the pending timer has fired by now
    assert.equal(
        app._renameCalls.filter((c) => c.from === 'notes/leave-race.md').length,
        0,
        "leave: a pending rename of the note just left must be skipped once the user switched straight back to it before the timer fired (bug #1 regression — without the fire-time getActiveFile() re-check this renames the note currently on screen)",
    );
    assert.ok(app._files.has('notes/leave-race.md'), 'race file untouched — still at its original path');
    plugin.settings.fileOpenDebounceMs = 100;
    plugin.settings.renameTrigger = 'file-open';
    console.log("✓ 19. leave 模式競態：debounce 尚未觸發前切回原筆記 → 不改名目前正在看的筆記（bug #1 回歸測試）");

    // --- 20: 'both' race — a file-open event on a file that already has a
    // PENDING edit-sourced schedule for the same path (e.g. refocusing a
    // second pane on the note you're mid-typing in) must NOT replace the
    // long edit-pause debounce with the much shorter file-open delay (bug
    // fix #2 regression — pendingRenameSource lets scheduleRename tell them
    // apart and drop the file-open reschedule instead of cutting the window
    // short).
    plugin.settings.renameTrigger = 'both';
    plugin.settings.editDebounceMs = 300;
    plugin.settings.fileOpenDebounceMs = 60;
    const fBothGuard = addFile(app, 'notes/both-guard.md', '# Both Guard Renamed\n', 'Both Guard Renamed');
    typeAndIndex(app, fBothGuard); // mid-edit: schedules a 300ms edit-sourced rename
    await sleep(40);
    app._ws['file-open'](fBothGuard); // refocus / second pane on the SAME file, still mid-edit
    await sleep(100); // > fileOpenDebounceMs (60ms) but well under editDebounceMs (300ms)
    assert.equal(
        app._renameCalls.filter((c) => c.from === 'notes/both-guard.md').length,
        0,
        'both: a same-file file-open event must not cut the pending edit debounce short with the shorter file-open delay (bug #2 regression)',
    );
    await sleep(250); // now past the original 300ms edit debounce
    assert.deepEqual(
        app._renameCalls.at(-1),
        { from: 'notes/both-guard.md', to: 'notes/Both Guard Renamed.md' },
        'the original edit-sourced debounce still fires undisturbed on its own schedule',
    );
    plugin.settings.fileOpenDebounceMs = 100;
    plugin.settings.editDebounceMs = 2000;
    plugin.settings.renameTrigger = 'file-open';
    console.log("✓ 20. both 模式競態：同檔案 file-open 不會截斷正在等待的 edit debounce（bug #2 回歸測試）");

    // --- 21: batch-apply race guards — an H1 edited between preview
    // generation and clicking Apply must abort that one item (counted as
    // "changed"), never rename it onto the stale preview target, and leave
    // an unaffected sibling in the same batch to apply normally; a real
    // write failure on another item is counted as "failed", not silently
    // swallowed. Both notices are asserted on the SAME apply.
    const fStaleA = addFile(app, 'batch/stale-a.md', '# Stale Original\n', 'Stale Original');
    const fStaleB = addFile(app, 'batch/stale-b.md', '# Stale Sibling\n', 'Stale Sibling');
    const fFailC = addFile(app, 'batch/fail-c.md', '# Fail C Renamed\n', 'Fail C Renamed');
    batchCmd.callback();
    await sleep(150);
    const staleModal = global.__lastModal;
    const staleTexts = [...staleModal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(staleTexts.some((t) => t.includes('batch/stale-a.md → Stale Original.md')), 'preview captured the H1 as it was at scan time');
    // The user edits stale-a's H1 AFTER the preview was generated but
    // BEFORE clicking Apply — the fresh per-item dry run inside Apply must
    // notice the target no longer matches and abort just this item.
    app._files.get('batch/stale-a.md').cache.headings[0].heading = 'Stale Edited';
    app._files.get('batch/stale-a.md').content = '# Stale Edited\n';
    // A real filesystem write failure on fail-c — undetectable by the dry-run
    // pre-check (dryRun never calls renameFile), so it must surface as the
    // separate "failed" counter, not as "changed".
    const originalRenameFile = app.fileManager.renameFile;
    app.fileManager.renameFile = async (file, newPath) => {
        if (file.path === 'batch/fail-c.md') throw new Error('simulated filesystem write failure');
        return originalRenameFile(file, newPath);
    };
    const staleApply = [...staleModal.contentEl.walk()].find((e) => e.tag === 'button' && e.text.startsWith('Apply'));
    assert.ok(staleApply, 'apply button present for the stale/fail batch');
    const noticesBeforeStaleApply = notices.length;
    staleApply.listeners.click[0]();
    await sleep(200);
    app.fileManager.renameFile = originalRenameFile;
    assert.ok(!app._files.has('batch/Stale Original.md'), 'the edited candidate is NOT renamed onto the stale preview target');
    assert.ok(app._files.has('batch/stale-a.md'), 'the edited candidate stays at its original path — Apply aborted it rather than overwriting with a stale name');
    assert.ok(app._files.has('batch/Stale Sibling.md'), 'an unaffected sibling in the same batch still applies normally');
    assert.ok(app._files.has('batch/fail-c.md'), 'the write-failure candidate stays at its original path — the failed rename never took effect');
    const staleNotices = notices.slice(noticesBeforeStaleApply);
    assert.ok(staleNotices.some((n) => n.includes('changed since preview')), 'apply notice reports the H1-changed-since-preview count');
    assert.ok(staleNotices.some((n) => n.includes('skipped/failed')), 'apply notice reports the real write-failure count separately (failed-item counter)');
    console.log("✓ 21. batch apply 競態閘門：預覽後 H1 被編輯的項目中止且不誤改名、同批次其他項目照常套用；真實寫入失敗計入 failed 並個別通知");

    // --- 22: undo's occupancy check is case- and NFC-insensitive via a
    // file.parent.children sibling scan (exercised now that addFile()
    // populates .children like real Obsidian's TFolder does). An
    // NFD-encoded sibling name folds to the same key as the NFC original —
    // an exact-path lookup misses it, but the sibling scan must not.
    plugin.settings.renameTrigger = 'file-open';
    const NFC_E = 'é'; // 'é', precomposed
    const NFD_E = 'é'; // 'e' + combining acute accent — same glyph, different code units
    const origBase = 'caf' + NFC_E; // "café" (NFC)
    const foldedSiblingBase = 'caf' + NFD_E; // visually "café" too, but NFD-encoded
    assert.notEqual(origBase, foldedSiblingBase, 'sanity: the NFC and NFD forms are literally different strings');
    const fFold = addFile(app, `notes/${origBase}.md`, '# Folded Target\n', 'Folded Target');
    app._ws['file-open'](fFold);
    await sleep(180);
    assert.ok(app._files.has('notes/Folded Target.md'), 'setup: café.md renamed to Folded Target.md');
    // A sibling appears at an NFD-encoded name — a different literal path,
    // so the exact getAbstractFileByPath lookup on the original path misses it.
    addFile(app, `notes/${foldedSiblingBase}.md`, 'occupier\n', null);
    assert.equal(app.vault.getAbstractFileByPath(`notes/${origBase}.md`), null, 'sanity: exact-path index misses the NFD sibling (different code units)');
    const noticesBeforeFoldUndo = notices.length;
    undoCmd.callback();
    await sleep(50);
    assert.ok(
        notices.slice(noticesBeforeFoldUndo).some((n) => n.includes('occupied')),
        'undo refuses: an NFC/case-folded sibling occupies the target name (undoLastRename sibling scan)',
    );
    assert.ok(app._files.has('notes/Folded Target.md'), 'undo aborted — file stays at its renamed path, not moved back onto the occupied name');
    console.log("✓ 22. undo NFC/大小寫不敏感佔用檢查：file.parent.children 掃描擋下回退（folded 同名 sibling 存在）");

    // --- 23: undo skips an invalidated TOP history entry and falls through
    // to the next, still-valid, OLDER entry instead of getting permanently
    // stuck (Fix A regression — previously a single invalidated top entry
    // stayed on top of the stack forever, blocking undo from ever reaching
    // anything beneath it). Isolated fresh app/plugin so the history stack
    // contains ONLY the two entries this scenario builds.
    const app4 = makeFakeApp();
    const plugin4 = new PluginClass(app4, { id: 'heading-aligner' });
    plugin4._data = { onboardingShown: true };
    plugin4.onload();
    await sleep(80);
    const undoCmd4 = plugin4._commands.find((c) => c.id === 'undo-last-rename');

    const fUndoA = addFile(app4, 'notes/undo-a.md', '# Undo A Renamed\n', 'Undo A Renamed');
    app4._ws['file-open'](fUndoA);
    await sleep(180);
    assert.ok(app4._files.has('notes/Undo A Renamed.md'), 'setup: undo-a renamed — the OLDER history entry');

    const fUndoB = addFile(app4, 'notes/undo-b.md', '# Undo B Renamed\n', 'Undo B Renamed');
    app4._ws['file-open'](fUndoB);
    await sleep(180);
    assert.ok(app4._files.has('notes/Undo B Renamed.md'), 'setup: undo-b renamed — the TOP (newer) history entry');

    // Invalidate the TOP entry's identity: remove the TFile the rename
    // service captured, and put an UNRELATED new TFile at the exact same
    // path — path resolution still succeeds but now returns a different
    // TFile object, so undo's identity check must reject it.
    app4._files.delete('notes/Undo B Renamed.md');
    const impostor = addFile(app4, 'notes/Undo B Renamed.md', 'impostor body\n', null);
    assert.notEqual(
        app4._files.get('notes/Undo B Renamed.md').file,
        fUndoB,
        'sanity: the impostor is a different TFile object than the one originally renamed',
    );

    const noticesBeforeFirstUndo4 = notices.length;
    undoCmd4.callback();
    await sleep(50);
    assert.ok(
        !notices.slice(noticesBeforeFirstUndo4).some((n) => n.includes('moved or deleted')),
        'undo does not report "moved" for the invalid top entry — it fell through to the older valid entry instead of getting stuck',
    );
    assert.deepEqual(
        app4._renameCalls.at(-1),
        { from: 'notes/Undo A Renamed.md', to: 'notes/undo-a.md' },
        'undo skipped the invalid TOP entry and undid the next, still-valid entry beneath it',
    );
    assert.ok(app4._files.has('notes/undo-a.md'), 'the older, still-valid entry was successfully undone');
    assert.equal(
        app4._files.get('notes/Undo B Renamed.md').file,
        impostor,
        'the impostor sitting at the invalidated path is left completely untouched',
    );

    // The invalid entry must be gone for good — a second undo call must not
    // retry it (the stack now holds nothing else, so nothing should happen).
    const renameCallCountAfterFirstUndo4 = app4._renameCalls.length;
    undoCmd4.callback();
    await sleep(50);
    assert.equal(
        app4._renameCalls.length,
        renameCallCountAfterFirstUndo4,
        'second undo call touches nothing — the invalidated entry is gone from the stack for good, not retried',
    );
    console.log('✓ 23. undo 遇到堆疊頂端身分驗證失敗的紀錄時，跳過並改復原下一筆較舊但仍有效的紀錄，而非卡死（Fix A 回歸測試）');

    // --- 24: a file renamed (manual command, batch apply, or externally) while
    // its debounce is pending must not leave a pendingRenameSource entry that
    // blocks a later file reusing the OLD path (Fix B regression; the
    // bookkeeping is keyed by the TFile object). Isolated fresh app/plugin.
    const app5 = makeFakeApp();
    const plugin5 = new PluginClass(app5, { id: 'heading-aligner' });
    plugin5._data = { onboardingShown: true };
    plugin5.onload();
    await sleep(80);
    plugin5.settings.renameTrigger = 'edit';
    plugin5.settings.editDebounceMs = 150;
    const cmd5 = plugin5._commands.find((c) => c.id === 'rename-active-file-from-h1');

    const fOrphan = addFile(app5, 'notes/orphan-src.md', '# Orphan Target\n', 'Orphan Target');
    typeAndIndex(app5, fOrphan); // schedules a 150ms edit-sourced rename keyed by 'notes/orphan-src.md'
    await sleep(50); // well before the 150ms debounce fires

    // Simulate the file being renamed out from under the pending debounce —
    // here via this plugin's OWN manual command, the exact case named in the
    // fix's rationale (batch apply / external rename are the same shape).
    app5._activeFile = fOrphan;
    assert.equal(cmd5.checkCallback(true), true, 'manual command available on the file with a pending debounce');
    cmd5.checkCallback(false);
    await sleep(80);
    assert.deepEqual(
        app5._renameCalls.at(-1),
        { from: 'notes/orphan-src.md', to: 'notes/Orphan Target.md' },
        'manual command renamed the file while the automatic edit-debounce was still pending',
    );
    const renameCallCountBeforeFire5 = app5._renameCalls.length;

    // Let the original 150ms edit-debounce fire now (well past 150ms total
    // elapsed since it was scheduled). The file is already correctly named,
    // so this must be a harmless no-op — never a crash, never a wrong rename.
    await sleep(150);
    assert.equal(
        app5._renameCalls.length,
        renameCallCountBeforeFire5,
        'the stale debounce firing after the manual rename is a no-op — the file already matches its H1, so no crash and no incorrect extra rename',
    );

    // The critical proof: a BRAND NEW file reusing the exact OLD path string
    // must get a completely normal schedule+fire cycle. Without the fix, the
    // fire-time cleanup above deleted the wrong map key, so the
    // pendingRenameSource entry set at 'notes/orphan-src.md' → 'edit' was
    // NEVER removed — a later file-open-sourced schedule for that same path
    // hits the file-open/edit conflict guard and is silently dropped forever.
    plugin5.settings.renameTrigger = 'file-open';
    plugin5.settings.fileOpenDebounceMs = 100;
    const fReused = addFile(app5, 'notes/orphan-src.md', '# Reused Path Renamed\n', 'Reused Path Renamed');
    app5._ws['file-open'](fReused);
    await sleep(180);
    assert.ok(
        app5._files.has('notes/Reused Path Renamed.md'),
        'a new file reusing the OLD path string still gets a normal schedule+fire cycle — no permanently-orphaned pendingRenameSource entry silently blocks it (Fix B regression)',
    );
    console.log('✓ 24. 檔案在 debounce 尚未觸發前被改名（手動指令/外部）→ fire-time 清理仍對齊排程時的路徑，不留下永久孤兒項目擋住之後重用該路徑字串的正常改名（Fix B 回歸測試）');

    // --- 25: toggle-lock-active-file — TOGGLE semantics decided from the
    // REAL frontmatter inside processFrontMatter (never metadataCache). Lock
    // writes true; unlock DELETES the key (never writes false); activity
    // outcomes are the feature-specific 'lock-on'/'lock-off' strings (never
    // 'locked' — that would collide with the existing skip-reason display).
    const lockCmd = plugin._commands.find((c) => c.id === 'toggle-lock-active-file');
    assert.ok(lockCmd, 'toggle-lock-active-file command registered');
    const fLockCmd = addFile(app, 'notes/lock-cmd.md', '# Lock Cmd Target\n', 'Lock Cmd Target');
    app._activeFile = fLockCmd;
    assert.equal(lockCmd.checkCallback(true), true, 'command available for an active .md file');
    const noticesBeforeLock = notices.length;
    lockCmd.checkCallback(false);
    await sleep(30);
    assert.equal(app._files.get('notes/lock-cmd.md').fm['h1aligner-lock'], true, 'first toggle locks — writes true');
    assert.ok(notices.slice(noticesBeforeLock).some((n) => n.includes('locked')), 'a locked notice is shown');
    const actCmd2 = plugin._commands.find((c) => c.id === 'show-activity');
    actCmd2.callback();
    await sleep(20);
    let lockActTexts = [...global.__lastModal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(lockActTexts.some((t) => t.includes('notes/lock-cmd.md') && t.includes('lock-on')), "activity records outcome 'lock-on' (not 'locked')");
    const noticesBeforeUnlock = notices.length;
    lockCmd.checkCallback(false); // toggle again — decided from the REAL frontmatter, not metadataCache
    await sleep(30);
    assert.equal('h1aligner-lock' in app._files.get('notes/lock-cmd.md').fm, false, 'second toggle DELETES the key (never writes false)');
    assert.ok(notices.slice(noticesBeforeUnlock).some((n) => n.includes('unlocked')), 'an unlocked notice is shown');
    actCmd2.callback();
    await sleep(20);
    lockActTexts = [...global.__lastModal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(lockActTexts.some((t) => t.includes('notes/lock-cmd.md') && t.includes('lock-off')), "activity records outcome 'lock-off' (not 'locked')");
    console.log("✓ 25. toggle-lock-active-file：從真實 frontmatter 判斷 toggle，鎖定寫 true、解鎖刪除整個 key，activity 記錄 lock-on/lock-off");

    // --- 25b: setLock cancels any pending debounced rename FIRST — before
    // processFrontMatter, unconditionally (regardless of lock vs unlock) —
    // so a scheduled rename can never fire during the await.
    const fCancelDebounce = addFile(app, 'notes/cancel-debounce.md', '# Cancel Debounce Target\n', 'Cancel Debounce Target');
    app._activeFile = fCancelDebounce;
    app._ws['file-open'](fCancelDebounce); // schedules a rename after fileOpenDebounceMs (default 100ms)
    const renameCallCountBeforeCancel = app._renameCalls.length;
    lockCmd.checkCallback(false); // toggles immediately — must cancel the pending debounce synchronously
    await sleep(400); // generous buffer well past the 100ms debounce
    assert.equal(app._renameCalls.length, renameCallCountBeforeCancel, 'the pending file-open debounce was cancelled by setLock, never fired');
    assert.equal(app._files.get('notes/cancel-debounce.md').fm['h1aligner-lock'], true, 'the lock itself still applied normally');
    console.log('✓ 25b. setLock 在呼叫 processFrontMatter 之前，unconditionally 先取消任何 pending 的 debounced rename');

    // --- 25c: checkCallback returns false for no active file / non-.md
    // (deliberately not manualEligible — an active-file + extension check only).
    app._activeFile = null;
    assert.equal(lockCmd.checkCallback(true), false, 'no active file → command unavailable');
    const fNonMdForLock = addFile(app, 'notes/not-markdown.txt', 'plain text', null);
    fNonMdForLock.extension = 'txt';
    app._activeFile = fNonMdForLock;
    assert.equal(lockCmd.checkCallback(true), false, 'non-.md active file → command unavailable');
    console.log('✓ 25c. toggle-lock-active-file 的 checkCallback：無作用中檔案或非 .md 檔案都回傳 false');

    // --- 25d: file-menu — EXPLICIT Lock/Unlock items (never a toggle) plus
    // a conditional "Rename from first H1". The label is read from
    // metadataCache at menu-open time and can be stale, but clicking either
    // explicit item is idempotent and can never accidentally unlock a note
    // that is actually locked (the BL blocking item from an earlier draft).
    let menu = new FakeMenu();
    app._ws['file-menu'](menu, {}, 'file-explorer-context-menu');
    assert.equal(menu.items.length, 0, 'a non-TFile gets no menu items');

    const fMenuTxt = addFile(app, 'notes/menu-plain.txt', 'text', null);
    fMenuTxt.extension = 'txt';
    menu = new FakeMenu();
    app._ws['file-menu'](menu, fMenuTxt, 'file-explorer-context-menu');
    assert.equal(menu.items.length, 0, 'a non-.md TFile gets no menu items');

    const fMenuUnlocked = addFile(app, 'notes/menu-unlocked.md', '# Menu Unlocked Target\n', 'Menu Unlocked Target');
    menu = new FakeMenu();
    app._ws['file-menu'](menu, fMenuUnlocked, 'file-explorer-context-menu');
    const lockItem = menu.items.find((i) => i.title === 'Lock this note');
    assert.ok(lockItem, 'an unlocked file shows "Lock this note"');
    assert.ok(!menu.items.some((i) => i.title === 'Unlock this note'), 'an unlocked file does not also show "Unlock this note"');
    lockItem.handler();
    await sleep(30);
    assert.equal(app._files.get('notes/menu-unlocked.md').fm['h1aligner-lock'], true, 'clicking "Lock this note" sets fm true');

    const fMenuLocked = addFile(app, 'notes/menu-locked.md', '# Menu Locked Target\n', 'Menu Locked Target');
    app._files.get('notes/menu-locked.md').cache.frontmatter = { 'h1aligner-lock': true };
    menu = new FakeMenu();
    app._ws['file-menu'](menu, fMenuLocked, 'file-explorer-context-menu');
    const unlockItem = menu.items.find((i) => i.title === 'Unlock this note');
    assert.ok(unlockItem, 'a cache-locked file shows "Unlock this note"');
    assert.ok(!menu.items.some((i) => i.title === 'Lock this note'), 'a cache-locked file does not also show "Lock this note"');

    // Stale-cache case: the REAL frontmatter is already locked, but the
    // cache still says unlocked (not yet re-indexed) — the shown label is
    // still "Lock", and clicking it is a safe, idempotent re-lock.
    const fMenuStale = addFile(app, 'notes/menu-stale.md', '# Menu Stale Target\n', 'Menu Stale Target');
    app._files.get('notes/menu-stale.md').fm = { 'h1aligner-lock': true }; // real frontmatter: locked
    // cache intentionally left without a frontmatter lock entry (stale)
    menu = new FakeMenu();
    app._ws['file-menu'](menu, fMenuStale, 'file-explorer-context-menu');
    const staleItem = menu.items.find((i) => i.title === 'Lock this note');
    assert.ok(staleItem, 'stale cache (still says unlocked) shows the Lock label even though the note is really locked');
    staleItem.handler();
    await sleep(30);
    assert.equal(app._files.get('notes/menu-stale.md').fm['h1aligner-lock'], true, 'clicking the stale "Lock" label is idempotent — the note stays locked, never accidentally unlocked');

    // A file in an ignored folder (default ignoreFolders: .trash) gets the
    // Lock/Unlock item but no "Rename from first H1" (manualEligible gate).
    const fMenuIgnored = addFile(app, '.trash/menu-ignored.md', '# Menu Ignored\n', 'Menu Ignored');
    menu = new FakeMenu();
    app._ws['file-menu'](menu, fMenuIgnored, 'file-explorer-context-menu');
    assert.ok(!menu.items.some((i) => i.title === 'Rename from first H1'), 'an ignored-folder file gets no "Rename from first H1" item');
    assert.ok(menu.items.some((i) => i.title === 'Lock this note'), 'an ignored-folder file still gets the Lock/Unlock item');

    const fMenuRename = addFile(app, 'notes/menu-rename-src.md', '# Menu Rename Target\n', 'Menu Rename Target');
    menu = new FakeMenu();
    app._ws['file-menu'](menu, fMenuRename, 'file-explorer-context-menu');
    const renameItem = menu.items.find((i) => i.title === 'Rename from first H1');
    assert.ok(renameItem, 'an eligible file gets "Rename from first H1"');
    const renameCallCountBeforeMenuRename = app._renameCalls.length;
    renameItem.handler();
    await sleep(80);
    assert.equal(app._renameCalls.length, renameCallCountBeforeMenuRename + 1, 'clicking "Rename from first H1" triggers a rename');
    assert.deepEqual(app._renameCalls.at(-1), { from: 'notes/menu-rename-src.md', to: 'notes/Menu Rename Target.md' });
    console.log('✓ 25d. file-menu：Lock/Unlock 為明確項目（非 toggle），stale cache 下點擊仍安全 idempotent；忽略資料夾不顯示改名項目；點擊改名項目確實觸發改名');

    // --- 26: Undo button in the rename notice (design doc §7). Isolated
    // fresh app/plugin (app6/plugin6) for 26a-26d: the shared `plugin` above
    // already had onunload() called on it back in scenario 17, which would
    // now permanently short-circuit its undoFromNotice() handler via the
    // `unloaded` flag — these scenarios need a plugin that is still "loaded".
    const app6 = makeFakeApp();
    const plugin6 = new PluginClass(app6, { id: 'heading-aligner' });
    plugin6._data = { onboardingShown: true, noticeLevel: 'all' };
    plugin6.onload();
    await sleep(80);
    const cmd6 = plugin6._commands.find((c) => c.id === 'rename-active-file-from-h1');
    const actCmd6 = plugin6._commands.find((c) => c.id === 'show-activity');
    const batchCmd6 = plugin6._commands.find((c) => c.id === 'batch-preview-renames');

    // --- 26a: successful round-trip — click the Undo button on the notice
    // for a fresh automatic rename; the rename reverses, the notice closes,
    // and the activity log records it with source 'undo' (the button's own
    // code path, not the command's).
    const fUndoBtnSrc = addFile(app6, 'notes/undo-btn-src.md', '# Undo Btn Target\n', 'Undo Btn Target');
    app6._ws['file-open'](fUndoBtnSrc);
    await sleep(180);
    assert.ok(app6._files.has('notes/Undo Btn Target.md'), 'setup: file-open renamed the file');
    const notice26a = noticeObjs.at(-1);
    assert.equal(notice26a.duration, 8000, 'a successful-rename notice uses the 8000ms undo-window duration');
    const btn26a = notice26a.messageEl.children.find((c) => c.tag === 'button');
    assert.ok(btn26a, 'the notice has an Undo button');
    assert.equal(btn26a.text, 'Undo', 'the button is labeled with notice.undoButton');
    btn26a.listeners.click[0]({ stopPropagation() {} });
    await sleep(50);
    assert.deepEqual(
        app6._renameCalls.at(-1),
        { from: 'notes/Undo Btn Target.md', to: 'notes/undo-btn-src.md' },
        'clicking Undo reverses the rename',
    );
    assert.ok(notices.some((n) => n.includes('undone')), 'an "undone" notice confirms the revert');
    assert.ok(notice26a.hidden, 'the original notice is hidden once Undo is clicked');
    actCmd6.callback();
    await sleep(20);
    const undoActTexts = [...global.__lastModal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(undoActTexts.some((t) => t.includes('[undo]')), 'the activity log records this as source "undo"');
    console.log('✓ 26a. Undo 按鈕成功回退：改名還原、原通知關閉、activity 記錄 source=undo');

    // --- 26b: a toast superseded by a LATER, different rename — clicking its
    // Undo button must not revert anything; the "no longer the latest"
    // message is shown instead.
    const fSupA = addFile(app6, 'notes/superseded-a.md', '# Superseded A\n', 'Superseded A');
    app6._ws['file-open'](fSupA);
    await sleep(180);
    const noticeSupA = noticeObjs.at(-1);
    const btnSupA = noticeSupA.messageEl.children.find((c) => c.tag === 'button');
    assert.ok(btnSupA, 'notice A has an Undo button');
    const fSupB = addFile(app6, 'notes/superseded-b.md', '# Superseded B\n', 'Superseded B');
    app6._ws['file-open'](fSupB);
    await sleep(180);
    const renameCallCountBefore26b = app6._renameCalls.length;
    const noticesBefore26b = notices.length;
    btnSupA.listeners.click[0]({ stopPropagation() {} });
    await sleep(50);
    assert.equal(app6._renameCalls.length, renameCallCountBefore26b, 'clicking a superseded toast triggers no rename');
    assert.ok(
        notices.slice(noticesBefore26b).some((n) => n.includes('no longer the latest')),
        'the superseded message is shown instead',
    );
    console.log('✓ 26b. superseded：較舊 toast 被另一次改名蓋過後點擊 Undo → 拒絕並顯示 superseded 訊息');

    // --- 26c: the SAME file renamed twice — Obsidian mutates a TFile's
    // .path/.basename in place rather than issuing a new object, so this is
    // exactly the case a TFile-identity comparison would get wrong. Clicking
    // the FIRST toast's button after the second rename must be rejected by
    // record-object-identity, not silently "succeed" via a TFile match.
    const fSameTwice = addFile(app6, 'notes/same-twice-1.md', '# Same Twice First\n', 'Same Twice First');
    app6._ws['file-open'](fSameTwice);
    await sleep(180);
    assert.ok(app6._files.has('notes/Same Twice First.md'), 'setup: first rename of the file');
    const noticeFirst = noticeObjs.at(-1);
    const btnFirst = noticeFirst.messageEl.children.find((c) => c.tag === 'button');
    assert.ok(btnFirst, 'the first toast has an Undo button');
    // Re-fire file-open on the SAME TFile object with an updated H1 — a
    // second, independent successful rename of that one file.
    const sameTwiceEntry = app6._files.get('notes/Same Twice First.md');
    sameTwiceEntry.cache.headings[0].heading = 'Same Twice Second';
    sameTwiceEntry.content = '# Same Twice Second\n';
    app6._ws['file-open'](fSameTwice);
    await sleep(180);
    assert.ok(app6._files.has('notes/Same Twice Second.md'), 'setup: second rename of the SAME file object');
    const renameCallCountBefore26c = app6._renameCalls.length;
    const noticesBefore26c = notices.length;
    btnFirst.listeners.click[0]({ stopPropagation() {} });
    await sleep(50);
    assert.equal(app6._renameCalls.length, renameCallCountBefore26c, 'the stale first toast cannot undo after a second rename of the same file');
    assert.ok(
        notices.slice(noticesBefore26c).some((n) => n.includes('no longer the latest')),
        'record-identity mismatch is reported, not a false-positive TFile-identity match',
    );
    console.log('✓ 26c. 同一檔案連續改名兩次：第一個 toast 的 Undo 因 record 物件識別不符而被拒（非 TFile 識別）');

    // --- 26d: only a successful, non-batch, non-skip/error rename earns the
    // button + 8000ms duration. The batch-apply summary, a manual skip
    // notice, and a manual error notice all stay a plain, default-duration
    // Notice with no button.
    const fBatchD1 = addFile(app6, 'batch/undo-d1.md', '# Undo D One\n', 'Undo D One');
    const fBatchD2 = addFile(app6, 'batch/undo-d2.md', '# Undo D Two\n', 'Undo D Two');
    batchCmd6.callback();
    await sleep(150);
    const batchDApply = [...global.__lastModal.contentEl.walk()].find((e) => e.tag === 'button' && e.text.startsWith('Apply'));
    assert.ok(batchDApply, 'batch apply button present');
    batchDApply.listeners.click[0]();
    await sleep(150);
    assert.ok(app6._files.has('batch/Undo D One.md') && app6._files.has('batch/Undo D Two.md'), 'setup: batch items renamed');
    const batchSummaryNotice = noticeObjs.at(-1);
    assert.ok(notices.at(-1).includes('batch renamed'), 'the last notice is the batch-apply summary');
    assert.equal(batchSummaryNotice.duration, undefined, 'batch summary notice keeps the default duration, not 8000ms');
    assert.ok(!batchSummaryNotice.messageEl.children.some((c) => c.tag === 'button'), 'batch summary notice has no Undo button');

    const fNoH1Manual = addFile(app6, 'notes/no-h1-manual.md', 'no heading\n', null);
    app6._activeFile = fNoH1Manual;
    cmd6.checkCallback(false);
    await sleep(80);
    const skipNotice = noticeObjs.at(-1);
    assert.ok(notices.at(-1).includes('skipped'), 'the last notice is a manual skip notice');
    assert.equal(skipNotice.duration, undefined, 'skip notice keeps the default duration');
    assert.ok(!skipNotice.messageEl.children.some((c) => c.tag === 'button'), 'skip notice has no Undo button');

    const fErrManual = addFile(app6, 'notes/err-manual.md', '# Err Manual Target\n', 'Err Manual Target');
    const savedRenameFile6 = app6.fileManager.renameFile;
    app6.fileManager.renameFile = async () => { throw new Error('simulated write failure'); };
    app6._activeFile = fErrManual;
    cmd6.checkCallback(false);
    await sleep(80);
    app6.fileManager.renameFile = savedRenameFile6;
    const errNotice = noticeObjs.at(-1);
    assert.ok(notices.at(-1).includes('H1Aligner error'), 'the last notice is an error notice');
    assert.equal(errNotice.duration, undefined, 'error notice keeps the default duration');
    assert.ok(!errNotice.messageEl.children.some((c) => c.tag === 'button'), 'error notice has no Undo button');

    const fUndoD3 = addFile(app6, 'notes/undo-d3.md', '# Undo D Three\n', 'Undo D Three');
    app6._ws['file-open'](fUndoD3);
    await sleep(180);
    const okNotice = noticeObjs.at(-1);
    assert.equal(okNotice.duration, 8000, 'a genuinely successful single-file rename still gets the 8000ms duration');
    assert.ok(okNotice.messageEl.children.some((c) => c.tag === 'button'), 'a genuinely successful single-file rename still gets the Undo button');
    console.log('✓ 26d. batch 摘要、手動 skip、手動 error 通知都沒有 Undo 按鈕且維持預設 duration；只有真正成功的單一改名通知才有按鈕與 8000ms');

    // --- 26e: after onunload(), NEITHER an evicted notice's button NOR a
    // still-tracked one's can trigger a rename — proving the `unloaded` FLAG
    // (not just the cap-10 tracking array) is what blocks it. Cap 10: with
    // 12 button-bearing notices created, the first two are evicted from
    // `undoNotices` (shifted out with no hide() call — left to expire
    // naturally), and only the last 10 get hidden by onunload().
    const app7 = makeFakeApp();
    const plugin7 = new PluginClass(app7, { id: 'heading-aligner' });
    plugin7._data = { onboardingShown: true, noticeLevel: 'all' };
    plugin7.onload();
    await sleep(80);
    const noticeObjsBaseline26e = noticeObjs.length;
    for (let i = 1; i <= 12; i++) {
        const f = addFile(app7, `notes/evict-${i}.md`, `# Evict ${i} Target\n`, `Evict ${i} Target`);
        app7._ws['file-open'](f);
        await sleep(150);
    }
    const createdNotices26e = noticeObjs.slice(noticeObjsBaseline26e);
    assert.equal(createdNotices26e.length, 12, 'setup: 12 undo-offering notices created');
    const buttons26e = createdNotices26e.map((n) => n.messageEl.children.find((c) => c.tag === 'button'));
    assert.ok(buttons26e.every(Boolean), 'setup: every one of the 12 notices has an Undo button');
    plugin7.onunload();
    const evictedTwo26e = createdNotices26e.slice(0, 2);
    const trackedTen26e = createdNotices26e.slice(2);
    assert.ok(trackedTen26e.every((n) => n.hidden === true), 'the 10 still-tracked notices are hidden by onunload (UI-tidiness layer)');
    assert.ok(evictedTwo26e.every((n) => !n.hidden), 'the 2 evicted notices are left untouched — no hide() call on eviction');
    const renameCallCountBefore26e = app7._renameCalls.length;
    buttons26e[0].listeners.click[0]({ stopPropagation() {} }); // an evicted notice's button
    buttons26e.at(-1).listeners.click[0]({ stopPropagation() {} }); // a still-tracked notice's button
    await sleep(50);
    assert.equal(
        app7._renameCalls.length,
        renameCallCountBefore26e,
        'neither the evicted notice nor the still-tracked one can trigger a rename after unload — the `unloaded` flag blocks both, not just array membership',
    );
    console.log('✓ 26e. onunload：cap 10 逐出最舊通知（不 hide，任其自然到期）；unloaded flag 同時擋下 evicted 與仍被追蹤通知的 Undo 點擊');

    // --- 27: Explain this note is read-only ---
    const explainCmd = plugin._commands.find((c) => c.id === 'explain-active-file');
    assert.ok(explainCmd, 'explain command registered');
    const fExplainIgnored = addFile(app, '.trash/explain-me.md', '# Explain Me\n', 'Explain Me');
    app._activeFile = fExplainIgnored;
    const renameBeforeExplain = app._renameCalls.length;
    explainCmd.checkCallback(false);
    await sleep(50);
    assert.equal(app._renameCalls.length, renameBeforeExplain, 'explain never renames an ignored note');
    assert.ok(
        notices.some((n) => n.includes('.trash/explain-me.md') && /ignored/i.test(n)),
        'explain reports ignored folder',
    );
    const fExplainRename = addFile(app, 'notes/explain-rename.md', '# Explain Rename Target\n', 'Explain Rename Target');
    app._activeFile = fExplainRename;
    explainCmd.checkCallback(false);
    await sleep(50);
    assert.equal(app._renameCalls.length, renameBeforeExplain, 'explain never writes a would-rename note');
    assert.ok(
        notices.some((n) => n.includes('explain-rename.md') && n.includes('Explain Rename Target')),
        'explain reports the proposed name',
    );
    console.log('✓ 27. Explain this note：唯讀，忽略與會改名的筆記都不寫入');

    // --- 27b: Explain reports the invalid-exclude-draft pause (review A-M1) ---
    plugin.settings.excludePatternsDraft = '[broken';
    const noticesBefore27b = notices.length;
    app._activeFile = fExplainRename;
    explainCmd.checkCallback(false);
    await sleep(50);
    const pausedNotices = notices.slice(noticesBefore27b);
    assert.equal(app._renameCalls.length, renameBeforeExplain, 'explain never writes while renaming is paused');
    assert.ok(
        pausedNotices.some((n) => n.includes('explain-rename.md') && /paused/i.test(n) && /invalid exclude pattern/i.test(n)),
        'explain reports the pause instead of a would-rename',
    );
    assert.ok(!pausedNotices.some((n) => n.includes('would be renamed')), 'explain does not claim a rename while paused');
    delete plugin.settings.excludePatternsDraft;
    console.log('✓ 27b. Explain this note：排除規則草稿無效時回報「改名已暫停」，不宣稱會改名');

    // --- 27c: out-of-scope note the manual command would also skip (review A-O4) ---
    const fExplainLockedDaily = addFile(app, 'notes/2026-02-02.md', '# Locked Daily Title\n', 'Locked Daily Title', { 'h1aligner-lock': true });
    const noticesBefore27c = notices.length;
    app._activeFile = fExplainLockedDaily;
    explainCmd.checkCallback(false);
    await sleep(50);
    const lockedDailyNotices = notices.slice(noticesBefore27c);
    assert.equal(app._renameCalls.length, renameBeforeExplain, 'explain never writes an excluded locked note');
    assert.ok(
        lockedDailyNotices.some((n) => n.includes('2026-02-02.md') && /exclude-filename pattern/i.test(n) && /manual command would also skip/i.test(n)),
        'explain says the manual command would also skip a locked excluded note',
    );
    assert.ok(!lockedDailyNotices.some((n) => /can still rename/i.test(n)), 'explain does not promise a manual rename that would be skipped');
    console.log('✓ 27c. Explain this note：排除 pattern ＋ 鎖定的筆記，回報手動指令也會跳過');

    // --- 28: folder context-menu what-if preview ---
    // Own fixtures: a date-named note inside the folder (excluded by the default
    // pattern, so counted not listed) and a prefix-sharing sibling folder whose
    // note must not appear (review A-O8).
    addFile(app, 'batch/2026-03-03.md', '# Dated In Folder\n', 'Dated In Folder');
    addFile(app, 'batch-old/sibling.md', '# Sibling Folder Note\n', 'Sibling Folder Note');
    const folder = new TFolder();
    folder.path = 'batch';
    const folderMenu = new FakeMenu();
    app._ws['file-menu'](folderMenu, folder, 'file-explorer-context-menu');
    const folderPreview = folderMenu.items.find((i) => i.title === 'Preview renames in this folder');
    assert.ok(folderPreview, 'folder menu offers what-if preview');
    folderPreview.handler();
    await sleep(120);
    const folderModal = global.__lastModal;
    const folderTexts = [...folderModal.contentEl.walk()].map((e) => e.text).filter(Boolean);
    assert.ok(folderTexts.some((t) => t.includes('batch/')), 'folder preview lists descendants of batch/');
    assert.ok(!folderTexts.some((t) => t.includes('notes/explain-rename.md')), 'folder preview does not list notes outside the folder');
    assert.ok(!folderTexts.some((t) => t.includes('batch-old/')), 'folder preview does not list a prefix-sharing sibling folder');
    assert.ok(folderTexts.some((t) => t.includes('Previewing notes under batch only.')), 'folder preview names the previewed folder');
    assert.ok(
        folderTexts.some((t) => /^1 note\(s\) in this folder are excluded by the ignore\/include\/exclude settings/.test(t)),
        'folder preview counts exactly the in-folder note the exclude pattern filters out, with folder-specific wording',
    );
    assert.ok(!folderTexts.some((t) => t.includes('outside the current folder/pattern filters')), 'folder preview does not use the ambiguous vault-wide wording');
    assert.ok(!folderTexts.some((t) => t.includes('2026-03-03')), 'the counted out-of-scope note is not listed as a row');
    assert.equal(app._renameCalls.length, renameBeforeExplain, 'folder preview is dry-run until Apply');
    folderModal.close();
    console.log('✓ 28. 資料夾右鍵 what-if：只預覽該資料夾後代，不套用改名');

    // --- 29: activity modal Copy button (batch 3, feature 7) ---
    const copyActCmd = plugin._commands.find((c) => c.id === 'show-activity');
    const openActivity29 = async () => {
        copyActCmd.callback();
        await sleep(20);
        const m = global.__lastModal;
        const rows = [...m.contentEl.walk()].filter((e) => e.classList && e.classList.contains && e.classList.contains('h1aligner-row'));
        const btn = [...m.contentEl.walk()].find((e) => e.tag === 'button' && e.text === 'Copy');
        return { m, rows, btn };
    };
    const rowText29 = (row) => row.children.map((c) => c.text).join('');
    const originalNavigator29 = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const setNavigator29 = (value) => Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
    try {
        // success: exact newest-first text, count in the notice
        const written29 = [];
        setNavigator29({ clipboard: { writeText: (txt) => { written29.push(txt); return Promise.resolve(); } } });
        const ok29 = await openActivity29();
        assert.ok(ok29.btn, 'activity modal offers a Copy button when there are entries');
        assert.ok(ok29.rows.length > 0, 'setup: activity has rows');
        const noticesBefore29 = notices.length;
        ok29.btn.listeners.click[0]();
        await sleep(20);
        assert.equal(written29.length, 1, 'Copy writes once to the clipboard');
        assert.equal(written29[0], ok29.rows.map(rowText29).join('\n'), 'copied text equals the visible rows, newest first, newline-joined');
        assert.ok(
            notices.slice(noticesBefore29).some((n) => n === `H1Aligner: activity log copied (${ok29.rows.length})`),
            'success notice reports the entry count',
        );
        ok29.m.close();
        // rejection
        setNavigator29({ clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
        const rej29 = await openActivity29();
        const noticesBeforeRej29 = notices.length;
        rej29.btn.listeners.click[0]();
        await sleep(20);
        assert.ok(notices.slice(noticesBeforeRej29).some((n) => n === 'H1Aligner: could not copy to the clipboard'), 'a rejected write shows the failure notice');
        rej29.m.close();
        // clipboard API missing
        setNavigator29({});
        const none29 = await openActivity29();
        const noticesBeforeNone29 = notices.length;
        none29.btn.listeners.click[0]();
        await sleep(20);
        assert.ok(notices.slice(noticesBeforeNone29).some((n) => n === 'H1Aligner: could not copy to the clipboard'), 'a missing clipboard API shows the failure notice without throwing');
        none29.m.close();
    } finally {
        if (originalNavigator29) Object.defineProperty(globalThis, 'navigator', originalNavigator29);
        else delete globalThis.navigator;
    }
    console.log('✓ 29. 活動紀錄 Copy：寫入與畫面相同的文字（新到舊），成功／被拒／API 不存在三種情況');

    // --- 30: frontmatter title fallback (batch 3, feature 8) ---
    const app8 = makeFakeApp();
    const plugin8 = new PluginClass(app8, { id: 'heading-aligner' });
    plugin8._data = { onboardingShown: true, renameTrigger: 'manual', noticeLevel: 'all' };
    plugin8.onload();
    await sleep(80);
    const manualCmd8 = plugin8._commands.find((c) => c.id === 'rename-active-file-from-h1');
    const explainCmd8 = plugin8._commands.find((c) => c.id === 'explain-active-file');
    assert.ok(manualCmd8 && explainCmd8, 'setup: manual and explain commands registered');
    // off (default): a title-only note is skipped
    const fTitleOff = addFile(app8, 'notes/title-off.md', 'no heading here\n', null, { title: 'Title Off' });
    app8._activeFile = fTitleOff;
    manualCmd8.checkCallback(false);
    await sleep(60);
    assert.equal(app8._renameCalls.length, 0, 'setting off: a title-only note is not renamed');
    // turn the setting on through the real settings tab and check it persists
    await plugin8._settingTab.setControlValue('useFrontmatterTitle', true);
    assert.equal(plugin8._data.useFrontmatterTitle, true, 'the toggle is saved to data.json');
    const plugin8b = new PluginClass(makeFakeApp(), { id: 'heading-aligner' });
    plugin8b._data = JSON.parse(JSON.stringify(plugin8._data));
    plugin8b.onload();
    await sleep(80);
    assert.equal(plugin8b.settings.useFrontmatterTitle, true, 'the setting survives a save → load round trip');
    // Explain names the source, then the manual command renames from the title
    const noticesBefore30 = notices.length;
    explainCmd8.checkCallback(false);
    await sleep(60);
    assert.ok(
        notices.slice(noticesBefore30).some((n) => n.includes('title-off.md') && n.includes('Title Off') && /frontmatter title/i.test(n)),
        'explain says the name would come from the frontmatter title',
    );
    assert.equal(app8._renameCalls.length, 0, 'explain does not rename');
    manualCmd8.checkCallback(false);
    await sleep(60);
    assert.deepEqual(app8._renameCalls.at(-1), { from: 'notes/title-off.md', to: 'notes/Title Off.md' }, 'manual command renames from the title');
    // an H1 wins over the title
    const fBoth8 = addFile(app8, 'notes/both-h1.md', '# Heading Wins\n', 'Heading Wins', { title: 'Title Loses' });
    app8._activeFile = fBoth8;
    manualCmd8.checkCallback(false);
    await sleep(60);
    assert.deepEqual(app8._renameCalls.at(-1), { from: 'notes/both-h1.md', to: 'notes/Heading Wins.md' }, 'H1 wins over the title');
    // an unusable title (array) is skipped
    const fBad8 = addFile(app8, 'notes/bad-title.md', 'text\n', null, { title: ['a', 'b'] });
    app8._activeFile = fBad8;
    const callsBeforeBad8 = app8._renameCalls.length;
    manualCmd8.checkCallback(false);
    await sleep(60);
    assert.equal(app8._renameCalls.length, callsBeforeBad8, 'an array title is not used');
    // edit trigger: a frontmatter-only edit renames after the debounce, exactly once
    plugin8.settings.renameTrigger = 'edit';
    plugin8.settings.editDebounceMs = 100;
    const fEdit8 = addFile(app8, 'notes/edit-title.md', 'body\n', null, { title: 'Edited Via Title' });
    app8._activeFile = fEdit8;
    const callsBeforeEdit8 = app8._renameCalls.length;
    typeAndIndex(app8, fEdit8);
    await sleep(40);
    assert.equal(app8._renameCalls.length, callsBeforeEdit8, 'debounce still pending');
    await sleep(120);
    assert.deepEqual(app8._renameCalls.at(-1), { from: 'notes/edit-title.md', to: 'notes/Edited Via Title.md' }, 'edit trigger renames from the title');
    assert.equal(app8._renameCalls.length, callsBeforeEdit8 + 1, 'exactly one rename');
    typeAndIndex(app8, app8._files.get('notes/Edited Via Title.md').file);
    await sleep(160);
    assert.equal(app8._renameCalls.length, callsBeforeEdit8 + 1, 'a second edit is idempotent (same-name), no rename loop');
    // freshness (design §5/§7, Mac #22): the title is read from the file's CURRENT content, so a
    // metadataCache that still holds the previous title (auto-save and the debounce expire together)
    // must not matter — in either ordering.
    const callsBeforeOrder8 = app8._renameCalls.length;
    const fOrder8 = addFile(app8, 'notes/order-a.md', 'body\n', null, { title: 'Order Old' });
    app8._activeFile = fOrder8;
    typeAndIndex(app8, fOrder8);
    await sleep(40);
    setContentTitle(app8, 'notes/order-a.md', 'Order Fresh'); // cache NOT updated: stale 'Order Old'
    indexFile(app8, fOrder8);
    await sleep(140);
    assert.deepEqual(app8._renameCalls.at(-1), { from: 'notes/order-a.md', to: 'notes/Order Fresh.md' }, 'stale cache + fresh content at the debounce → the content title is used');
    assert.equal(app8._renameCalls.length, callsBeforeOrder8 + 1, 'exactly one rename for the stale-cache note');
    // the cache catches up later: nothing more to do (same-name), no second rename
    app8._files.get('notes/Order Fresh.md').cache.frontmatter.title = 'Order Fresh';
    typeAndIndex(app8, app8._files.get('notes/Order Fresh.md').file);
    await sleep(160);
    assert.equal(app8._renameCalls.length, callsBeforeOrder8 + 1, 'cache catching up causes no extra rename (same-name)');
    // the cache is ahead of / different from the content: the content decides
    const fOrder8b = addFile(app8, 'notes/order-b.md', 'body\n', null, { title: 'Order Content' });
    app8._files.get('notes/order-b.md').cache.frontmatter.title = 'Order Cache Only';
    app8._activeFile = fOrder8b;
    typeAndIndex(app8, fOrder8b);
    await sleep(140);
    assert.deepEqual(app8._renameCalls.at(-1), { from: 'notes/order-b.md', to: 'notes/Order Content.md' }, 'content title wins over a different cached title');
    // Real Mac #22 timeline: the debounce fires BEFORE the autosave, so disk AND cache still hold
    // the previous title while the open editor's buffer already has the new one → buffer wins.
    const fOrder8c = addFile(app8, 'notes/order-c.md', 'body\n', null, { title: 'Buffer Old' });
    app8._editors = new Map([['notes/order-c.md', '---\ntitle: "Buffer New"\n---\nbody\n']]);
    app8._activeFile = fOrder8c;
    const callsBeforeC8 = app8._renameCalls.length;
    app8._ws['editor-change'](null, { file: fOrder8c });
    await sleep(140);
    assert.equal(app8._renameCalls.length, callsBeforeC8, 'waits for the autosave to be indexed');
    setContentTitle(app8, 'notes/order-c.md', 'Buffer New'); // autosave (cache object left stale)
    indexFile(app8, fOrder8c);
    await sleep(20);
    assert.deepEqual(app8._renameCalls.at(-1), { from: 'notes/order-c.md', to: 'notes/Buffer New.md' }, 'the typed title is used once it is saved and indexed');
    assert.equal(app8._renameCalls.length, callsBeforeC8 + 1, 'exactly one rename');
    // not open in an editor: falls back to the disk content
    app8._editors = new Map();
    const fOrder8d = addFile(app8, 'notes/order-d.md', 'body\n', null, { title: 'Disk Title' });
    app8._activeFile = fOrder8d;
    typeAndIndex(app8, fOrder8d);
    await sleep(140);
    assert.deepEqual(app8._renameCalls.at(-1), { from: 'notes/order-d.md', to: 'notes/Disk Title.md' }, 'not open in an editor → disk content');
    console.log('✓ 30. frontmatter title fallback：預設關閉；設定保存；Explain 標明來源；手動與 edit 觸發都只改名一次；H1 優先；陣列 title 不採用');

    // --- 31: the title setting invalidates an open batch AND folder preview ---
    const app9 = makeFakeApp();
    const plugin9 = new PluginClass(app9, { id: 'heading-aligner' });
    plugin9._data = { onboardingShown: true, renameTrigger: 'manual' };
    plugin9.onload();
    await sleep(80);
    addFile(app9, 'pv/one.md', '# Preview One Target\n', 'Preview One Target');
    const batchCmd9 = plugin9._commands.find((c) => c.id === 'batch-preview-renames');
    const applyOf9 = (m) => [...m.contentEl.walk()].find((e) => e.tag === 'button' && e.text.startsWith('Apply'));
    batchCmd9.callback();
    await sleep(120);
    const batchModal9 = global.__lastModal;
    const batchApply9 = applyOf9(batchModal9);
    assert.ok(batchApply9, 'setup: batch preview offers Apply');
    plugin9.settings.useFrontmatterTitle = true;
    const noticesBeforeBatch9 = notices.length;
    batchApply9.listeners.click[0]();
    await sleep(100);
    assert.ok(app9._files.has('pv/one.md'), 'batch Apply refused after the title setting changed');
    assert.ok(notices.slice(noticesBeforeBatch9).some((n) => n.includes('settings changed since this preview')), 'batch preview explains why Apply stopped');
    batchModal9.close();
    plugin9.settings.useFrontmatterTitle = false;
    const folder9 = new TFolder();
    folder9.path = 'pv';
    const menu9 = new FakeMenu();
    app9._ws['file-menu'](menu9, folder9, 'file-explorer-context-menu');
    menu9.items.find((i) => i.title === 'Preview renames in this folder').handler();
    await sleep(120);
    const folderModal9 = global.__lastModal;
    const folderApply9 = applyOf9(folderModal9);
    assert.ok(folderApply9, 'setup: folder preview offers Apply');
    plugin9.settings.useFrontmatterTitle = true;
    const noticesBeforeFolder9 = notices.length;
    folderApply9.listeners.click[0]();
    await sleep(100);
    assert.ok(app9._files.has('pv/one.md'), 'folder Apply refused after the title setting changed');
    assert.ok(notices.slice(noticesBeforeFolder9).some((n) => n.includes('settings changed since this preview')), 'folder preview explains why Apply stopped');
    folderModal9.close();
    console.log('✓ 31. 開啟 title 設定會讓已開啟的批次預覽與資料夾預覽失效（Apply 被拒）');

    // --- 32+: the edit debounce fires BEFORE the autosave (real timeline:
    // editor-change → [debounce] → modify → metadataCache 'changed') ---
    const start10 = async (settings) => {
        const app = makeFakeApp();
        const plugin = new PluginClass(app, { id: 'heading-aligner' });
        plugin._data = { onboardingShown: true, renameTrigger: 'edit', editDebounceMs: 100, ...settings };
        plugin.onload();
        await sleep(80);
        app._editors = new Map();
        return { app, plugin };
    };
    // A note "H1 Old.md" being edited: the buffer is ahead of disk and cache.
    const editing = (app, name, typed) => {
        const file = addFile(app, `notes/${name}.md`, `# ${name}\n`, name);
        app._editors.set(file.path, `# ${typed}\n`);
        app._activeFile = file;
        app._ws['editor-change'](null, { file });
        return file;
    };
    // Obsidian's autosave: the disk changes first, the cache is indexed later.
    // Every write to disk moves the modification time.
    const save = (app, file, text) => { app._files.get(file.path).content = text; file.stat.mtime += 1; };
    const index = (app, file) => {
        const e = app._files.get(file.path);
        e.cache = { headings: [h1Heading(e.content, e.content.match(/^# (.*)$/m)[1])] };
        indexFile(app, file);
    };

    const t32 = await start10();
    const f32 = editing(t32.app, 'H1 Old', 'H1 New');
    await sleep(180);
    assert.equal(t32.app._renameCalls.length, 0, 'no rename from the stale cached H1');
    save(t32.app, f32, '# H1 New\n');
    await sleep(20);
    assert.equal(t32.app._renameCalls.length, 0, 'saved but not indexed yet: still waiting');
    index(t32.app, f32);
    await sleep(40);
    assert.deepEqual(t32.app._renameCalls, [{ from: 'notes/H1 Old.md', to: 'notes/H1 New.md' }], 'renamed once, to the new H1');
    assert.equal(t32.app._files.get('notes/H1 New.md').content, '# H1 New\n', 'no content written');
    console.log('✓ 32. edit 觸發：debounce 早於自動存檔時等索引完成，用新 H1 改名一次');

    // --- 33: typing again while waiting; an intermediate save does not count ---
    const t33 = await start10();
    const f33 = editing(t33.app, 'Keep', 'Keep Ty');
    await sleep(160);
    t33.app._editors.set(f33.path, '# Keep Typing\n');
    t33.app._ws['editor-change'](null, { file: f33 });
    save(t33.app, f33, '# Keep Ty\n');
    index(t33.app, f33);
    await sleep(160);
    assert.equal(t33.app._renameCalls.length, 0, 'the half-typed save does not rename');
    save(t33.app, f33, '# Keep Typing\n');
    index(t33.app, f33);
    await sleep(40);
    assert.deepEqual(t33.app._renameCalls, [{ from: 'notes/Keep.md', to: 'notes/Keep Typing.md' }]);
    console.log('✓ 33. 等待中繼續打字：半成品存檔不改名，最後一版才改名');

    // --- 34: the note is closed / switched away from: the save-on-close finishes the wait ---
    const t34 = await start10();
    const f34 = editing(t34.app, 'Closed', 'Closed Now');
    await sleep(160);
    t34.app._editors.clear();
    t34.app._activeFile = null;
    save(t34.app, f34, '# Closed Now\n');
    index(t34.app, f34);
    await sleep(40);
    assert.deepEqual(t34.app._renameCalls, [{ from: 'notes/Closed.md', to: 'notes/Closed Now.md' }]);
    console.log('✓ 34. 等待中切換／關閉筆記：存檔索引後照樣改名');

    // --- 35: mode switched or unloaded while waiting → dropped ---
    for (const [label, drop] of [
        ['mode', (t) => { t.plugin.settings.renameTrigger = 'manual'; t.plugin.cancelPendingRenames(); }],
        ['unload', (t) => { t.plugin.onunload(); }],
    ]) {
        const t = await start10();
        const f = editing(t.app, 'Gone', 'Gone Later');
        await sleep(160);
        drop(t);
        save(t.app, f, '# Gone Later\n');
        index(t.app, f);
        await sleep(40);
        assert.equal(t.app._renameCalls.length, 0, `${label}: the waiting rename is dropped`);
    }
    console.log('✓ 35. 等待中切換觸發模式、卸載外掛：等待清除');

    // --- 36: a synced write (no local editor-change) never renames ---
    const t36 = await start10();
    const f36 = addFile(t36.app, 'notes/synced.md', '# Synced Remote\n', 'Synced Remote');
    indexFile(t36.app, f36);
    await sleep(180);
    assert.equal(t36.app._renameCalls.length, 0);
    console.log('✓ 36. 同步寫入（只有 changed）不觸發改名');

    // --- 37: old-name alias is written only after the save was indexed ---
    const t37 = await start10({ preserveOldNameAsAlias: true });
    const f37 = editing(t37.app, 'Alias Old', 'Alias New');
    await sleep(180);
    assert.equal(t37.app._files.get(f37.path).fm, undefined, 'no frontmatter write before the autosave');
    save(t37.app, f37, '# Alias New\n');
    index(t37.app, f37);
    await sleep(40);
    assert.deepEqual(t37.app._files.get('notes/Alias New.md').fm.aliases, ['Alias Old']);
    console.log('✓ 37. 保留舊檔名為 alias：索引完成後才改名與寫入');

    // --- 38: 'changed' never comes (typed then undone, nothing to save) → not stuck ---
    const t38 = await start10();
    const f38 = addFile(t38.app, 'notes/undone.md', '# Undone Target\n', 'Undone Target');
    t38.app._editors.set(f38.path, '# Undone Target\n');
    t38.app._activeFile = f38;
    t38.app._ws['editor-change'](null, { file: f38 });
    await sleep(5300);
    assert.deepEqual(t38.app._renameCalls, [{ from: 'notes/undone.md', to: 'notes/Undone Target.md' }]);
    console.log('✓ 38. 沒有 changed 事件時，備援計時器確認磁碟與編輯器一致後改名');

    // --- 39: indexing slower than the 5 s fallback: disk == editor is not proof ---
    const t39 = await start10();
    const f39 = editing(t39.app, 'Slow', 'Slow Index');
    save(t39.app, f39, '# Slow Index\n');
    await sleep(5300);
    assert.equal(t39.app._renameCalls.length, 0, 'the fallback does not rename from a cache that lags the file');
    index(t39.app, f39);
    await sleep(40);
    assert.deepEqual(t39.app._renameCalls, [{ from: 'notes/Slow.md', to: 'notes/Slow Index.md' }]);
    console.log('✓ 39. 索引超過備援時間：不用舊 H1 改名，索引到了才改');

    // --- 40: only a 'changed' newer than the last keystroke counts ---
    const t40 = await start10();
    const f40 = editing(t40.app, 'Split', 'Split Ha');
    save(t40.app, f40, '# Split Ha\n');
    index(t40.app, f40); // autosave of the half-typed text
    t40.app._editors.set(f40.path, '# Split Half\n');
    t40.app._ws['editor-change'](null, { file: f40 }); // one more keystroke
    t40.app._editors.clear(); // no editor to compare with (closing / Canvas embed)
    await sleep(180);
    assert.equal(t40.app._renameCalls.length, 0, 'the half-typed H1 is not used');
    save(t40.app, f40, '# Split Half\n');
    index(t40.app, f40);
    await sleep(40);
    assert.deepEqual(t40.app._renameCalls, [{ from: 'notes/Split.md', to: 'notes/Split Half.md' }]);
    console.log('✓ 40. 只承認最後一次按鍵之後的 changed');

    // --- 41: the plugin's own rename must not cancel a newer wait ---
    const t41 = await start10();
    const f41 = addFile(t41.app, 'notes/c-start.md', '# C Mid\n', 'C Mid');
    t41.app._editors.set(f41.path, '# C Final\n');
    t41.app._activeFile = f41;
    t41.app._ws['editor-change'](null, { file: f41 });
    await sleep(160);
    t41.plugin._commands.find((c) => c.id === 'rename-active-file-from-h1').checkCallback(false);
    await sleep(40);
    assert.equal(t41.app._renameCalls.length, 0, 'the cached H1 is stale: nothing yet');
    save(t41.app, f41, '# C Final\n');
    index(t41.app, f41);
    await sleep(40);
    assert.deepEqual(t41.app._renameCalls, [{ from: 'notes/c-start.md', to: 'notes/C Final.md' }]);
    console.log('✓ 41. 手動指令遇到未索引的輸入：等索引完成才改名');

    // --- 42: a wait left behind must not block a new file at the same path ---
    const t42 = await start10({ renameTrigger: 'both', fileOpenDebounceMs: 50 });
    const f42 = editing(t42.app, 'Left', 'Left Unsaved');
    await sleep(160);
    t42.app._files.delete(f42.path);
    t42.app._editors.clear();
    const fNew42 = addFile(t42.app, 'notes/Left.md', '# Fresh Note\n', 'Fresh Note');
    t42.app._ws['file-open'](fNew42);
    await sleep(100);
    assert.deepEqual(t42.app._renameCalls, [{ from: 'notes/Left.md', to: 'notes/Fresh Note.md' }]);
    console.log('✓ 42. 殘留的等待不擋同路徑的新檔案');

    // --- 43: note closed: a 'changed' older than the file does not release the wait ---
    const t43 = await start10();
    const f43 = editing(t43.app, 'Shut', 'Shut Done');
    await sleep(160);
    t43.app._editors.clear();
    save(t43.app, f43, '# Shut Done\n');
    t43.app._ws['cache:changed'](f43, '# Shut Do\n', null); // older save, indexed late
    await sleep(40);
    assert.equal(t43.app._renameCalls.length, 0, 'data older than the file is ignored');
    index(t43.app, f43);
    await sleep(40);
    assert.deepEqual(t43.app._renameCalls, [{ from: 'notes/Shut.md', to: 'notes/Shut Done.md' }]);
    console.log('✓ 43. 筆記已關閉：changed 內容要等於檔案才放行');

    // --- 44: N1: no H1, a '# ' line in a code block, typed then undone, note
    // closed: a later synced write must not rename ---
    const SNIPPET = '```sh\n# comment\n```\n';
    const codeCache = (content, block) => ({
        sections: [{
            type: 'code',
            position: {
                start: { offset: content.indexOf(block) },
                end: { offset: content.indexOf(block) + block.length },
            },
        }],
    });
    // Type then undo: editor-change, but buffer == disk and nothing is saved.
    const typeUndo = (app, name, content, cache) => {
        const file = addFile(app, `notes/${name}.md`, content);
        app._files.get(file.path).cache = cache;
        app._editors.set(file.path, content);
        app._activeFile = file;
        app._ws['editor-change'](null, { file });
        return file;
    };
    const syncWrite = (app, file, text) => {
        app._editors.clear();
        app._activeFile = null;
        save(app, file, text);
        index(app, file);
    };
    const t44 = await start10();
    const f44 = typeUndo(t44.app, 'snippet', SNIPPET, codeCache(SNIPPET, SNIPPET.trimEnd()));
    // Same, but with a cache that cannot vouch for the block.
    const LISTED = '<div>\n# comment\n</div>\n';
    const f44b = typeUndo(t44.app, 'listed', LISTED, { sections: [] });
    await sleep(5300);
    syncWrite(t44.app, f44, '# Remote\n');
    syncWrite(t44.app, f44b, '# Remote Two\n');
    await sleep(40);
    assert.deepEqual(t44.app._renameCalls, [], 'synced writes do not rename');
    console.log('✓ 44. 沒有 H1、code block 內有 #：打字後復原，之後的同步寫入不改名');

    // --- 45: N2: the same note in both mode: the unfinished wait must not block file-open ---
    const t45 = await start10({ renameTrigger: 'both', fileOpenDebounceMs: 50 });
    const f45 = typeUndo(t45.app, 'open-again', SNIPPET, codeCache(SNIPPET, SNIPPET.trimEnd()));
    const f45b = typeUndo(t45.app, 'open-listed', LISTED, { sections: [] });
    await sleep(5300);
    // Code block: the wait is over; a later H1 is picked up on file-open.
    save(t45.app, f45, '# Opened\n');
    t45.app._files.get(f45.path).cache = { headings: [h1Heading('# Opened\n', 'Opened')] };
    t45.app._editors.clear();
    t45.app._ws['file-open'](f45);
    await sleep(100);
    assert.equal(t45.app._renameCalls.at(-1)?.to, 'notes/Opened.md');
    // Unvouched block: a synced write abandons the wait, so file-open works again.
    syncWrite(t45.app, f45b, '# Listed Remote\n');
    await sleep(40);
    assert.equal(t45.app._renameCalls.length, 1, 'the synced write itself does not rename');
    t45.app._ws['file-open'](f45b);
    await sleep(100);
    assert.equal(t45.app._renameCalls.at(-1).to, 'notes/Listed Remote.md');
    console.log('✓ 45. both 模式：復原後的等待不擋同一篇的 file-open 改名');

    // --- 46: no H1, a '# ' line inside %% comments, typed then undone ---
    const HIDDEN = '%%\n# hidden\n%%\n';
    const t46 = await start10();
    typeUndo(t46.app, 'commented', HIDDEN, {
        sections: [{ type: 'comment', position: { start: { offset: 0 }, end: { offset: HIDDEN.length - 1 } } }],
    });
    await sleep(5300);
    assert.deepEqual(t46.app._renameCalls, [], 'not renamed from text inside a comment');
    console.log('✓ 46. %% 註解內的 #：打字後復原不改名');

    // --- 47: the same comments, cache current: no trigger may rename from them ---
    const t47 = await start10({ renameTrigger: 'manual' });
    for (const [name, text, type, end] of [
        ['closed', HIDDEN, 'comment', HIDDEN.length - 1],
        ['unclosed', '%%timeit\n\n# Real', 'comment', 16],
        ['in-list', '- item\n\n  %%\n  # hidden\n  %%\n', 'list', 28],
    ]) {
        const file = addFile(t47.app, `notes/${name}.md`, text);
        t47.app._files.get(file.path).cache = {
            sections: [{ type, position: { start: { offset: 0 }, end: { offset: end } } }],
        };
        t47.app._activeFile = file;
        t47.plugin._commands.find((c) => c.id === 'rename-active-file-from-h1').checkCallback(false);
        await sleep(40);
    }
    assert.deepEqual(t47.app._renameCalls, [], 'no name taken from a comment');
    console.log('✓ 47. 無 H1 筆記：%% 註解（含未閉合、清單內）內的 # 不拿來改名');

    // --- 48: measured on a device: '# ' inside an HTML block, title on ---
    const HTML = '---\ntitle: "Title"\n---\n<div>\n# x\n</div>\n';
    const htmlCache = () => ({
        frontmatter: { title: 'Title' },
        sections: [
            { type: 'yaml', position: { start: { offset: 0 }, end: { offset: HTML.indexOf('\n<div>') } } },
            { type: 'html', position: { start: { offset: HTML.indexOf('<div>') }, end: { offset: HTML.length - 1 } } },
        ],
    });
    for (const trigger of ['edit', 'both']) {
        const t = await start10({ renameTrigger: trigger, fileOpenDebounceMs: 50, useFrontmatterTitle: true });
        const file = addFile(t.app, `notes/html-${trigger}.md`, HTML);
        t.app._files.get(file.path).cache = htmlCache();
        t.app._editors.set(file.path, HTML);
        t.app._activeFile = file;
        if (trigger === 'edit') typeAndIndex(t.app, file);
        else t.app._ws['file-open'](file);
        await sleep(200);
        assert.deepEqual(t.app._renameCalls, [{ from: `notes/html-${trigger}.md`, to: 'notes/Title.md' }], trigger);
    }
    console.log('✓ 48. HTML 區塊內的 # 不拿來改名，開啟 title 時用 title（edit 與開檔）');

    // --- 49: both mode, typed then undone, '# ' in a list-item fence: the wait ends ---
    const FENCED = '- item\n  ```\n  # comment\n  ```\n';
    const t49 = await start10({ renameTrigger: 'both', fileOpenDebounceMs: 50 });
    const f49 = typeUndo(t49.app, 'list-fence', FENCED, { sections: [] });
    await sleep(5300);
    save(t49.app, f49, '# Later\n');
    t49.app._files.get(f49.path).cache = { headings: [h1Heading('# Later\n', 'Later')] };
    t49.app._editors.clear();
    t49.app._ws['file-open'](f49);
    await sleep(100);
    assert.equal(t49.app._renameCalls.at(-1)?.to, 'notes/Later.md');
    console.log('✓ 49. both 模式：清單內 code fence 的 # 不再讓等待卡住');

    // --- 50: unindexed typing: manual, explain, batch, file-open and leave never use the old H1 ---
    const run50 = (app, plugin, id) => {
        const c = plugin._commands.find((x) => x.id === id);
        if (c.checkCallback) c.checkCallback(false); else c.callback();
    };
    for (const trigger of ['manual', 'file-open', 'leave']) {
        const t = await start10({ renameTrigger: trigger, fileOpenDebounceMs: 50 });
        const f = editing(t.app, `Old ${trigger}`, `New ${trigger}`);
        const other = addFile(t.app, 'notes/other.md', 'x\n');
        if (trigger === 'manual') {
            run50(t.app, t.plugin, 'explain-active-file');
            await sleep(40);
            assert.ok(notices.at(-1).includes('Not indexed yet'), notices.at(-1));
            run50(t.app, t.plugin, 'batch-preview-renames');
            await sleep(40);
            assert.equal(t.app._renameCalls.length, 0);
            run50(t.app, t.plugin, 'rename-active-file-from-h1');
        } else if (trigger === 'file-open') {
            t.app._ws['file-open'](f);
        } else {
            t.app._ws['file-open'](f);
            t.app._activeFile = other;
            t.app._ws['file-open'](other);
        }
        await sleep(120);
        assert.equal(t.app._renameCalls.length, 0, `${trigger}: the old H1 is not used`);
        save(t.app, f, `# New ${trigger}\n`);
        index(t.app, f);
        await sleep(60);
        assert.deepEqual(t.app._renameCalls, [{ from: `notes/Old ${trigger}.md`, to: `notes/New ${trigger}.md` }], trigger);
    }
    console.log('✓ 50. 打字後未索引：手動、開檔、離開都等索引，不用舊 H1');

    // --- 51: case-only rename on a case-insensitive store, then undo ---
    const t51 = await start10({ renameTrigger: 'manual' });
    const real51 = t51.app.fileManager.renameFile;
    // The temporary-name steps go through vault.rename (no link updater).
    t51.app.vault.rename = async (file, to) => {
        const from = file.path;
        await real51(file, to);
        setTimeout(() => t51.app._vault.raw?.(from), 5);
    };
    t51.app.vault.offref = () => {};
    t51.app.vault.adapter = { queue: async (task) => task() };
    t51.app.fileManager.renameFile = async (file, to) => {
        if (file.path.toLowerCase() === to.toLowerCase()) throw new Error('Destination file already exists!');
        await real51(file, to);
    };
    const f51 = addFile(t51.app, 'notes/caseonly.md', '# CaseOnly\n', 'CaseOnly');
    t51.app._activeFile = f51;
    run50(t51.app, t51.plugin, 'rename-active-file-from-h1');
    await sleep(1300); // two steps of at least 500 ms each
    assert.equal(f51.path, 'notes/CaseOnly.md');
    run50(t51.app, t51.plugin, 'undo-last-rename');
    await sleep(1300); // two steps of at least 500 ms each
    assert.equal(f51.path, 'notes/caseonly.md');
    assert.equal(t51.app._files.size, 1);
    console.log('✓ 51. 只改大小寫的改名與 Undo 在不分大小寫的儲存區成功');

    // --- 52: typed then undone, a synced write seconds later: no rename from it ---
    const t52 = await start10();
    const f52 = typeUndo(t52.app, 'undo-sync', SNIPPET, codeCache(SNIPPET, SNIPPET.trimEnd()));
    await sleep(300); // past the debounce, well inside the 5 s fallback
    syncWrite(t52.app, f52, '# Synced Soon\n');
    await sleep(60);
    assert.deepEqual(t52.app._renameCalls, []);
    console.log('✓ 52. edit 觸發：復原後幾秒內的同步寫入不改名');

    // --- 53: Undo pressed while a rename is still running: nothing is lost ---
    const t53 = await start10({ renameTrigger: 'manual' });
    const f53 = addFile(t53.app, 'notes/u0.md', '# u1\n', 'u1');
    t53.app._activeFile = f53;
    run50(t53.app, t53.plugin, 'rename-active-file-from-h1');
    await sleep(60);
    const real53 = t53.app.fileManager.renameFile;
    let release53;
    t53.app.fileManager.renameFile = async (file, to) => {
        await real53(file, to); // moved; the link update is still running
        if (to === 'notes/u2.md') await new Promise((r) => { release53 = r; });
    };
    const e53 = t53.app._files.get(f53.path);
    e53.content = '# u2\n';
    e53.cache = { headings: [h1Heading('# u2\n', 'u2')] };
    run50(t53.app, t53.plugin, 'rename-active-file-from-h1');
    await sleep(60);
    run50(t53.app, t53.plugin, 'undo-last-rename');
    await sleep(60);
    release53();
    await sleep(60);
    assert.equal(f53.path, 'notes/u1.md', 'the running rename is the one undone');
    run50(t53.app, t53.plugin, 'undo-last-rename');
    await sleep(60);
    assert.equal(f53.path, 'notes/u0.md', 'the earlier record is still there');
    console.log('✓ 53. 改名進行中按 Undo：排在後面執行，紀錄不遺失');

    // --- 54: saved, not indexed, and the old H1 still sits at its offsets ---
    const t54 = await start10();
    const f54 = addFile(t54.app, 'notes/x.md', '- Foo\n\n# Old\n');
    t54.app._files.get(f54.path).cache = { headings: [h1Heading('- Foo\n\n# Old\n', 'Old')] };
    t54.app._editors.set(f54.path, '# Foo\n\n# Old\n');
    t54.app._activeFile = f54;
    t54.app._ws['editor-change'](null, { file: f54 });
    save(t54.app, f54, '# Foo\n\n# Old\n');
    await sleep(250);
    assert.deepEqual(t54.app._renameCalls, [], 'the cache is from before the save');
    index(t54.app, f54);
    await sleep(40);
    assert.deepEqual(t54.app._renameCalls, [{ from: 'notes/x.md', to: 'notes/Foo.md' }]);
    console.log('✓ 54. 已存檔未索引：舊 H1 位置看似相符也不用舊快取');

    // --- 55: leave mode, typed then undone, switched away, synced write soon after ---
    const t55 = await start10({ renameTrigger: 'leave', fileOpenDebounceMs: 50 });
    const f55 = typeUndo(t55.app, 'left-behind', SNIPPET, codeCache(SNIPPET, SNIPPET.trimEnd()));
    const other55 = addFile(t55.app, 'notes/other55.md', 'x\n');
    t55.app._ws['file-open'](f55);
    t55.app._editors.clear();
    t55.app._activeFile = other55;
    t55.app._ws['file-open'](other55);
    await sleep(300);
    syncWrite(t55.app, f55, '# Synced While Away\n');
    await sleep(5300);
    assert.deepEqual(t55.app._renameCalls, []);
    console.log('✓ 55. 筆記關閉後幾秒內的同步寫入不改名');

    // --- 56: a new note whose template variable was not filled in ---
    const t56 = await start10({ renameTrigger: 'file-open', fileOpenDebounceMs: 20 });
    const f56 = addFile(t56.app, 'notes/new.md', '# {{title}}\n', '{{title}}');
    t56.app._activeFile = f56;
    t56.app._ws['file-open'](f56);
    await sleep(150);
    assert.deepEqual(t56.app._renameCalls, [], 'a placeholder H1 never becomes the name');
    const e56 = t56.app._files.get(f56.path);
    e56.content = '# Filled in\n';
    e56.cache = { headings: [h1Heading('# Filled in\n', 'Filled in')] };
    t56.app._ws['file-open'](f56);
    await sleep(150);
    assert.deepEqual(t56.app._renameCalls, [{ from: 'notes/new.md', to: 'notes/Filled in.md' }]);
    console.log('✓ 56. H1 還有未代入的範本變數：不改名，填好後照常改名');

    console.log('\nE2E smoke test: 76/76 scenarios passed（真實 production bundle main.js）');
})().catch((e) => { console.error('SMOKE TEST FAILED:', e); process.exit(1); });
