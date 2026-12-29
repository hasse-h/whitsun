if (require('electron-squirrel-startup')) {
    process.exit(0);
}

const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { createWindow, updateKeybinds, unregisterGlobalShortcuts, showWindow } = require('./utils/window');
const {
    setupGeminiIpcHandlers,
    stopMacOSAudioCapture,
    closeVertexSessions,
    sendToRenderer,
    setAnswerChatQuestionsEnabled,
    applyDisplaySleepSetting,
} = require('./utils/gemini');
const { setupSingleInstance, registerAppLifecycle } = require('./utils/appLifecycle');
const storage = require('./storage');
const { registerPrepIpcHandlers } = require('./utils/prepMaterials');

// Display name only. User data lives in the fixed 'discussant-config' directory (storage.js getConfigDir),
// which does not depend on the app name, so renaming keeps existing settings, history and prep materials.
app.setName('Whitsun');

const MAX_DIAGRAM_CHARS = 50 * 1024 * 1024;

const geminiSessionRef = { current: null };
let mainWindow = null;

function createMainWindow() {
    mainWindow = createWindow(sendToRenderer, geminiSessionRef);
    return mainWindow;
}

// Two instances would share one config dir and kill each other's SystemAudioDump capture process.
const isPrimaryInstance = setupSingleInstance(app, () => {
    if (!app.isReady()) return; // the primary is still starting; its window is about to appear
    if (BrowserWindow.getAllWindows().length === 0)
        createMainWindow(); // macOS keeps the app alive without a window
    else showWindow(mainWindow);
});

app.whenReady().then(async () => {
    if (!isPrimaryInstance) return;
    // Initialize storage (checks version, resets if needed)
    storage.initializeStorage();

    // Trigger screen recording permission prompt on macOS if not already granted
    if (process.platform === 'darwin') {
        const { desktopCapturer } = require('electron');
        desktopCapturer.getSources({ types: ['screen'] }).catch(() => {});
    }

    createMainWindow();
    setupGeminiIpcHandlers(geminiSessionRef);
    setupStorageIpcHandlers();
    registerPrepIpcHandlers(ipcMain, dialog);
    setupGeneralIpcHandlers();
});

registerAppLifecycle(app, {
    createMainWindow,
    hasWindows: () => BrowserWindow.getAllWindows().length > 0,
    showExistingWindow: () => showWindow(mainWindow),
    stopAudio: stopMacOSAudioCapture,
    closeSessions: closeVertexSessions,
    unregisterShortcuts: unregisterGlobalShortcuts,
});

// storage.js logs a failed write and returns false; the renderer must not be told that it worked.
function assertSaved(ok) {
    if (ok === false) throw new Error('Could not write to the settings folder');
}

function setupStorageIpcHandlers() {
    // ============ CONFIG ============
    ipcMain.handle('storage:get-config', async () => {
        try {
            return { success: true, data: storage.getConfig() };
        } catch (error) {
            console.error('Error getting config:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:set-config', async (event, config) => {
        try {
            assertSaved(storage.setConfig(config));
            return { success: true };
        } catch (error) {
            console.error('Error setting config:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:update-config', async (event, key, value) => {
        try {
            assertSaved(storage.updateConfig(key, value));
            return { success: true };
        } catch (error) {
            console.error('Error updating config:', error);
            return { success: false, error: error.message };
        }
    });

    // ============ CREDENTIALS ============
    ipcMain.handle('storage:get-credentials', async () => {
        try {
            // Only the Vertex access token is editable in the UI; other secrets never leave the main process.
            const { vertexAccessToken = '' } = storage.getCredentials();
            return { success: true, data: { vertexAccessToken } };
        } catch (error) {
            console.error('Error getting credentials:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:set-credentials', async (event, credentials) => {
        try {
            assertSaved(storage.setCredentials(credentials)); // merges, so secrets the renderer never saw are kept
            return { success: true };
        } catch (error) {
            console.error('Error setting credentials:', error);
            return { success: false, error: error.message };
        }
    });

    // ============ PREFERENCES ============
    ipcMain.handle('storage:get-preferences', async () => {
        try {
            return { success: true, data: storage.getPreferences() };
        } catch (error) {
            console.error('Error getting preferences:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:set-preferences', async (event, preferences) => {
        try {
            assertSaved(storage.setPreferences(preferences));
            return { success: true };
        } catch (error) {
            console.error('Error setting preferences:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:update-preference', async (event, key, value) => {
        try {
            assertSaved(storage.updatePreference(key, value));
            if (key === 'answerChatQuestions') {
                setAnswerChatQuestionsEnabled(Boolean(value));
            }
            if (key === 'preventDisplaySleep') applyDisplaySleepSetting();
            return { success: true };
        } catch (error) {
            console.error('Error updating preference:', error);
            return { success: false, error: error.message };
        }
    });

    // ============ KEYBINDS ============
    ipcMain.handle('storage:get-keybinds', async () => {
        try {
            return { success: true, data: storage.getKeybinds() };
        } catch (error) {
            console.error('Error getting keybinds:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:set-keybinds', async (event, keybinds) => {
        try {
            assertSaved(storage.setKeybinds(keybinds));
            return { success: true };
        } catch (error) {
            console.error('Error setting keybinds:', error);
            return { success: false, error: error.message };
        }
    });

    // ============ HISTORY ============
    ipcMain.handle('storage:get-all-sessions', async () => {
        try {
            return { success: true, data: storage.getAllSessions() };
        } catch (error) {
            console.error('Error getting sessions:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:get-session', async (event, sessionId) => {
        try {
            return { success: true, data: storage.getSession(sessionId) };
        } catch (error) {
            console.error('Error getting session:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:save-session', async (event, sessionId, data) => {
        try {
            assertSaved(storage.saveSession(sessionId, data));
            return { success: true };
        } catch (error) {
            console.error('Error saving session:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:delete-session', async (event, sessionId) => {
        try {
            storage.deleteSession(sessionId);
            return { success: true };
        } catch (error) {
            console.error('Error deleting session:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:delete-all-sessions', async () => {
        try {
            assertSaved(storage.deleteAllSessions());
            return { success: true };
        } catch (error) {
            console.error('Error deleting all sessions:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('storage:export-session-markdown', async (event, sessionId) => {
        try {
            const session = storage.getSession(sessionId);
            if (!session) return { success: false, error: 'Session not found' };
            const markdown = storage.formatSessionMarkdown(session);
            const defaultName = path.basename(storage.getSessionMarkdownPath(sessionId, session.createdAt));
            const parent = BrowserWindow.fromWebContents(event.sender) || mainWindow;
            const result = await dialog.showSaveDialog(...(parent && !parent.isDestroyed() ? [parent] : []), {
                title: 'Export session as Markdown',
                defaultPath: defaultName,
                filters: [
                    { name: 'Markdown', extensions: ['md'] },
                    { name: 'All Files', extensions: ['*'] },
                ],
            });
            if (result.canceled || !result.filePath) {
                return { success: true, data: { canceled: true } };
            }
            fs.writeFileSync(result.filePath, markdown, 'utf8');
            return { success: true, data: { canceled: false, filePath: result.filePath } };
        } catch (error) {
            console.error('Error exporting session markdown:', error);
            return { success: false, error: error.message };
        }
    });

    // The renderer sends a finished SVG text or base64 PNG of a diagram; the user picks where it goes.
    ipcMain.handle('diagram:save', async (event, { format, data } = {}) => {
        try {
            if (!['svg', 'png'].includes(format) || typeof data !== 'string' || !data || data.length > MAX_DIAGRAM_CHARS) {
                return { success: false, error: 'Invalid diagram file' };
            }
            const parent = BrowserWindow.fromWebContents(event.sender) || mainWindow;
            const result = await dialog.showSaveDialog(...(parent && !parent.isDestroyed() ? [parent] : []), {
                title: `Export diagram as ${format.toUpperCase()}`,
                defaultPath: `whitsun-diagram.${format}`,
                filters: [{ name: format.toUpperCase(), extensions: [format] }],
            });
            if (result.canceled || !result.filePath) return { success: true, data: { canceled: true } };
            fs.writeFileSync(result.filePath, format === 'png' ? Buffer.from(data, 'base64') : data);
            return { success: true, data: { canceled: false } };
        } catch (error) {
            console.error('Error exporting diagram:', error);
            return { success: false, error: error.message };
        }
    });

    // ============ LIMITS ============
    ipcMain.handle('storage:get-today-limits', async () => {
        try {
            return { success: true, data: storage.getTodayLimits() };
        } catch (error) {
            console.error('Error getting today limits:', error);
            return { success: false, error: error.message };
        }
    });

    // ============ CLEAR ALL ============
    ipcMain.handle('storage:clear-all', async () => {
        try {
            storage.clearAllData();
            return { success: true };
        } catch (error) {
            console.error('Error clearing all data:', error);
            return { success: false, error: error.message };
        }
    });
}

function setupGeneralIpcHandlers() {
    ipcMain.handle('get-app-version', async () => {
        return app.getVersion();
    });

    ipcMain.handle('quit-application', async event => {
        try {
            stopMacOSAudioCapture();
            app.quit();
            return { success: true };
        } catch (error) {
            console.error('Error quitting application:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('open-accessibility-settings', async () => {
        try {
            await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
            return { success: true };
        } catch (error) {
            console.error('Error opening Accessibility settings:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('open-external', async (event, url) => {
        try {
            const { protocol } = new URL(String(url));
            if (protocol !== 'https:' && protocol !== 'http:') throw new Error(`Blocked URL protocol: ${protocol}`);
            await shell.openExternal(String(url));
            return { success: true };
        } catch (error) {
            console.error('Error opening external URL:', error);
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('capture-screen-native', async event => {
        if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
            return { success: false, error: 'Unauthorized IPC sender' };
        }
        if (process.platform !== 'darwin') {
            return { success: false, error: 'Native screen capture fallback is only supported on macOS' };
        }
        const os = require('os');
        const path = require('path');
        const fs = require('fs');
        const { execFile } = require('child_process');
        const tmpPath = path.join(os.tmpdir(), `whitsun-screen-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
        try {
            await new Promise((resolve, reject) => {
                execFile('/usr/sbin/screencapture', ['-x', '-t', 'png', tmpPath], { timeout: 10000 }, err => {
                    if (err) reject(err);
                    else resolve();
                });
            });
            const buf = await fs.promises.readFile(tmpPath);
            if (!buf || buf.length === 0) {
                return { success: false, error: 'screencapture produced empty file' };
            }
            return { success: true, dataUrl: `data:image/png;base64,${buf.toString('base64')}` };
        } catch (error) {
            console.error('Native screen capture fallback failed:', error);
            return { success: false, error: error.message };
        } finally {
            fs.promises.unlink(tmpPath).catch(() => {});
        }
    });

    let termExplainer = null;
    ipcMain.handle('term:explain', async (event, payload) => {
        try {
            if (!termExplainer) {
                const { createTermExplainer } = require('./utils/termExplainer');
                const { explainTerm } = require('./utils/gemini');
                termExplainer = createTermExplainer({
                    generate: (prompt, systemInstruction) => explainTerm(prompt, systemInstruction),
                });
            }
            const data = await termExplainer.explain(payload || {});
            return { success: true, data };
        } catch (error) {
            console.error('Explaining a term failed:', error.message);
            return { success: false, error: error.message || 'Failed to explain term' };
        }
    });

    // The renderer persists keybinds itself; this only refreshes the in-window shortcut map.
    ipcMain.on('update-keybinds', (event, newKeybinds) => updateKeybinds(newKeybinds));

    // Debug logging from renderer
    ipcMain.on('log-message', (event, msg) => {
        console.log(msg);
    });
}
