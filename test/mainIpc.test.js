// The real src/index.js and src/preload.js with Electron stubbed out.
require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const Module = require('module');

const handlers = {};
const ipcRenderer = Object.assign(new EventEmitter(), { invoke: async () => {}, send() {} });
let api = null;
let ready = null;
const electron = {
    app: Object.assign(new EventEmitter(), {
        setName() {},
        quit() {},
        isReady: () => true,
        requestSingleInstanceLock: () => true,
        whenReady: () => ({ then: fn => (ready = fn) }),
    }),
    BrowserWindow: { getAllWindows: () => [] },
    ipcMain: { handle: (channel, fn) => (handlers[channel] = fn), on() {} },
    contextBridge: { exposeInMainWorld: (name, value) => (api = value) },
    ipcRenderer,
    webUtils: {},
    desktopCapturer: { getSources: async () => [] },
};
const origLoad = Module._load;
Module._load = function (request, ...rest) {
    if (request === 'electron') return electron;
    if (request === 'electron-squirrel-startup') return false;
    if (request === './utils/window') return { createWindow: () => ({}), updateKeybinds() {}, unregisterGlobalShortcuts() {}, showWindow() {} };
    return origLoad.call(this, request, ...rest);
};

test('a failed write is reported to the renderer as a failure', async t => {
    t.mock.method(console, 'error', () => {});
    const storage = require('../src/storage');
    require('../src/index');
    await ready();
    for (const [channel, fn, args] of [
        ['storage:save-session', 'saveSession', ['1', {}]],
        ['storage:update-preference', 'updatePreference', ['fontSize', 20]],
        ['storage:set-keybinds', 'setKeybinds', [null]],
    ]) {
        const write = t.mock.method(storage, fn, () => false);
        const result = await handlers[channel]({}, ...args);
        assert.equal(result.success, false, channel);
        assert.match(result.error, /Could not write/);
        write.mock.mockImplementation(() => true);
        assert.equal((await handlers[channel]({}, ...args)).success, true, channel);
    }
});

test('preload: unsubscribing forgets the listener, so closed views are not kept alive', t => {
    require('../src/preload');
    const listener = () => {};
    const off = api.on('update-status', listener);
    assert.equal(ipcRenderer.listenerCount('update-status'), 1);
    off();
    assert.equal(ipcRenderer.listenerCount('update-status'), 0);
    // removeListener only reaches ipcRenderer for a listener the preload still holds.
    const removed = t.mock.method(ipcRenderer, 'removeListener');
    api.removeListener('update-status', listener);
    assert.equal(removed.mock.callCount(), 0);
});

test('every ipc.invoke channel used in src/ is in preload INVOKE_CHANNELS', () => {
    const fs = require('fs');
    const path = require('path');
    const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
    const block = preloadSrc.match(/const INVOKE_CHANNELS = new Set\(\[([\s\S]*?)\]\);/);
    assert.ok(block, 'INVOKE_CHANNELS not found in src/preload.js');
    const allowed = new Set([...block[1].matchAll(/'([^']+)'/g)].map(m => m[1]));

    const srcDir = path.join(__dirname, '..', 'src');
    const files = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.js') && entry.name !== 'preload.js') files.push(full);
        }
    })(srcDir);

    for (const file of files) {
        const text = fs.readFileSync(file, 'utf8');
        for (const m of text.matchAll(/\b(?:ipc|ipcRenderer|api)\.invoke\(\s*['"]([^'"]+)['"]/g)) {
            assert.ok(allowed.has(m[1]), `${path.relative(srcDir, file)} invokes '${m[1]}' which is missing from preload INVOKE_CHANNELS`);
        }
    }
});
