/**
 * i18n.ts — minimal string-table i18n (pure, no obsidian import).
 * main.ts injects Obsidian's getLanguage() via setLocaleFromLanguage();
 * en is the fallback everywhere, so Node/vitest environments see English.
 * Placeholders use {name} syntax.
 */
const en = {
    // Notices
    'notice.renamed': 'H1Aligner: renamed → {name}',
    'notice.renamedTags': 'H1Aligner: renamed → {name} (+{count} tags)',
    'notice.skipped': 'H1Aligner: skipped ({reason})',
    'notice.skippedTags': 'H1Aligner: skipped ({reason}) — moved {count} tag(s) to frontmatter',
    'notice.tagsMoved': 'H1Aligner: moved {count} tag(s) to frontmatter',
    'notice.error': 'H1Aligner error: {message}',
    'notice.nothingToUndo': 'H1Aligner: nothing to undo',
    'notice.undoMoved': 'H1Aligner: cannot undo — file was moved or deleted',
    'notice.undoOccupied': 'H1Aligner: cannot undo — original name is occupied',
    'notice.undone': 'H1Aligner: undone → {path}',
    'notice.undoFailed': 'H1Aligner: undo failed',
    'notice.batchRunning': 'H1Aligner: a batch scan is already running',
    'notice.scanning': 'H1Aligner: scanning {count} notes…',
    'notice.batchDone': 'H1Aligner: batch renamed {done} file(s)',
    'notice.batchChanged': '{count} skipped (changed since preview)',
    'notice.batchFailed': '{count} skipped/failed',
    'notice.invalidPatterns': 'H1Aligner: invalid exclude pattern(s) ignored:\n{patterns}',
    'notice.invalidPatternsBlocked':
        'H1Aligner: fix the invalid exclude patterns before renaming files.',
    'notice.batchSettingsChanged':
        'H1Aligner: settings changed since this preview. Create a new preview before applying renames.',
    'notice.locked': 'H1Aligner: locked — {name} will not be renamed',
    'notice.unlocked': 'H1Aligner: unlocked — {name}',
    'notice.lockDisabled':
        '"Respect frontmatter lock" is off in settings — this lock is inactive',
    'notice.undoButton': 'Undo',
    'notice.undoSuperseded':
        'H1Aligner: that rename is no longer the latest — use the Undo command',
    // Commands
    'cmd.renameActive': 'Rename active file from first H1',
    'cmd.batchPreview': 'Preview all renames (dry run)',
    'cmd.undo': 'Undo last rename',
    'cmd.showActivity': 'Show recent activity',
    'cmd.toggleLock': 'Lock or unlock this note',
    'cmd.explain': 'Explain this note',
    // File context menu
    'menu.lock': 'Lock this note',
    'menu.unlock': 'Unlock this note',
    'menu.renameFromH1': 'Rename from first H1',
    'menu.previewFolder': 'Preview renames in this folder',
    // Explain
    'explain.paused':
        'H1Aligner: renaming is paused until the invalid exclude pattern in settings is fixed — {path} will not be renamed automatically, manually, or by batch apply.',
    'explain.ignored':
        'H1Aligner: {path} is in an ignored folder — automatic and manual rename both skip it.',
    'explain.notIncluded':
        'H1Aligner: {path} is outside the include-folders whitelist — automatic rename skips it; the manual command can still rename it.',
    'explain.excludedPattern':
        'H1Aligner: {path} matches an exclude-filename pattern — automatic rename skips it; the manual command can still rename it.',
    'explain.notIncludedManualSkip':
        'H1Aligner: {path} is outside the include-folders whitelist — automatic rename skips it, and the manual command would also skip it ({reason}).',
    'explain.excludedPatternManualSkip':
        'H1Aligner: {path} matches an exclude-filename pattern — automatic rename skips it, and the manual command would also skip it ({reason}).',
    'explain.wouldRename': 'H1Aligner: {path} would be renamed → {name}',
    'explain.wouldRenameFromTitle':
        'H1Aligner: {path} has no H1 — it would be renamed → {name} (name taken from the frontmatter title)',
    'explain.skip': 'H1Aligner: {path} would not be renamed ({reason})',
    'explain.error': 'H1Aligner: could not explain {path}: {message}',
    // Batch modal
    'batch.summary': '{renamable} of {total} note(s) would be renamed.',
    'batch.outOfScope':
        '{count} note(s) are outside the current folder/pattern filters (not listed below).',
    'batch.folderScope': 'Previewing notes under {folder} only.',
    'batch.outOfScopeFolder':
        '{count} note(s) in this folder are excluded by the ignore/include/exclude settings (not listed below).',
    'batch.hint': 'Targets are re-checked at apply time; notes whose H1 changed meanwhile are skipped.',
    'batch.settingsSnapshot':
        'This preview is tied to the current rename settings. Create a new preview after changing them.',
    'batch.more': '…and {count} more rename(s)',
    'batch.moreItems': '…and {count} more item(s)',
    'batch.skippedHeader': 'Skipped {count} note(s):',
    'batch.invalidPatterns':
        'Fix the invalid exclude patterns in Settings before applying renames. Preview is still available, but no files will be changed.',
    'batch.group.rename': 'Rename ({count})',
    'batch.group.conflict': 'Conflicts ({count})',
    'batch.group.error': 'Errors ({count})',
    'batch.group.skipped': 'Skipped ({count})',
    'batch.group.excluded': 'These notes are not included in this batch.',
    'batch.reason.locked': 'Frontmatter lock',
    'batch.reason.noH1': 'No first H1',
    'batch.reason.unfilledTemplate': 'Heading still has an unfilled template variable',
    'batch.reason.emptyAfterSanitize': 'Filename is empty after sanitising',
    'batch.reason.sameName': 'Already matches the first H1',
    'batch.reason.caseOnly': 'Case-only rename is disabled',
    'batch.reason.collision': 'Target filename already exists',
    'batch.reason.duplicateTarget': 'Duplicate target in this batch',
    'batch.reason.inProgress': 'Already being renamed',
    'batch.reason.notIndexed': 'Not indexed yet — try again in a moment',
    'notice.manualWaiting': 'H1Aligner: waiting for Obsidian to save and index this note, then renaming (typing again cancels)',
    'notice.ghostEntry': 'H1Aligner: a leftover entry "{path}" may show next to the renamed note. Do not delete it (that deletes the note). Restart Obsidian to clear it.',
    'batch.reason.error': 'Rename failed: {message}',
    'batch.reason.unknown': 'Unknown error',
    'batch.close': 'Close',
    'batch.apply': 'Apply {count} rename(s)',
    // Activity modal
    'activity.title': 'H1Aligner activity (this session)',
    'activity.empty': 'No rename activity this session yet.',
    'activity.copy': 'Copy',
    'activity.copied': 'H1Aligner: activity log copied ({count})',
    'activity.copyFailed': 'H1Aligner: could not copy to the clipboard',
    // Onboarding modal
    'onboard.title': 'H1Aligner — the one-way contract',
    'onboard.body1':
        'This plugin renames files to match their first H1. It is one-way: the H1 is always the source of truth, so a manual filename change that diverges from the H1 will be reverted on the next trigger.',
    'onboard.body2':
        'Date-named daily notes are protected by default, and any note can opt out with "h1aligner-lock: true" in its frontmatter. You can change everything later in Settings.',
    'onboard.keepAuto': 'Keep automatic (on file open)',
    'onboard.manualOnly': 'Start with Manual only',
    // Settings — trigger
    'set.trigger.name': 'Rename trigger',
    'set.trigger.desc':
        'When to rename automatically. "On file open" renames when you switch to a note; "After editing" renames after you pause typing; "Both" combines the two; "On leaving a note" renames the note you just switched away from (never touches what you are looking at); "Manual only" leaves it to the command.',
    'set.trigger.fileOpen': 'On file open',
    'set.trigger.edit': 'After editing (debounced)',
    'set.trigger.both': 'Both (file open + after editing)',
    'set.trigger.leave': 'On leaving a note',
    'set.trigger.manual': 'Manual only',
    // Settings — scope
    'set.scope.heading': 'Scope',
    'set.ignore.name': 'Ignore folders',
    'set.ignore.desc':
        'Folder paths to ignore, separated by commas or semicolons (`,` `;` or full-width `，` `；`; put double quotes around a name that contains one, e.g. "a,b"; prefix match; / means the vault root layer). Ignored folders are never auto-renamed, even if they also appear in Include. Ignore wins. The Obsidian config folder is always ignored. Default: .trash',
    'set.include.name': 'Include only these folders',
    'set.include.desc':
        'Whitelist, separated by commas or semicolons (`,` `;` or full-width `，` `；`; put double quotes around a name that contains one, e.g. "a,b"). When non-empty, ONLY notes inside these folders are auto-renamed. You can list several, e.g. /, notes. Use / for the vault root layer (root files only). Leave empty to process the whole vault. Ignore takes priority if the same folder is in both lists. The manual rename command is not limited by this whitelist (Ignore still applies).',
    'set.scope.conflict.name': 'Folder list conflict',
    'set.scope.conflict':
        'These folders are in both Ignore and Include: {folders}. Ignore wins — they will not be auto-renamed. The manual command also skips ignored folders.',
    'set.exclude.name': 'Exclude filename patterns',
    'set.exclude.desc':
        'One regular expression per line, tested against the note name (without .md). Unanchored substring match — use ^ and $ for exact names. Matching notes are not auto-renamed (the manual command still works). The default protects date-named daily notes.',
    'set.exclude.invalid': 'Invalid pattern(s):\n{patterns}',
    'set.exclude.pending':
        'Invalid patterns are not used for new renames. H1Aligner pauses all new renames until every pattern is valid.',
    'set.exclude.active': 'Currently active rules:\n{patterns}',
    'set.exclude.none': 'There are no active exclude rules.',
    'set.exclude.announcement.invalid': 'Exclude patterns contain errors. Renaming is paused.',
    'set.exclude.announcement.valid': 'Exclude patterns are valid. Renaming is available.',
    'set.lock.name': 'Respect frontmatter lock',
    'set.lock.desc':
        'Skip notes whose frontmatter contains "h1aligner-lock: true".',
    // Settings — naming
    'set.naming.heading': 'Naming',
    'set.template.name': 'Filename template',
    'set.template.desc':
        'Tokens: {{h1}} (the heading — REQUIRED; templates without it are treated as plain {{h1}}), {{date}} (file creation date, YYYY-MM-DD), {{date:FORMAT}} with YYYY/MM/DD/HH/mm/ss. Creation date keeps renames stable. Default: {{h1}}',
    'set.collision.name': 'When the target name is taken',
    'set.collision.desc':
        'Skip leaves the note untouched; Number appends the first free " 1", " 2", …',
    'set.collision.skip': 'Skip (safe default)',
    'set.collision.number': 'Append a number',
    'set.caseOnly.name': 'Allow case-only renames',
    'set.caseOnly.desc':
        'Rename "linker.md" to "Linker.md" when only the capitalisation differs. Turn off to keep the file tree still.',
    'set.fmTitle.name': 'Use frontmatter title when there is no H1',
    'set.fmTitle.desc':
        'Notes without a first H1 are renamed from their frontmatter "title" (text only); a first H1 always wins. At rename time the title is taken from the editor\'s current content or the file\'s content, because Obsidian\'s cache can lag behind an edit.',
    'set.alias.name': 'Preserve old name as alias',
    'set.alias.desc':
        'Adds the previous filename to frontmatter aliases so the old name still works in the quick switcher. Not removed on undo.',
    'set.trim.name': 'Trim whitespace',
    'set.trim.desc': 'Strip leading and trailing whitespace from the H1 text.',
    'set.replace.name': 'Replace illegal characters',
    'set.replace.desc':
        'Replace characters that are invalid on Windows (\\ / : * ? " < > |) or break Obsidian links (# ^ [ ]) with the replacement character. Path separators are always replaced.',
    'set.replChar.name': 'Replacement character',
    'set.replChar.desc':
        'Single character used to replace illegal characters (illegal characters themselves are rejected; leave empty to delete instead). Default: single space.',
    'set.maxLen.name': 'Maximum filename length',
    'set.maxLen.desc':
        'Truncate filenames longer than this many characters (1-255; filenames are additionally capped at 255 bytes for filesystem compatibility). Default: 150.',
    'set.preview.name': 'Preview',
    'set.preview.desc':
        "Type a sample H1 to see the filename it would produce with the current settings. Date tokens preview with the current time; real renames use each file's creation time.",
    'set.preview.empty': '→ (empty after sanitising — would be skipped)',
    // Settings — notifications
    'set.notif.heading': 'Notifications',
    'set.notice.name': 'Notice level',
    'set.notice.desc':
        'Applies to automatic renames only; the manual command and batch apply always report. "All" also announces tag moves to frontmatter.',
    'set.notice.off': 'Off (quiet)',
    'set.notice.errors': 'Errors only',
    'set.notice.all': 'All renames',
    // Settings — advanced
    'set.adv.heading': 'Advanced',
    'set.debounceOpen.name': 'File-open debounce (ms)',
    'set.debounceOpen.desc': 'Wait time after a file-open before renaming. Default: 100.',
    'set.debounceEdit.name': 'Edit debounce (ms)',
    'set.debounceEdit.desc':
        'Typing pause required before an "After editing" rename fires. Keep this generous — renaming mid-typing is disruptive. Obsidian saves about 2 seconds after you stop typing and the rename waits for that, so a value below 2000 does not rename any sooner. Default: 2000.',
    // Settings — experimental: move tags to frontmatter
    'set.exp.heading': 'Experimental',
    'set.exp.warning':
        'Still under active development; behavior may change, and some edge cases may not be fully handled yet. If you’re unsure, keep the feature below off, and try it first on a backup or a small folder.',
    'set.tagmove.name': 'Move tags to frontmatter (experimental)',
    'set.tagmove.desc':
        'When a rename runs, collect inline #tags from the note body into the "tags" frontmatter property. Warning: depending on the mode below this modifies the note body; the frontmatter block is rewritten (YAML comments inside it are removed); tags are only collected when the rename flow runs, never while you are typing (edit trigger); tag names are moved verbatim and never cleaned up or renamed. Make sure the File Recovery core plugin is enabled before use.',
    'set.tagmove.body.name': 'Body tag handling',
    'set.tagmove.body.desc':
        'What happens to the #tags left in the note body after collecting them. "Remove whole tag" also removes one space before the tag — a tag in the middle of a sentence will change the sentence.',
    'set.tagmove.body.keep': 'Keep (copy only)',
    'set.tagmove.body.removeHash': 'Remove the # (keep the word)',
    'set.tagmove.body.removeTag': 'Remove whole tag',
    'set.tagmove.ignore.name': 'Tags to ignore',
    'set.tagmove.ignore.desc':
        'One per line or comma-separated; a leading # is optional. Nested tags match by full name; case is ignored.',
    // {count} is an integer
    'batch.tagCount': '+{count} tags',
    'batch.tagCountBody': '+{count} tags (body will be modified)',
} as const;

export type LocaleKey = keyof typeof en;

const zhTW: Record<LocaleKey, string> = {
    'notice.renamed': 'H1Aligner：已改名 → {name}',
    'notice.renamedTags': 'H1Aligner：已改名 → {name}（+{count} 個 tag）',
    'notice.skipped': 'H1Aligner：已跳過（{reason}）',
    'notice.skippedTags': 'H1Aligner：已跳過（{reason}） — 已搬移 {count} 個 tag 到 frontmatter',
    'notice.tagsMoved': 'H1Aligner：已搬移 {count} 個 tag 到 frontmatter',
    'notice.error': 'H1Aligner 錯誤：{message}',
    'notice.nothingToUndo': 'H1Aligner：沒有可復原的改名',
    'notice.undoMoved': 'H1Aligner：無法復原 — 檔案已被移動或刪除',
    'notice.undoOccupied': 'H1Aligner：無法復原 — 原檔名已被占用',
    'notice.undone': 'H1Aligner：已復原 → {path}',
    'notice.undoFailed': 'H1Aligner：復原失敗',
    'notice.batchRunning': 'H1Aligner：批次掃描已在進行中',
    'notice.scanning': 'H1Aligner：掃描 {count} 篇筆記中…',
    'notice.batchDone': 'H1Aligner：批次改名 {done} 個檔案',
    'notice.batchChanged': '{count} 個已跳過（預覽後內容有變動）',
    'notice.batchFailed': '{count} 個跳過/失敗',
    'notice.invalidPatterns': 'H1Aligner：以下無效的排除 pattern 已被忽略：\n{patterns}',
    'notice.invalidPatternsBlocked': 'H1Aligner：請先修正無效的排除規則，才能改名檔案。',
    'notice.batchSettingsChanged': 'H1Aligner：預覽後設定已變更，請重新產生預覽再套用改名。',
    'notice.locked': 'H1Aligner：已鎖定 → {name} 將不會被改名',
    'notice.unlocked': 'H1Aligner：已解除鎖定 → {name}',
    'notice.lockDisabled': '設定中的「尊重 frontmatter 鎖」目前為關閉 — 此鎖定暫不生效',
    'notice.undoButton': '復原',
    'notice.undoSuperseded': 'H1Aligner：該次改名已不是最新 — 請改用復原指令',
    'cmd.renameActive': 'Rename active file from first H1（依第一個 H1 改名目前檔案）',
    'cmd.batchPreview': 'Preview all renames (dry run)（批次預覽）',
    'cmd.undo': 'Undo last rename（復原上一次改名）',
    'cmd.showActivity': 'Show recent activity（顯示活動紀錄）',
    'cmd.toggleLock': 'Lock or unlock this note（鎖定或解除鎖定目前筆記）',
    'cmd.explain': 'Explain this note（說明這則筆記）',
    'menu.lock': '鎖定此筆記',
    'menu.unlock': '解除鎖定此筆記',
    'menu.renameFromH1': '依第一個 H1 改名',
    'menu.previewFolder': '預覽這個資料夾的改名',
    'explain.paused':
        'H1Aligner：設定中的排除規則有無效項目，改名已暫停 — 修正之前，{path} 不會被自動、手動或批次套用改名。',
    'explain.ignored':
        'H1Aligner：{path} 位於忽略資料夾 — 自動與手動改名都會跳過。',
    'explain.notIncluded':
        'H1Aligner：{path} 不在僅套用白名單內 — 自動改名會跳過；手動指令仍可改名。',
    'explain.excludedPattern':
        'H1Aligner：{path} 符合排除檔名 pattern — 自動改名會跳過；手動指令仍可改名。',
    'explain.notIncludedManualSkip':
        'H1Aligner：{path} 不在僅套用白名單內 — 自動改名會跳過，手動指令也會跳過（{reason}）。',
    'explain.excludedPatternManualSkip':
        'H1Aligner：{path} 符合排除檔名 pattern — 自動改名會跳過，手動指令也會跳過（{reason}）。',
    'explain.wouldRename': 'H1Aligner：{path} 將會改名 → {name}',
    'explain.wouldRenameFromTitle':
        'H1Aligner：{path} 沒有 H1 — 將會改名 → {name}（名稱取自 frontmatter 的 title）',
    'explain.skip': 'H1Aligner：{path} 不會被改名（{reason}）',
    'explain.error': 'H1Aligner：無法說明 {path}：{message}',
    'batch.summary': '{total} 篇筆記中有 {renamable} 篇會被改名。',
    'batch.outOfScope': '{count} 則筆記在目前的資料夾／pattern 篩選之外（不列在下方）。',
    'batch.folderScope': '只預覽 {folder} 底下的筆記。',
    'batch.outOfScopeFolder': '這個資料夾中有 {count} 則筆記被忽略／僅套用／排除設定排除（不列在下方）。',
    'batch.hint': '套用時會重新核對目標檔名；預覽後 H1 有變動的筆記會被跳過。',
    'batch.settingsSnapshot': '此預覽綁定目前的改名設定；變更設定後請重新產生預覽。',
    'batch.more': '…還有 {count} 筆會被改名',
    'batch.moreItems': '…還有 {count} 個項目',
    'batch.skippedHeader': '跳過 {count} 篇筆記：',
    'batch.invalidPatterns': '請先到設定修正無效的排除規則再套用改名。仍可預覽，但不會變更任何檔案。',
    'batch.group.rename': '可改名（{count}）',
    'batch.group.conflict': '衝突（{count}）',
    'batch.group.error': '錯誤（{count}）',
    'batch.group.skipped': '略過（{count}）',
    'batch.group.excluded': '這些筆記不會納入本次改名。',
    'batch.reason.locked': 'frontmatter 已鎖定',
    'batch.reason.noH1': '沒有第一個 H1',
    'batch.reason.unfilledTemplate': '標題還有未代入的範本變數',
    'batch.reason.emptyAfterSanitize': '清理後的檔名為空',
    'batch.reason.sameName': '檔名已和第一個 H1 相同',
    'batch.reason.caseOnly': '已停用只變更大小寫的改名',
    'batch.reason.collision': '目標檔名已存在',
    'batch.reason.duplicateTarget': '本批次有重複目標檔名',
    'batch.reason.inProgress': '正在改名中',
    'batch.reason.notIndexed': 'Obsidian 還沒索引完，請稍後再試',
    'notice.manualWaiting': 'H1Aligner：等 Obsidian 存檔並索引完成後改名（繼續打字會取消）',
    'notice.ghostEntry': 'H1Aligner：改名後可能多出一個舊名稱的殘影「{path}」。請不要刪除它（會連筆記一起刪掉），重新啟動 Obsidian 就會消失。',
    'batch.reason.error': '改名失敗：{message}',
    'batch.reason.unknown': '未知錯誤',
    'batch.close': '關閉',
    'batch.apply': '套用 {count} 筆改名',
    'activity.title': 'H1Aligner 活動紀錄（本次工作階段）',
    'activity.empty': '本次工作階段尚無改名活動。',
    'activity.copy': '複製',
    'activity.copied': 'H1Aligner：已複製 {count} 筆活動紀錄',
    'activity.copyFailed': 'H1Aligner：無法複製到剪貼簿',
    'onboard.title': 'H1Aligner — 單向契約',
    'onboard.body1':
        '此外掛會把檔名改成與第一個 H1 一致。方向是單向的：H1 永遠是唯一事實來源，手動改的檔名若與 H1 不符，下次觸發時會被改回來。',
    'onboard.body2':
        '日期命名的 daily notes 預設受保護；任何筆記都可以在 frontmatter 加上 "h1aligner-lock: true" 排除。之後都可以在設定中調整。',
    'onboard.keepAuto': '保持自動（開檔時改名）',
    'onboard.manualOnly': '先用手動模式',
    'set.trigger.name': '改名觸發時機',
    'set.trigger.desc':
        '自動改名的時機。「開檔時」在切換到筆記時改名；「編輯後」在停止打字後改名；「兩者皆啟用」同時套用前兩者；「切離筆記時」在你切換到別的筆記時，替剛離開的那篇改名（絕不動你正在看的檔案）；「僅手動」只透過指令改名。',
    'set.trigger.fileOpen': '開檔時',
    'set.trigger.edit': '編輯後（延遲觸發）',
    'set.trigger.both': '兩者皆啟用（開檔＋編輯後）',
    'set.trigger.leave': '切離筆記時',
    'set.trigger.manual': '僅手動',
    'set.scope.heading': '套用範圍',
    'set.ignore.name': '忽略資料夾',
    'set.ignore.desc':
        '要忽略的資料夾路徑，用逗號或分號分隔（半形 , ; 或全形 ， ； 皆可；名稱本身含逗號或分號時用半形雙引號包起來，例如 "a,b"；前綴比對；/ 代表 vault 根目錄層）。被忽略的資料夾即使也出現在「僅套用」裡，自動改名仍不會套用（忽略優先）。設定資料夾一律自動忽略。預設：.trash',
    'set.include.name': '僅套用於這些資料夾',
    'set.include.desc':
        '白名單，用逗號或分號分隔多個資料夾（半形 , ; 或全形 ， ； 皆可；名稱本身含逗號或分號時用半形雙引號包起來，例如 "a,b"）。填寫後「只有」這些資料夾內的筆記會被自動改名。可同時列出多個，例如：/, notes。輸入 / 代表 vault 根目錄那一層（不含子資料夾）；留空則套用整個 vault。若同一資料夾也在「忽略資料夾」裡，忽略優先。手動指令不受此白名單限制（仍受忽略清單限制）。',
    'set.scope.conflict.name': '資料夾清單衝突',
    'set.scope.conflict':
        '這些資料夾同時出現在「忽略」與「僅套用」：{folders}。忽略優先，自動改名不會套用。手動指令也會跳過被忽略的資料夾。',
    'set.exclude.name': '排除檔名 pattern',
    'set.exclude.desc':
        '每行一條正規表達式，比對筆記名稱（不含 .md）。未錨定的子字串比對 — 精確比對請用 ^ 與 $。符合的筆記不會被自動改名（手動指令仍可用）。預設保護日期命名的 daily notes。',
    'set.exclude.invalid': '無效的 pattern：\n{patterns}',
    'set.exclude.pending': '無效的 pattern 不會用於新的改名；所有 pattern 都有效前，H1Aligner 會暫停新的改名操作。',
    'set.exclude.active': '目前生效的規則：\n{patterns}',
    'set.exclude.none': '目前沒有生效的排除規則。',
    'set.exclude.announcement.invalid': '排除規則有錯誤，已暫停改名。',
    'set.exclude.announcement.valid': '排除規則有效，可進行改名。',
    'set.lock.name': '尊重 frontmatter 鎖',
    'set.lock.desc': '跳過 frontmatter 含 "h1aligner-lock: true" 的筆記。',
    'set.naming.heading': '命名規則',
    'set.template.name': '檔名模板',
    'set.template.desc':
        '可用 token：{{h1}}（標題 — 必填；模板缺少它時整個模板視為 {{h1}}）、{{date}}（檔案建立日期，YYYY-MM-DD）、{{date:格式}} 支援 YYYY/MM/DD/HH/mm/ss。使用建立日期可保持改名穩定。預設：{{h1}}',
    'set.collision.name': '目標檔名已存在時',
    'set.collision.desc': '「跳過」保持原狀；「加序號」附加第一個可用的 " 1"、" 2"、…',
    'set.collision.skip': '跳過（安全預設）',
    'set.collision.number': '加序號',
    'set.caseOnly.name': '允許僅大小寫差異的改名',
    'set.caseOnly.desc':
        '當只有大小寫不同時仍改名（如 "linker.md" → "Linker.md"）。關閉可讓檔案樹保持安定。',
    'set.fmTitle.name': '沒有 H1 時使用 frontmatter 的 title',
    'set.fmTitle.desc':
        '沒有第一個 H1 的筆記改用 frontmatter 的 "title"（純文字）取檔名；有 H1 一律以 H1 為準。改名時 title 以編輯器目前的內容或檔案內容為準，因為 Obsidian 的快取可能比實際編輯慢一步。',
    'set.alias.name': '將舊檔名保留為別名',
    'set.alias.desc':
        '把舊檔名加入 frontmatter 的 aliases，讓舊名稱仍可在快速切換器搜尋到。復原時不會移除。',
    'set.trim.name': '修剪空白',
    'set.trim.desc': '移除 H1 文字前後的空白。',
    'set.replace.name': '取代非法字元',
    'set.replace.desc':
        '將 Windows 不允許（\\ / : * ? " < > |）或破壞 Obsidian 連結（# ^ [ ]）的字元換成取代字元。路徑分隔符一律取代。',
    'set.replChar.name': '取代字元',
    'set.replChar.desc':
        '取代非法字元用的單一字元（非法字元本身會被拒絕；留空表示直接刪除）。預設：半形空白。',
    'set.maxLen.name': '檔名長度上限',
    'set.maxLen.desc':
        '超過此字數的檔名會被截斷（1-255；另外一律受 255 bytes 的檔案系統上限保護）。預設：150。',
    'set.preview.name': '預覽',
    'set.preview.desc':
        '輸入範例 H1，即時顯示目前設定會產生的檔名。日期 token 以現在時間預覽；實際改名使用各檔案的建立時間。',
    'set.preview.empty': '→（清理後為空 — 將被跳過）',
    'set.notif.heading': '通知',
    'set.notice.name': '通知層級',
    'set.notice.desc':
        '僅影響自動改名；手動指令與批次套用一律回報。「全部」也會通知 tag 移至 frontmatter。',
    'set.notice.off': '關閉（安靜）',
    'set.notice.errors': '僅錯誤',
    'set.notice.all': '全部改名',
    'set.adv.heading': '進階',
    'set.debounceOpen.name': '開檔延遲（毫秒）',
    'set.debounceOpen.desc': '開檔後等待多久才改名。預設：100。',
    'set.debounceEdit.name': '編輯延遲（毫秒）',
    'set.debounceEdit.desc':
        '「編輯後」觸發需要的停止打字時間。建議保持寬鬆 — 打字中改名會干擾書寫。Obsidian 在停止打字約 2 秒後才存檔，改名會等存檔完成，所以設低於 2000 也不會更快。預設：2000。',
    'set.exp.heading': '實驗性功能',
    'set.exp.warning':
        '仍在持續開發中，行為可能變動，部分邊界情況也可能尚未完全處理好。不確定時，請先保持下方功能關閉，並建議先在備份或小範圍資料夾測試。',
    'set.tagmove.name': '將內文 tag 移到 frontmatter（實驗性）',
    'set.tagmove.desc':
        'Rename 執行時，把筆記內文的 #tag 整理進 frontmatter 的 tags 屬性。注意：依下方模式，本功能會修改筆記內文；frontmatter 區塊會被重寫（其中的 YAML 註解會被移除）；只在 rename 流程執行時整理，打字中（編輯觸發）絕不執行；tag 名稱原樣搬移，不會自動清理或改名。使用前請先確認已啟用 File Recovery 核心外掛。',
    'set.tagmove.body.name': '內文 tag 處置',
    'set.tagmove.body.desc':
        '搬移後內文原有 #tag 的處理方式。「整個移除」會連同 tag 前的一個空白一起刪除 — 句子中間的 tag 被移除後句子會改變。',
    'set.tagmove.body.keep': '保留（僅複製）',
    'set.tagmove.body.removeHash': '移除 #（保留文字）',
    'set.tagmove.body.removeTag': '整個移除',
    'set.tagmove.ignore.name': '忽略的 tag',
    'set.tagmove.ignore.desc':
        '一行一個或用逗號分隔，開頭的 # 可有可無。巢狀 tag 以全名比對，不分大小寫。',
    'batch.tagCount': '+{count} 個 tag',
    'batch.tagCountBody': '+{count} 個 tag（內文將被修改）',
};

const ja: Record<LocaleKey, string> = {
    'notice.renamed': 'H1Aligner：リネームしました → {name}',
    'notice.renamedTags': 'H1Aligner：リネームしました → {name}（+{count} タグ）',
    'notice.skipped': 'H1Aligner：スキップしました（{reason}）',
    'notice.skippedTags':
        'H1Aligner：スキップしました（{reason}） — {count} 件のタグを frontmatter へ移動しました',
    'notice.tagsMoved': 'H1Aligner：{count} 件のタグを frontmatter へ移動しました',
    'notice.error': 'H1Aligner エラー：{message}',
    'notice.nothingToUndo': 'H1Aligner：取り消せるリネームはありません',
    'notice.undoMoved': 'H1Aligner：取り消せません — ファイルが移動または削除されています',
    'notice.undoOccupied': 'H1Aligner：取り消せません — 元のファイル名は既に使用されています',
    'notice.undone': 'H1Aligner：取り消しました → {path}',
    'notice.undoFailed': 'H1Aligner：取り消しに失敗しました',
    'notice.batchRunning': 'H1Aligner：一括スキャンは既に実行中です',
    'notice.scanning': 'H1Aligner：{count} 件のノートをスキャン中…',
    'notice.batchDone': 'H1Aligner：一括リネーム {done} 件完了',
    'notice.batchChanged': '{count} 件スキップ（プレビュー後に変更あり）',
    'notice.batchFailed': '{count} 件スキップ/失敗',
    'notice.invalidPatterns': 'H1Aligner：無効な除外パターンを無視しました：\n{patterns}',
    'notice.invalidPatternsBlocked': 'H1Aligner：ファイルをリネームする前に無効な除外パターンを修正してください。',
    'notice.batchSettingsChanged': 'H1Aligner：プレビュー後に設定が変更されました。リネームを適用する前に新しいプレビューを作成してください。',
    'notice.locked': 'H1Aligner：ロックしました → {name} はリネームされません',
    'notice.unlocked': 'H1Aligner：ロックを解除しました → {name}',
    'notice.lockDisabled': '設定の「フロントマターのロックを尊重」がオフのため、このロックは無効です',
    'notice.undoButton': '元に戻す',
    'notice.undoSuperseded':
        'H1Aligner：そのリネームは最新ではありません — 元に戻すコマンドを使用してください',
    'cmd.renameActive': 'Rename active file from first H1（最初の H1 でリネーム）',
    'cmd.batchPreview': 'Preview all renames (dry run)（一括プレビュー）',
    'cmd.undo': 'Undo last rename（直前のリネームを取り消す）',
    'cmd.showActivity': 'Show recent activity（アクティビティを表示）',
    'cmd.toggleLock': 'Lock or unlock this note（このノートをロック/ロック解除）',
    'cmd.explain': 'Explain this note（このノートを説明する）',
    'menu.lock': 'このノートをロック',
    'menu.unlock': 'このノートのロックを解除',
    'menu.renameFromH1': '最初の H1 でリネーム',
    'menu.previewFolder': 'このフォルダのリネームをプレビュー',
    'explain.paused':
        'H1Aligner：設定の除外パターンに無効なものがあるため、リネームは一時停止中です — 修正するまで {path} は自動・手動・一括適用のいずれでもリネームされません。',
    'explain.ignored':
        'H1Aligner：{path} は除外フォルダ内です — 自動・手動リネームはどちらもスキップします。',
    'explain.notIncluded':
        'H1Aligner：{path} は対象フォルダのホワイトリスト外です — 自動リネームはスキップしますが、手動コマンドではリネームできます。',
    'explain.excludedPattern':
        'H1Aligner：{path} は除外ファイル名パターンに一致します — 自動リネームはスキップしますが、手動コマンドではリネームできます。',
    'explain.notIncludedManualSkip':
        'H1Aligner：{path} は対象フォルダのホワイトリスト外です — 自動リネームはスキップし、手動コマンドでもスキップされます（{reason}）。',
    'explain.excludedPatternManualSkip':
        'H1Aligner：{path} は除外ファイル名パターンに一致します — 自動リネームはスキップし、手動コマンドでもスキップされます（{reason}）。',
    'explain.wouldRename': 'H1Aligner：{path} は {name} にリネームされます',
    'explain.wouldRenameFromTitle':
        'H1Aligner：{path} には H1 がありません — {name} にリネームされます（名前は frontmatter の title から取得）',
    'explain.skip': 'H1Aligner：{path} はリネームされません（{reason}）',
    'explain.error': 'H1Aligner：{path} を説明できません：{message}',
    'batch.summary': '{total} 件のノートのうち {renamable} 件がリネーム対象です。',
    'batch.outOfScope':
        '{count} 件のノートは現在のフォルダ／パターン絞り込みの対象外です（下には表示しません）。',
    'batch.folderScope': '{folder} 以下のノートのみをプレビューしています。',
    'batch.outOfScopeFolder':
        'このフォルダ内の {count} 件のノートは除外／対象フォルダ／除外パターン設定の対象外です（下には表示しません）。',
    'batch.hint': '適用時にリネーム先を再確認します。プレビュー後に H1 が変更されたノートはスキップされます。',
    'batch.settingsSnapshot': 'このプレビューは現在のリネーム設定に紐づいています。設定を変更した後は新しいプレビューを作成してください。',
    'batch.more': '…ほか {count} 件がリネーム対象',
    'batch.moreItems': '…ほか {count} 件',
    'batch.skippedHeader': '{count} 件のノートをスキップ：',
    'batch.invalidPatterns': '設定で無効な除外パターンを修正してからリネームを適用してください。プレビューはできますが、ファイルは変更されません。',
    'batch.group.rename': 'リネーム対象（{count}）',
    'batch.group.conflict': '競合（{count}）',
    'batch.group.error': 'エラー（{count}）',
    'batch.group.skipped': 'スキップ（{count}）',
    'batch.group.excluded': 'これらのノートは今回のリネームには含まれません。',
    'batch.reason.locked': 'フロントマターでロック済み',
    'batch.reason.noH1': '最初の H1 がない',
    'batch.reason.unfilledTemplate': '見出しに未置換のテンプレート変数が残っている',
    'batch.reason.emptyAfterSanitize': 'サニタイズ後のファイル名が空',
    'batch.reason.sameName': 'すでに最初の H1 と同じ名前',
    'batch.reason.caseOnly': '大文字小文字のみのリネームは無効',
    'batch.reason.collision': 'リネーム先のファイル名はすでに存在',
    'batch.reason.duplicateTarget': 'この一括処理内でリネーム先が重複',
    'batch.reason.inProgress': 'すでにリネーム中',
    'batch.reason.notIndexed': 'インデックスがまだ完了していません。少し待ってから再試行してください',
    'notice.manualWaiting': 'H1Aligner：Obsidian の保存とインデックス完了後にリネームします（入力を続けると取り消されます）',
    'notice.ghostEntry': 'H1Aligner：リネーム後、古い名前の残像「{path}」が表示される場合があります。削除しないでください（ノートも削除されます）。Obsidian を再起動すると消えます。',
    'batch.reason.error': 'リネームに失敗：{message}',
    'batch.reason.unknown': '不明なエラー',
    'batch.close': '閉じる',
    'batch.apply': '{count} 件のリネームを適用',
    'activity.title': 'H1Aligner アクティビティ（このセッション）',
    'activity.empty': 'このセッションのリネーム記録はまだありません。',
    'activity.copy': 'コピー',
    'activity.copied': 'H1Aligner：{count} 件のアクティビティをコピーしました',
    'activity.copyFailed': 'H1Aligner：クリップボードにコピーできませんでした',
    'onboard.title': 'H1Aligner — 一方向の原則',
    'onboard.body1':
        'このプラグインはファイル名を最初の H1 に合わせてリネームします。方向は一方向のみ：H1 が常に唯一の基準です。H1 と異なる手動リネームは、次のトリガー時に元へ戻されます。',
    'onboard.body2':
        '日付名のデイリーノートはデフォルトで保護されます。個別のノートはフロントマターに「h1aligner-lock: true」を追加すれば除外できます。設定は後からいつでも変更できます。',
    'onboard.keepAuto': '自動のまま使う（ファイルを開いたとき）',
    'onboard.manualOnly': 'まずは手動のみで使う',
    'set.trigger.name': 'リネームのトリガー',
    'set.trigger.desc':
        '自動リネームのタイミング。「ファイルを開いたとき」はノートに切り替えた時、「編集後」は入力が止まった後、「両方」はその両方、「ノートを離れたとき」は別のノートへ切り替えた際に直前のノートをリネームします（表示中のファイルには触れません）。「手動のみ」はコマンド実行時のみです。',
    'set.trigger.fileOpen': 'ファイルを開いたとき',
    'set.trigger.edit': '編集後（遅延実行）',
    'set.trigger.both': '両方（開く＋編集後）',
    'set.trigger.leave': 'ノートを離れたとき',
    'set.trigger.manual': '手動のみ',
    'set.scope.heading': '適用範囲',
    'set.ignore.name': '除外フォルダ',
    'set.ignore.desc':
        '除外するフォルダパス。カンマまたはセミコロンで区切ります（半角 , ; または全角 ， ；。区切り文字を含む名前は "a,b" のように半角の二重引用符で囲みます。前方一致。/ はルート階層）。除外フォルダは「対象をこれらのフォルダに限定」に含まれていても自動リネームされません（除外が優先）。設定フォルダは常に無視されます。デフォルト：.trash',
    'set.include.name': '対象をこれらのフォルダに限定',
    'set.include.desc':
        'ホワイトリスト。フォルダはカンマまたはセミコロンで区切ります（半角 , ; または全角 ， ；。区切り文字を含む名前は "a,b" のように半角の二重引用符で囲みます）。指定すると、これらのフォルダ内のノート「のみ」自動リネームされます。複数指定可（例: /, notes）。/ は保管庫のルート階層（サブフォルダを除く）を意味します。空欄で保管庫全体が対象になります。同じフォルダが除外リストにもある場合は除外が優先します。手動コマンドはこのホワイトリストに制限されません（除外リストは適用されます）。',
    'set.scope.conflict.name': 'フォルダリストの衝突',
    'set.scope.conflict':
        '次のフォルダが除外と対象の両方にあります: {folders}。除外が優先され、自動リネームされません。手動コマンドも除外フォルダはスキップします。',
    'set.exclude.name': '除外ファイル名パターン',
    'set.exclude.desc':
        '1 行につき 1 つの正規表現。ノート名（.md を除く）と照合します。アンカーなしの部分一致 — 完全一致には ^ と $ を使ってください。一致したノートは自動リネームされません（手動コマンドは使用可能）。デフォルトは日付名のデイリーノートを保護します。',
    'set.exclude.invalid': '無効なパターン：\n{patterns}',
    'set.exclude.pending': '無効なパターンは新しいリネームには使用されません。すべてのパターンが有効になるまで、H1Aligner は新しいリネームを停止します。',
    'set.exclude.active': '現在有効なルール：\n{patterns}',
    'set.exclude.none': '現在有効な除外ルールはありません。',
    'set.exclude.announcement.invalid': '除外パターンにエラーがあります。リネームを停止しました。',
    'set.exclude.announcement.valid': '除外パターンは有効です。リネームできます。',
    'set.lock.name': 'フロントマターのロックを尊重',
    'set.lock.desc':
        'フロントマターに「h1aligner-lock: true」があるノートをスキップします。',
    'set.naming.heading': '命名規則',
    'set.template.name': 'ファイル名テンプレート',
    'set.template.desc':
        'トークン：{{h1}}（見出し — 必須。含まないテンプレートは {{h1}} として扱われます）、{{date}}（ファイル作成日、YYYY-MM-DD）、{{date:書式}} は YYYY/MM/DD/HH/mm/ss に対応。作成日を使うためリネームは安定します。デフォルト：{{h1}}',
    'set.collision.name': 'リネーム先の名前が既にあるとき',
    'set.collision.desc': '「スキップ」は何もしません。「番号を付ける」は空いている " 1"、" 2"… を付加します。',
    'set.collision.skip': 'スキップ（安全なデフォルト）',
    'set.collision.number': '番号を付ける',
    'set.caseOnly.name': '大文字小文字のみの変更を許可',
    'set.caseOnly.desc':
        '大文字小文字だけが異なる場合もリネームします（例：「linker.md」→「Linker.md」）。オフにするとファイルツリーの揺れを防げます。',
    'set.fmTitle.name': 'H1 がないときは frontmatter の title を使う',
    'set.fmTitle.desc':
        '最初の H1 がないノートは frontmatter の "title"（テキストのみ）でリネームします。H1 があれば常に H1 が優先されます。リネーム時の title はエディタの現在の内容またはファイルの内容を基準にします（Obsidian のキャッシュは編集より遅れることがあるため）。',
    'set.alias.name': '旧ファイル名をエイリアスとして保存',
    'set.alias.desc':
        '旧ファイル名をフロントマター aliases に追加し、クイックスイッチャーで旧名でも検索できるようにします。取り消しても削除されません。',
    'set.trim.name': '空白のトリム',
    'set.trim.desc': 'H1 テキストの前後の空白を除去します。',
    'set.replace.name': '使用できない文字の置換',
    'set.replace.desc':
        'Windows で無効な文字（\\ / : * ? " < > |）や Obsidian のリンクを壊す文字（# ^ [ ]）を置換文字に置き換えます。パス区切り文字は常に置換されます。',
    'set.replChar.name': '置換文字',
    'set.replChar.desc':
        '使用できない文字を置き換える 1 文字（使用できない文字自体は拒否されます。空欄にすると削除になります）。デフォルト：半角スペース。',
    'set.maxLen.name': 'ファイル名の最大長',
    'set.maxLen.desc':
        'この文字数を超えるファイル名を切り詰めます（1-255。さらにファイルシステム互換のため常に 255 バイト上限が適用されます）。デフォルト：150。',
    'set.preview.name': 'プレビュー',
    'set.preview.desc':
        'サンプルの H1 を入力すると、現在の設定で生成されるファイル名を表示します。日付トークンは現在時刻でプレビューされます。実際のリネームでは各ファイルの作成日時を使用します。',
    'set.preview.empty': '→（サニタイズ後に空 — スキップされます）',
    'set.notif.heading': '通知',
    'set.notice.name': '通知レベル',
    'set.notice.desc':
        '自動リネームのみに適用。手動コマンドと一括適用は常に報告されます。「すべて」はタグの frontmatter への移動も通知します。',
    'set.notice.off': 'オフ（静か）',
    'set.notice.errors': 'エラーのみ',
    'set.notice.all': 'すべてのリネーム',
    'set.adv.heading': '詳細設定',
    'set.debounceOpen.name': 'ファイルを開いたときの遅延（ミリ秒）',
    'set.debounceOpen.desc': 'ファイルを開いてからリネームするまでの待ち時間。デフォルト：100。',
    'set.debounceEdit.name': '編集後の遅延（ミリ秒）',
    'set.debounceEdit.desc':
        '「編集後」リネームが実行されるまでに必要な入力停止時間。入力中のリネームは邪魔になるため、余裕を持たせてください。Obsidian の自動保存は入力停止の約 2 秒後で、リネームはそれを待つため、2000 未満にしても早くはなりません。デフォルト：2000。',
    'set.exp.heading': '実験的機能',
    'set.exp.warning':
        '現在も開発中の機能です。動作は変更される可能性があり、一部のエッジケースはまだ完全に対応できていません。不安な場合は下の機能をオフのままにし、まずはバックアップや小規模なフォルダでお試しください。',
    'set.tagmove.name': '本文のタグを frontmatter へ移動（実験的）',
    'set.tagmove.desc':
        'リネーム実行時に、ノート本文の #タグ を frontmatter の tags プロパティへまとめます。注意：下のモードによっては本文が変更されます。frontmatter ブロックは書き直され、その中の YAML コメントは失われます。タグの整理はリネーム処理の実行時のみ行われ、入力中（編集トリガー）には実行されません。タグ名はそのまま移動され、自動整形やリネームは行いません。使用前に File Recovery コアプラグインが有効なことを確認してください。',
    'set.tagmove.body.name': '本文タグの扱い',
    'set.tagmove.body.desc':
        '移動後、本文に残る #タグ の扱い。「タグ全体を削除」はタグ直前の空白 1 文字も削除します — 文中のタグを削除すると文が変わります。',
    'set.tagmove.body.keep': '保持（コピーのみ）',
    'set.tagmove.body.removeHash': '# のみ削除（文字は残す）',
    'set.tagmove.body.removeTag': 'タグ全体を削除',
    'set.tagmove.ignore.name': '無視するタグ',
    'set.tagmove.ignore.desc':
        '1 行に 1 つ、またはカンマ区切り。先頭の # は付けても付けなくても構いません。ネストしたタグは完全名で照合し、大文字小文字は区別しません。',
    'batch.tagCount': '+{count} タグ',
    'batch.tagCountBody': '+{count} タグ（本文が変更されます）',
};

export const LOCALES = { en, 'zh-tw': zhTW, ja };

let activeLocale: 'en' | 'zh-tw' | 'ja' = 'en';

/** Wired from main.ts with Obsidian's getLanguage(); en until set. */
export function setLocaleFromLanguage(lang: string | null): void {
    activeLocale = resolveLocale(lang);
}

export function resolveLocale(lang: string | null): 'en' | 'zh-tw' | 'ja' {
    const l = lang ? lang.toLowerCase() : '';
    if (l === 'zh-tw') return 'zh-tw';
    if (l === 'ja') return 'ja';
    return 'en';
}

export function t(key: LocaleKey, vars?: Record<string, string | number>): string {
    const table = LOCALES[activeLocale];
    let s: string = table[key] ?? en[key] ?? key;
    if (vars) {
        // Single pass: a substituted value is never re-scanned, so a path that
        // contains a literal "{name}" cannot be rewritten by a later variable.
        s = s.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) =>
            Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
        );
    }
    return s;
}
