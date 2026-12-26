import { html, css, LitElement } from '../../assets/lit-core-2.7.4.min.js';

const ACCEPTED_EXTS = ['txt', 'md', 'markdown', 'html', 'htm', 'pdf', 'docx', 'csv', 'json'];
const NOTES_SAVE_DELAY_MS = 600;

function formatChars(n) {
    if (n < 1000) return `${n} chars`;
    return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)}k chars`;
}

function ipc() {
    return window.electronAPI;
}

export class PrepMaterialsPanel extends LitElement {
    static properties = {
        selectedProfile: { type: String },
        _files: { state: true },
        _autoPrep: { state: true },
        _autoPrepEnabled: { state: true },
        _sourceFolders: { state: true },
        _presets: { state: true },
        _selectedPresetId: { state: true },
        _savingPreset: { state: true },
        _presetName: { state: true },
        _expanded: { state: true },
        _notes: { state: true },
        _totalChars: { state: true },
        _dragging: { state: true },
        _busy: { state: true },
        _error: { state: true },
    };

    static styles = css`
        * {
            box-sizing: border-box;
            font-family: var(--font);
            cursor: default;
        }

        :host {
            display: block;
            width: 100%;
        }

        .panel {
            display: flex;
            flex-direction: column;
            gap: var(--space-sm);
            border: 1px solid var(--border);
            border-radius: var(--radius-md);
            background: var(--bg-surface);
            padding: var(--space-md);
        }

        .header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: var(--space-sm);
            flex-wrap: wrap;
        }

        .title-group {
            display: flex;
            align-items: center;
            gap: var(--space-xs);
        }

        .title {
            color: var(--text-primary);
            font-size: var(--font-size-sm);
            font-weight: var(--font-weight-semibold);
        }

        .summary {
            color: var(--text-secondary);
            font-size: var(--font-size-xs);
            background: var(--bg-elevated);
            border: 1px solid var(--border);
            border-radius: 999px;
            padding: 2px 8px;
            white-space: nowrap;
        }

        .actions {
            display: flex;
            align-items: center;
            gap: var(--space-xs);
            flex-wrap: wrap;
        }

        .preset-bar {
            display: flex;
            align-items: center;
            gap: 4px;
        }

        .preset-select,
        .preset-input {
            background: var(--bg-elevated);
            border: 1px solid var(--border);
            border-radius: var(--radius-sm);
            color: var(--text-primary);
            font-size: var(--font-size-xs);
            padding: 4px 6px;
            height: 26px;
        }

        .preset-select {
            max-width: 150px;
            cursor: pointer;
        }

        .preset-input {
            width: 130px;
            cursor: text;
        }

        button {
            cursor: pointer;
            background: var(--bg-elevated);
            border: 1px solid var(--border);
            border-radius: var(--radius-sm);
            color: var(--text-primary);
            font-size: var(--font-size-xs);
            padding: 4px 8px;
            transition:
                border-color var(--transition-fast),
                background var(--transition-fast);
        }

        button:hover:not(:disabled) {
            border-color: var(--border-strong);
        }

        button:disabled {
            opacity: 0.5;
            cursor: not-allowed;
        }

        .sources-list {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }

        .source-row {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 5px 8px;
            border-radius: var(--radius-sm);
            background: var(--bg-elevated);
            border: 1px solid var(--border);
            font-size: var(--font-size-xs);
        }

        .source-row.disabled {
            opacity: 0.6;
        }

        .source-children {
            display: flex;
            flex-direction: column;
            gap: 3px;
            padding-left: 20px;
            margin-top: 2px;
            margin-bottom: 4px;
        }

        .child-row {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 3px 8px;
            border-radius: var(--radius-sm);
            background: var(--bg-surface);
            border: 1px solid var(--border);
            font-size: var(--font-size-xs);
        }

        .child-row.disabled {
            opacity: 0.55;
        }

        .expand-btn {
            background: transparent;
            border: none;
            color: var(--text-secondary);
            padding: 0 2px;
            font-size: 11px;
            line-height: 1;
            min-width: 14px;
        }

        .source-check {
            cursor: pointer;
            margin: 0;
        }

        .source-name {
            flex: 1;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            color: var(--text-primary);
        }

        .source-meta {
            color: var(--text-secondary);
            font-size: 11px;
            white-space: nowrap;
        }

        .icon-btn {
            background: transparent;
            border: none;
            color: var(--text-secondary);
            padding: 0 4px;
            font-size: var(--font-size-xs);
        }

        .icon-btn:hover:not(:disabled) {
            color: var(--text-primary);
        }

        .dropzone {
            border: 1px dashed var(--border);
            border-radius: var(--radius-sm);
            padding: 8px;
            text-align: center;
            color: var(--text-secondary);
            font-size: var(--font-size-xs);
            transition:
                border-color var(--transition-fast),
                background var(--transition-fast);
        }

        .dropzone.dragging {
            border-color: var(--accent);
            background: var(--bg-elevated);
            color: var(--text-primary);
        }

        .notes-label {
            color: var(--text-secondary);
            font-size: var(--font-size-xs);
        }

        textarea {
            width: 100%;
            min-height: 68px;
            resize: vertical;
            background: var(--bg-elevated);
            border: 1px solid var(--border);
            border-radius: var(--radius-sm);
            color: var(--text-primary);
            font-family: var(--font);
            font-size: var(--font-size-xs);
            padding: 6px 8px;
            cursor: text;
        }

        textarea:focus {
            outline: none;
            border-color: var(--border-strong);
        }

        .error {
            color: var(--danger);
            font-size: var(--font-size-xs);
        }

        .empty-hint {
            color: var(--text-secondary);
            font-size: var(--font-size-xs);
            padding: 2px 0;
        }
    `;

    constructor() {
        super();
        this.selectedProfile = 'discussant';
        this._files = [];
        this._autoPrep = [];
        this._autoPrepEnabled = true;
        this._sourceFolders = [];
        this._presets = [];
        this._selectedPresetId = '';
        this._savingPreset = false;
        this._presetName = '';
        this._expanded = {};
        this._notes = '';
        this._totalChars = 0;
        this._dragging = false;
        this._busy = false;
        this._error = '';
        this._notesTimer = null;
        this._notesSaving = null;
        this._applyingPreset = null;
        this._notesVersion = 0;
        this._errorTimer = null;
        this._onWindowFocus = () => this._refreshAutoPrep();
        // Start (button or Cmd+Enter) asks every panel to finish saving the notes before the prompt is built.
        this._onFlushRequest = e => {
            if (!Array.isArray(e.detail?.pending)) return;
            const save = this._pendingNotesSave();
            if (save) e.detail.pending.push(save);
            if (this._applyingPreset) e.detail.pending.push(this._applyingPreset);
            if (this._pendingSourceChanges) e.detail.pending.push(...this._pendingSourceChanges);
        };
    }

    connectedCallback() {
        super.connectedCallback();
        this._call('prep:get-state');
        window.addEventListener('focus', this._onWindowFocus);
        window.addEventListener('discussant:flush-prep', this._onFlushRequest);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        window.removeEventListener('focus', this._onWindowFocus);
        window.removeEventListener('discussant:flush-prep', this._onFlushRequest);
        if (this._notesTimer) this._flushNotes();
        clearTimeout(this._errorTimer);
    }

    _applyState(data, { keepNotes = false } = {}) {
        if (!data) return;
        this._files = Array.isArray(data.files) ? data.files : [];
        this._autoPrep = Array.isArray(data.autoPrep) ? data.autoPrep : [];
        this._autoPrepEnabled = data.autoPrepEnabled !== false;
        this._sourceFolders = Array.isArray(data.sourceFolders) ? data.sourceFolders : [];
        this._presets = Array.isArray(data.presets) ? data.presets : [];
        if (!keepNotes && !this._notesTimer && !this._notesSaving) {
            this._notes = typeof data.notes === 'string' ? data.notes : '';
        }
        this._totalChars = typeof data.totalChars === 'number' ? data.totalChars : 0;
        if (data.errors?.length) {
            this._showError(data.errors.map(e => `${e.name}: ${e.error}`).join('\n'));
        }
    }

    _showError(message) {
        this._error = message;
        clearTimeout(this._errorTimer);
        this._errorTimer = setTimeout(() => (this._error = ''), 8000);
        if (typeof this.dispatchEvent === 'function') {
            this.dispatchEvent(new CustomEvent('prep-error', { detail: { message }, bubbles: true, composed: true }));
        }
    }

    async _withBusy(fn) {
        this._busy = true;
        try {
            await fn();
        } finally {
            this._busy = false;
            if (typeof this.dispatchEvent === 'function') {
                this.dispatchEvent(
                    new CustomEvent('prep-changed', {
                        detail: { files: this._files.length, totalChars: this._totalChars },
                        bubbles: true,
                        composed: true,
                    })
                );
            }
        }
    }

    _notifyPrepChanged() {
        if (typeof this.dispatchEvent === 'function') {
            this.dispatchEvent(new CustomEvent('prep-changed', { bubbles: true, composed: true }));
        }
    }

    _call(channel, ...args) {
        const call = this._invoke(channel, ...args);
        if (channel === 'prep:get-state' || channel === 'prep:list-auto-prep') return call;
        this._pendingSourceChanges ??= new Set();
        const pending = this._pendingSourceChanges;
        pending.add(call);
        call.finally(() => pending.delete(call));
        return call;
    }

    async _invoke(channel, ...args) {
        if (
            channel !== 'prep:get-state' &&
            channel !== 'prep:list-auto-prep' &&
            channel !== 'prep:apply-preset' &&
            channel !== 'prep:save-preset' &&
            channel !== 'prep:delete-preset' &&
            channel !== 'prep:set-notes'
        ) {
            this._selectedPresetId = '';
        }
        const api = ipc();
        if (!api?.invoke) return null;
        const notesVersion = this._notesVersion;
        try {
            const res = await api.invoke(channel, ...args);
            if (!res?.success) throw new Error(res?.error || 'Request failed');
            // The user typed while this request was in flight: its copy of the notes is already stale.
            this._applyState(res.data, { keepNotes: notesVersion !== this._notesVersion });
            if (channel !== 'prep:get-state') this._notifyPrepChanged();
            return res.data;
        } catch (err) {
            this._showError(err.message);
            return null;
        }
    }

    _refreshAutoPrep() {
        return this._call('prep:list-auto-prep');
    }

    _pickFiles() {
        return this._withBusy(() => this._call('prep:pick-files'));
    }

    _pickFolder() {
        return this._withBusy(() => this._call('prep:pick-source-folder'));
    }

    _clearAll() {
        clearTimeout(this._notesTimer);
        this._notesTimer = null;
        return this._withBusy(() => this._call('prep:clear-all'));
    }

    _toggleExpand(key) {
        this._expanded = { ...this._expanded, [key]: !this._expanded[key] };
    }

    async _onToggleAutoPrepFolder(e) {
        await this._call('prep:toggle-auto-prep-folder', e.target.checked);
    }

    async _onToggleAutoPrepFile(name, e) {
        await this._call('prep:toggle-auto-prep', name, e.target.checked);
    }

    async _onDeleteAutoPrepFile(name) {
        await this._call('prep:delete-auto-prep', name);
    }

    async _onToggleFolder(id, e) {
        await this._call('prep:toggle-source-folder', id, e.target.checked);
    }

    async _onToggleFolderFile(folderId, relPath, e) {
        await this._call('prep:toggle-folder-file', folderId, relPath, e.target.checked);
    }

    async _onRemoveFolder(id) {
        await this._call('prep:remove-source-folder', id);
    }

    async _onToggleFile(id, e) {
        await this._call('prep:toggle-file', id, e.target.checked);
    }

    async _onRemoveFile(id) {
        await this._call('prep:remove-file', id);
    }

    async _onSelectPreset(e) {
        const id = e.target.value;
        if (!id) {
            this._selectedPresetId = '';
            return;
        }
        const applyPromise = (async () => {
            const data = await this._call('prep:apply-preset', id);
            if (!data) {
                this._selectedPresetId = '';
                const select = this.shadowRoot?.querySelector('.preset-select');
                if (select) select.value = '';
                return;
            }
            this._selectedPresetId = id;
            if (data.mode) {
                this.dispatchEvent(new CustomEvent('mode-change', { detail: { mode: data.mode }, bubbles: true, composed: true }));
            }
        })();
        this._applyingPreset = applyPromise;
        try {
            await applyPromise;
        } finally {
            if (this._applyingPreset === applyPromise) {
                this._applyingPreset = null;
            }
        }
    }

    updated(changedProperties) {
        if (changedProperties.has('selectedProfile') && this._selectedPresetId) {
            const preset = this._presets.find(p => p.id === this._selectedPresetId);
            if (!preset || preset.mode !== this.selectedProfile) {
                this._selectedPresetId = '';
            }
        }
        const select = this.shadowRoot?.querySelector('.preset-select');
        if (select && select.value !== (this._selectedPresetId || '')) {
            select.value = this._selectedPresetId || '';
        }
    }

    async _onSavePreset() {
        const name = this._presetName.trim();
        if (!name) return;
        const data = await this._call('prep:save-preset', name, this.selectedProfile || 'discussant');
        if (data?.appliedPreset?.id) {
            this._selectedPresetId = data.appliedPreset.id;
        }
        this._savingPreset = false;
        this._presetName = '';
    }

    async _onDeletePreset() {
        if (!this._selectedPresetId) return;
        await this._call('prep:delete-preset', this._selectedPresetId);
        this._selectedPresetId = '';
    }

    _onNotesInput(e) {
        this._notes = e.target.value;
        this._notesVersion++;
        clearTimeout(this._notesTimer);
        this._notesTimer = setTimeout(() => this._flushNotes(), NOTES_SAVE_DELAY_MS);
    }

    _flushNotes() {
        clearTimeout(this._notesTimer);
        this._notesTimer = null;
        const save = (async () => {
            try {
                const res = await ipc().invoke('prep:set-notes', this._notes);
                if (!res?.success) throw new Error(res?.error || 'Could not save notes');
                this._applyState(res.data, { keepNotes: true });
                this._notifyPrepChanged();
            } catch (err) {
                this._showError(err.message);
            }
        })();
        this._notesSaving = save;
        save.finally(() => {
            if (this._notesSaving === save) this._notesSaving = null;
        });
        return save;
    }

    // A save that is scheduled or still in flight; null when the stored notes are current.
    _pendingNotesSave() {
        return this._notesTimer ? this._flushNotes() : this._notesSaving;
    }

    _onDragOver(e) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        this._dragging = true;
    }

    _onDragLeave(e) {
        if (!e.currentTarget.contains(e.relatedTarget)) this._dragging = false;
    }

    async _onDrop(e) {
        e.preventDefault();
        this._dragging = false;
        const paths = [];
        const rejected = [];
        for (const file of e.dataTransfer?.files || []) {
            const ext = file.name.split('.').pop().toLowerCase();
            const filePath = window.electronAPI?.getPathForFile ? window.electronAPI.getPathForFile(file) : file.path;
            if (!ACCEPTED_EXTS.includes(ext) || !filePath) rejected.push(file.name);
            else paths.push(filePath);
        }
        if (rejected.length) this._showError(`Unsupported file${rejected.length > 1 ? 's' : ''}: ${rejected.join(', ')}`);
        if (paths.length) await this._withBusy(() => this._call('prep:add-files', paths));
    }

    _renderAutoPrepRow() {
        const expanded = Boolean(this._expanded['auto-prep']);
        const activeCount = this._autoPrep.filter(f => f.enabled).length;
        const totalAutoChars = this._autoPrep.filter(f => f.enabled).reduce((s, f) => s + f.charCount, 0);
        return html`
            <div class="source-row ${this._autoPrepEnabled ? '' : 'disabled'}">
                <button type="button" class="expand-btn" aria-label="Toggle auto-prep folder" @click=${() => this._toggleExpand('auto-prep')}>
                    ${expanded ? '▾' : '▸'}
                </button>
                <input
                    type="checkbox"
                    class="source-check"
                    .checked=${this._autoPrepEnabled}
                    @change=${this._onToggleAutoPrepFolder}
                    aria-label="Enable auto-prep folder"
                />
                <span class="source-name" title="discussant-config/auto-prep/">Auto-prep (${activeCount}/${this._autoPrep.length})</span>
                <span class="source-meta">${formatChars(this._autoPrepEnabled ? totalAutoChars : 0)}</span>
            </div>
            ${
                expanded
                    ? html`
                          <div class="source-children">
                              ${
                                  this._autoPrep.length
                                      ? this._autoPrep.map(
                                            f => html`
                                                <div class="child-row ${f.enabled && this._autoPrepEnabled ? '' : 'disabled'}">
                                                    <input
                                                        type="checkbox"
                                                        class="source-check"
                                                        .checked=${f.enabled}
                                                        @change=${e => this._onToggleAutoPrepFile(f.name, e)}
                                                        aria-label="Enable ${f.name}"
                                                    />
                                                    <span class="source-name" title=${f.name}>${f.name}</span>
                                                    <span class="source-meta">${formatChars(f.charCount)}</span>
                                                    <button
                                                        type="button"
                                                        class="icon-btn"
                                                        title="Delete auto-prep file"
                                                        @click=${() => this._onDeleteAutoPrepFile(f.name)}
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            `
                                        )
                                      : html`<div class="empty-hint">No files in auto-prep folder</div>`
                              }
                          </div>
                      `
                    : ''
            }
        `;
    }

    _renderFolderRow(folder) {
        const key = `folder:${folder.id}`;
        const expanded = Boolean(this._expanded[key]);
        const activeFiles = (folder.files || []).filter(f => f.enabled);
        const chars = folder.enabled ? activeFiles.reduce((s, f) => s + f.charCount, 0) : 0;
        return html`
            <div class="source-row ${folder.enabled ? '' : 'disabled'}">
                <button type="button" class="expand-btn" aria-label="Expand ${folder.name}" @click=${() => this._toggleExpand(key)}>
                    ${expanded ? '▾' : '▸'}
                </button>
                <input
                    type="checkbox"
                    class="source-check"
                    .checked=${folder.enabled}
                    @change=${e => this._onToggleFolder(folder.id, e)}
                    aria-label="Enable ${folder.name}"
                />
                <span class="source-name" title=${folder.path}>${folder.name}${folder.enabled ? ` (${activeFiles.length}/${(folder.files || []).length})` : ''}</span>
                <span class="source-meta">${formatChars(chars)}</span>
                <button type="button" class="icon-btn" title="Remove folder from Sources" aria-label="Remove ${folder.name}" @click=${() => this._onRemoveFolder(folder.id)}>×</button>
            </div>
            ${
                expanded
                    ? html`
                          <div class="source-children">
                              ${
                                  !folder.enabled
                                      ? html`<div class="empty-hint">Enable folder to see its files</div>`
                                      : (folder.files || []).length
                                        ? folder.files.map(
                                              f => html`
                                                  <div class="child-row ${f.enabled && folder.enabled ? '' : 'disabled'}">
                                                      <input
                                                          type="checkbox"
                                                          class="source-check"
                                                          .checked=${f.enabled}
                                                          @change=${e => this._onToggleFolderFile(folder.id, f.name, e)}
                                                          aria-label="Enable ${f.name}"
                                                      />
                                                      <span class="source-name" title=${f.path}>${f.name}</span>
                                                      <span class="source-meta">${formatChars(f.charCount)}</span>
                                                  </div>
                                              `
                                          )
                                        : html`<div class="empty-hint">No supported files in folder</div>`
                              }
                          </div>
                      `
                    : ''
            }
        `;
    }

    _renderFileRow(file) {
        return html`
            <div class="source-row attached-file-row ${file.enabled !== false ? '' : 'disabled'}">
                <input
                    type="checkbox"
                    class="source-check"
                    .checked=${file.enabled !== false}
                    @change=${e => this._onToggleFile(file.id, e)}
                    aria-label="Enable ${file.name}"
                />
                <span class="source-name" title=${file.path}>${file.name}</span>
                <span class="source-meta">${formatChars(file.charCount)}</span>
                <button type="button" class="icon-btn" title="Remove file" aria-label="Remove ${file.name}" @click=${() => this._onRemoveFile(file.id)}>×</button>
            </div>
        `;
    }

    _renderPresetBar() {
        if (this._savingPreset) {
            return html`
                <div class="preset-bar">
                    <input
                        type="text"
                        class="preset-input"
                        placeholder="Preset name"
                        .value=${this._presetName}
                        @input=${e => {
                            this._presetName = e.target.value;
                        }}
                        @keydown=${e => {
                            if (e.key === 'Enter') this._onSavePreset();
                            if (e.key === 'Escape') {
                                this._savingPreset = false;
                                this._presetName = '';
                            }
                        }}
                    />
                    <button type="button" @click=${this._onSavePreset}>Save</button>
                    <button
                        type="button"
                        class="icon-btn"
                        @click=${() => {
                            this._savingPreset = false;
                            this._presetName = '';
                        }}
                    >
                        ×
                    </button>
                </div>
            `;
        }
        return html`
            <div class="preset-bar">
                <select class="preset-select" aria-label="Source presets" @change=${this._onSelectPreset}>
                    <option value="" ?selected=${!this._selectedPresetId}>Presets…</option>
                    ${this._presets.map(p => html`<option value=${p.id} ?selected=${this._selectedPresetId === p.id}>${p.name}</option>`)}
                </select>
                <button type="button" title="Save current sources and mode as a preset" @click=${() => (this._savingPreset = true)}>+ Save</button>
                ${
                    this._selectedPresetId
                        ? html`<button type="button" class="icon-btn" title="Delete selected preset" @click=${this._onDeletePreset}>×</button>`
                        : ''
                }
            </div>
        `;
    }

    render() {
        const hasClearable = this._files.length > 0 || this._notes.length > 0;
        return html`
            <div class="panel">
                <div class="header">
                    <div class="title-group">
                        <span class="title">Sources</span>
                        <span class="summary">${formatChars(this._totalChars)}</span>
                    </div>
                    <div class="actions">
                        ${this._renderPresetBar()}
                        <button type="button" ?disabled=${this._busy} @click=${this._pickFolder}>+ Folder</button>
                        <button type="button" ?disabled=${this._busy} @click=${this._pickFiles}>+ Files</button>
                        ${hasClearable ? html`<button type="button" ?disabled=${this._busy} @click=${this._clearAll}>Clear</button>` : ''}
                    </div>
                </div>

                <div class="sources-list">
                    ${this._renderAutoPrepRow()} ${this._sourceFolders.map(folder => this._renderFolderRow(folder))}
                    ${this._files.map(file => this._renderFileRow(file))}
                </div>

                <div
                    class="dropzone ${this._dragging ? 'dragging' : ''}"
                    @dragover=${this._onDragOver}
                    @dragleave=${this._onDragLeave}
                    @drop=${this._onDrop}
                >
                    Drop files here (${ACCEPTED_EXTS.join(', ')})
                </div>

                <div>
                    <div class="notes-label">Notes</div>
                    <textarea
                        maxlength="20000"
                        aria-label="Meeting notes"
                        placeholder="Add call notes, agenda, or context..."
                        .value=${this._notes}
                        @input=${this._onNotesInput}
                        @blur=${() => this._notesTimer && this._flushNotes()}
                    ></textarea>
                </div>

                ${this._error ? html`<div class="error" role="alert">${this._error}</div>` : ''}
            </div>
        `;
    }
}

customElements.define('prep-materials-panel', PrepMaterialsPanel);
