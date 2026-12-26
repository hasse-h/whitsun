// Runs the real classic script src/utils/renderer.js in a vm with a fake window, DOM and media devices.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'renderer.js'), 'utf8');
const plain = o => JSON.parse(JSON.stringify(o)); // results come from another vm realm
const tick = () => new Promise(r => setImmediate(r));
const deferred = () => {
    const d = {};
    d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject }));
    return d;
};

function fakeStream({ audio = true, video = true } = {}) {
    const stream = { stopped: 0 };
    const track = () => ({
        readyState: 'live',
        stop() {
            stream.stopped++;
            this.readyState = 'ended';
        },
    });
    const tracks = [...(audio ? [track()] : []), ...(video ? [track()] : [])];
    stream.getTracks = () => tracks;
    stream.getAudioTracks = () => (audio ? [tracks[0]] : []);
    stream.getVideoTracks = () => (video ? [tracks.at(-1)] : []);
    return stream;
}

function loadRenderer({ platform = 'linux', prefs = {}, invoke = async () => ({ success: true }) } = {}) {
    const calls = [];
    const statuses = [];
    const responses = [];
    const app = {
        currentView: 'main',
        started: 0,
        setStatus: t => statuses.push(t),
        addNewResponse: r => responses.push(r),
        handleStart() {
            this.started++;
        },
    };
    const media = { displayCalls: 0, micCalls: 0, getDisplayMedia: null, getUserMedia: null };
    const sandbox = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout,
        clearTimeout,
        btoa: s => Buffer.from(s, 'binary').toString('base64'),
        navigator: {
            mediaDevices: {
                getDisplayMedia: (...a) => (media.displayCalls++, media.getDisplayMedia(...a)),
                getUserMedia: (...a) => (media.micCalls++, media.getUserMedia(...a)),
            },
        },
        document: {
            readyState: 'complete',
            querySelector: () => app,
            addEventListener() {},
            documentElement: { style: { setProperty() {} } },
            createElement: tag => sandbox.__create(tag),
        },
        AudioContext: class {
            constructor() {
                this.destination = {};
            }
            createMediaStreamSource() {
                return { connect() {} };
            }
            createScriptProcessor() {
                return { connect() {}, disconnect() {} };
            }
            close() {
                return Promise.resolve();
            }
        },
        __create: () => ({}),
    };
    sandbox.window = sandbox;
    sandbox.electronAPI = {
        platform,
        on() {},
        invoke: async (channel, ...args) => {
            calls.push([channel, ...args]);
            if (channel === 'storage:get-preferences') return { success: true, data: prefs };
            return invoke(channel, ...args);
        },
    };
    vm.runInNewContext(source, vm.createContext(sandbox));
    return { sandbox, app, media, calls, statuses, responses, daddy: sandbox.cheatingDaddy };
}

test('C1: Close while the share picker is open releases the streams that arrive afterwards', async () => {
    const r = loadRenderer({ platform: 'linux', prefs: { audioMode: 'both' } });
    const picker = deferred();
    r.media.getDisplayMedia = () => picker.promise;
    r.media.getUserMedia = async () => fakeStream({ video: false });

    const started = r.daddy.startCapture();
    await tick();
    r.daddy.stopCapture(); // the user closed the session while the picker was still showing
    const loopback = fakeStream();
    picker.resolve(loopback);

    const result = await started;
    assert.equal(result.success, false);
    assert.equal(result.cancelled, true);
    assert.equal(loopback.stopped, 2, 'loopback audio and video tracks were stopped');
    assert.equal(r.media.micCalls, 0, 'the microphone is never opened after the cancel');
});

test('C1: a microphone permission that resolves after Close is stopped, not kept open', async () => {
    const r = loadRenderer({ platform: 'linux', prefs: { audioMode: 'mic_only' } });
    const permission = deferred();
    r.media.getUserMedia = () => permission.promise;
    const started = r.daddy.startCapture();
    await tick();
    await tick();
    r.daddy.stopCapture();
    const mic = fakeStream({ video: false });
    permission.resolve(mic);
    assert.equal((await started).cancelled, true);
    assert.equal(mic.stopped, 1);
});

test('C1: on macOS a SystemAudioDump that starts after Close is stopped again', async () => {
    const start = deferred();
    const r = loadRenderer({ platform: 'darwin', invoke: async channel => (channel === 'start-macos-audio' ? start.promise : { success: true }) });
    const started = r.daddy.startCapture();
    await tick();
    await tick();
    r.daddy.stopCapture();
    r.calls.length = 0;
    start.resolve({ success: true });
    assert.equal((await started).cancelled, true);
    assert.ok(r.calls.some(([ch]) => ch === 'stop-macos-audio'));
});

test('C1: a cancelled or denied picker is reported as a failure the caller can act on', async () => {
    const r = loadRenderer({ platform: 'linux' });
    r.media.getDisplayMedia = async () => {
        throw new Error('Permission denied');
    };
    const result = await r.daddy.startCapture();
    assert.deepEqual(plain(result), { success: false, error: 'Permission denied' });
    assert.ok(r.statuses.some(s => /Audio capture error: Permission denied/.test(s)));

    const noAudio = loadRenderer({ platform: 'linux' });
    noAudio.media.getDisplayMedia = async () => fakeStream({ audio: false });
    assert.match((await noAudio.daddy.startCapture()).error, /No system audio was shared/);
});

test('C9: an unknown stored audio mode falls back to both (speaker + microphone), like the main process', async () => {
    const r = loadRenderer({ platform: 'linux', prefs: { audioMode: 'bogus' } });
    r.media.getDisplayMedia = async () => fakeStream();
    r.media.getUserMedia = async () => fakeStream({ video: false });
    assert.deepEqual(plain(await r.daddy.startCapture()), { success: true });
    assert.equal(r.media.micCalls, 1);
    r.daddy.stopCapture();
});

test("C9: a denied microphone in 'both' mode is returned as a warning, and fatal in mic_only", async () => {
    const both = loadRenderer({ platform: 'linux', prefs: { audioMode: 'both' } });
    both.media.getDisplayMedia = async () => fakeStream();
    both.media.getUserMedia = async () => {
        throw new Error('NotAllowedError');
    };
    const result = await both.daddy.startCapture();
    assert.equal(result.success, true);
    assert.match(result.warning, /Microphone unavailable/);
    both.daddy.stopCapture();

    const only = loadRenderer({ platform: 'linux', prefs: { audioMode: 'mic_only' } });
    only.media.getUserMedia = async () => {
        throw new Error('NotAllowedError');
    };
    const failed = await only.daddy.startCapture();
    assert.equal(failed.success, false);
    assert.match(failed.error, /Microphone access failed/);
});

test('C6: Cmd/Ctrl+Enter takes a screenshot only in the assistant view', async () => {
    const r = loadRenderer();
    r.media.getDisplayMedia = async () => {
        throw new Error('denied');
    };
    for (const view of ['customize', 'history', 'help', 'feedback', 'ai-customize']) {
        r.app.currentView = view;
        r.daddy.handleShortcut('ctrl+enter');
        await tick();
    }
    assert.equal(r.media.displayCalls, 0, 'no screen picker on non-assistant views');
    assert.equal(r.app.started, 0);

    r.app.currentView = 'main';
    r.daddy.handleShortcut('cmd+enter');
    assert.equal(r.app.started, 1, 'the main view still starts the session');

    r.app.currentView = 'assistant';
    r.daddy.handleShortcut('ctrl+enter');
    await tick();
    assert.equal(r.media.displayCalls, 1);
});

function readyScreenshotRenderer(invoke) {
    const r = loadRenderer({ platform: 'linux', invoke });
    r.media.getDisplayMedia = async () => fakeStream({ audio: false });
    r.sandbox.__create = tag =>
        tag === 'video'
            ? { readyState: 4, videoWidth: 2560, videoHeight: 1440, muted: false, play: async () => {}, pause() {} }
            : { getContext: () => ({ drawImage() {} }), toBlob: (cb, type, quality) => cb({ type, quality }) };
    r.sandbox.FileReader = class {
        readAsDataURL() {
            this.result = `data:image/jpeg;base64,${'A'.repeat(400)}`;
            setImmediate(() => this.onloadend());
        }
    };
    return r;
}

test('C7: captureManualScreenshot resolves on early returns so the Analyze button cannot stick', async () => {
    const denied = loadRenderer();
    denied.media.getDisplayMedia = async () => {
        throw new Error('denied');
    };
    assert.equal(await denied.sandbox.captureManualScreenshot(), undefined);

    const nullBlob = readyScreenshotRenderer();
    nullBlob.sandbox.__create = tag =>
        tag === 'video'
            ? { readyState: 4, videoWidth: 10, videoHeight: 10, play: async () => {} }
            : { getContext: () => ({ drawImage() {} }), toBlob: cb => cb(null) };
    assert.equal(await nullBlob.sandbox.captureManualScreenshot(), undefined);
});

test('C7: captureManualScreenshot waits for the analysis and turns an IPC failure into a visible error card', async () => {
    const reply = deferred();
    const r = readyScreenshotRenderer(channel => (channel === 'send-image-content' ? reply.promise : { success: true }));
    let done = false;
    const run = r.sandbox.captureManualScreenshot().then(() => (done = true));
    await new Promise(res => setTimeout(res, 20));
    assert.equal(done, false, 'still waiting for the model');
    reply.resolve({ success: true, model: 'm', text: '' });
    await run;
    assert.equal(done, true);

    const failing = readyScreenshotRenderer(async channel => {
        if (channel === 'send-image-content') throw new Error('ipc down');
        return { success: true };
    });
    await failing.sandbox.captureManualScreenshot();
    assert.deepEqual(plain(failing.responses), ['Error: ipc down']);
});

test('a session that could not be written is logged as an error, not as saved', async () => {
    const listeners = {};
    const logs = [];
    const context = {
        console: { log: (...a) => logs.push(['log', a.join(' ')]), warn() {}, error: (...a) => logs.push(['error', a.join(' ')]) },
        document: { readyState: 'loading', querySelector: () => ({}), addEventListener() {} },
        electronAPI: {
            platform: 'linux',
            on: (channel, fn) => (listeners[channel] = fn),
            invoke: async channel => (channel === 'storage:save-session' ? { success: false, error: 'disk full' } : { success: true, data: {} }),
        },
    };
    context.window = context;
    vm.runInNewContext(source, context);
    await listeners['save-conversation-turn']({}, { sessionId: '1', fullHistory: [] });
    assert.ok(logs.some(([level, text]) => level === 'error' && /disk full/.test(text)));
    assert.ok(!logs.some(([, text]) => /saved/.test(text)));
});

test('automatic live mic switching: devicechange swaps default microphone mid-call without stopping capture', async () => {
    const r = loadRenderer({ platform: 'darwin', prefs: { audioMode: 'mic_only', micDeviceId: 'default' } });
    const listeners = new Map();
    let currentDefault = { deviceId: 'default', kind: 'audioinput', groupId: 'g-mac', label: 'Default - MacBook Pro Microphone' };
    const streams = [];
    r.sandbox.navigator.mediaDevices.enumerateDevices = async () => [currentDefault];
    r.sandbox.navigator.mediaDevices.addEventListener = (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
    };
    r.sandbox.navigator.mediaDevices.removeEventListener = (ev, fn) => listeners.get(ev)?.delete(fn);
    r.media.getUserMedia = async () => {
        const track = {
            kind: 'audio',
            readyState: 'live',
            label: currentDefault.label,
            stopped: false,
            getSettings: () => ({ deviceId: currentDefault.deviceId, groupId: currentDefault.groupId }),
            addEventListener: () => {},
            removeEventListener: () => {},
            stop() {
                this.stopped = true;
                this.readyState = 'ended';
            },
        };
        const stream = { getTracks: () => [track], getAudioTracks: () => [track], getVideoTracks: () => [] };
        streams.push({ stream, track });
        return stream;
    };

    const res = plain(await r.daddy.startCapture());
    assert.equal(res.success, true);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].track.stopped, false);

    // Simulate AirPods becoming the macOS default input mid-call
    currentDefault = { deviceId: 'default', kind: 'audioinput', groupId: 'g-airpods', label: 'Default - AirPods Pro' };
    for (const fn of listeners.get('devicechange') || []) fn();
    await new Promise(resolve => setTimeout(resolve, 260));

    assert.equal(streams.length, 2, 'acquired new stream on default device change');
    assert.equal(streams[0].track.stopped, true, 'old mic track was cleanly stopped');
    assert.equal(streams[1].track.stopped, false, 'new AirPods mic track is live');

    r.daddy.stopCapture();
    assert.equal(streams[1].track.stopped, true);
    assert.equal(listeners.get('devicechange')?.size || 0, 0, 'devicechange listener removed on stopCapture');
});

test('automatic live mic switching: track ended re-acquires microphone mid-call and falls back to default if pinned device fails', async () => {
    const r = loadRenderer({ platform: 'darwin', prefs: { audioMode: 'mic_only', micDeviceId: 'airpods-id' } });
    let failPinned = false;
    const endedHandlers = [];
    const constraintsSeen = [];
    r.media.getUserMedia = async constraints => {
        constraintsSeen.push(constraints);
        if (failPinned && constraints?.audio?.deviceId?.exact === 'airpods-id') {
            throw new Error('Device disconnected');
        }
        const track = {
            kind: 'audio',
            readyState: 'live',
            label: constraints?.audio?.deviceId ? 'AirPods Pro' : 'MacBook Pro Microphone',
            stopped: false,
            getSettings: () => ({ deviceId: constraints?.audio?.deviceId?.exact || 'default', groupId: 'g1' }),
            addEventListener: (ev, fn) => {
                if (ev === 'ended') endedHandlers.push(fn);
            },
            removeEventListener: () => {},
            stop() {
                this.stopped = true;
                this.readyState = 'ended';
            },
        };
        return { getTracks: () => [track], getAudioTracks: () => [track], getVideoTracks: () => [] };
    };

    const res = plain(await r.daddy.startCapture());
    assert.equal(res.success, true);
    assert.equal(constraintsSeen[0].audio.deviceId.exact, 'airpods-id');

    // Pinned AirPods disconnect mid-call -> track 'ended' fires -> falls back to default mic
    failPinned = true;
    endedHandlers[0]();
    await new Promise(resolve => setTimeout(resolve, 30));

    assert.equal(constraintsSeen.length, 3, 'tried pinned id, then fell back to system default');
    assert.equal(constraintsSeen[2].audio.deviceId, undefined, 'fallback uses system default constraints');
    r.daddy.stopCapture();
});

test('H2: explicit user switchMicDevice is not overridden by a concurrent devicechange event', async () => {
    const r = loadRenderer({ platform: 'darwin', prefs: { audioMode: 'mic_only', micDeviceId: 'default' } });
    const listeners = new Map();
    let defaultDev = { deviceId: 'default', kind: 'audioinput', groupId: 'g-mac', label: 'Default - MacBook Mic' };
    r.sandbox.navigator.mediaDevices.enumerateDevices = async () => [defaultDev];
    r.sandbox.navigator.mediaDevices.addEventListener = (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
    };
    r.sandbox.navigator.mediaDevices.removeEventListener = (ev, fn) => listeners.get(ev)?.delete(fn);

    const seen = [];
    let pendingUser = null;
    r.media.getUserMedia = async constraints => {
        const id = constraints?.audio?.deviceId?.exact || 'default';
        seen.push(id);
        if (id === 'usb-mic') {
            pendingUser = deferred();
            await pendingUser.promise;
        }
        const track = {
            kind: 'audio',
            readyState: 'live',
            label: id,
            getSettings: () => ({ deviceId: id, groupId: id }),
            addEventListener() {},
            removeEventListener() {},
            stop() {
                this.readyState = 'ended';
            },
        };
        return { getTracks: () => [track], getAudioTracks: () => [track], getVideoTracks: () => [] };
    };

    assert.equal(plain(await r.daddy.startCapture()).success, true);
    const userSwitch = r.daddy.switchMicDevice('usb-mic');
    await tick();
    // devicechange fires while user's USB mic is still opening
    defaultDev = { deviceId: 'default', kind: 'audioinput', groupId: 'g-airpods', label: 'Default - AirPods' };
    for (const fn of listeners.get('devicechange') || []) fn();
    await new Promise(resolve => setTimeout(resolve, 250));
    pendingUser.resolve();
    const res = plain(await userSwitch);
    assert.equal(res.success, true);
    assert.equal(res.deviceId, 'usb-mic');
    assert.deepEqual(seen, ['default', 'usb-mic'], 'automatic devicechange did not override user choice');
    r.daddy.stopCapture();
});

test('L2: a throwing replaceStream stops the newly acquired microphone stream so nothing leaks', async () => {
    const r = loadRenderer({ platform: 'darwin', prefs: { audioMode: 'mic_only', micDeviceId: 'default' } });
    let count = 0;
    const streams = [];
    r.sandbox.AudioContext = class {
        constructor() {
            this.destination = {};
        }
        createMediaStreamSource() {
            if (++count === 2) throw new Error('AudioContext closed');
            return { connect() {}, disconnect() {} };
        }
        createScriptProcessor() {
            return { connect() {}, disconnect() {} };
        }
        close() {
            return Promise.resolve();
        }
    };
    r.media.getUserMedia = async () => {
        const s = fakeStream({ video: false });
        streams.push(s);
        return s;
    };
    assert.equal(plain(await r.daddy.startCapture()).success, true);
    const res = plain(await r.daddy.switchMicDevice('other-mic'));
    assert.equal(res.success, false);
    assert.equal(streams[1].stopped, 1, 'leaked stream was stopped on replaceStream failure');
    r.daddy.stopCapture();
});

test('L1: stopCapture while setupActiveMic is awaiting enumerateDevices returns cancelled', async () => {
    const r = loadRenderer({ platform: 'darwin', prefs: { audioMode: 'mic_only', micDeviceId: 'default' } });
    const enumDef = deferred();
    r.sandbox.navigator.mediaDevices.enumerateDevices = () => enumDef.promise;
    r.media.getUserMedia = async () => fakeStream({ video: false });
    const p = r.daddy.startCapture();
    await tick();
    await tick();
    r.daddy.stopCapture();
    enumDef.resolve([]);
    const res = plain(await p);
    assert.equal(res.success, false);
    assert.equal(res.cancelled, true);
});

test('late-connected microphone in both mode is picked up on devicechange and cleaned up on stopCapture', async () => {
    const r = loadRenderer({ platform: 'darwin', prefs: { audioMode: 'both', micDeviceId: 'usb-mic' } });
    const listeners = new Map();
    r.sandbox.navigator.mediaDevices.addEventListener = (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
    };
    r.sandbox.navigator.mediaDevices.removeEventListener = (ev, fn) => listeners.get(ev)?.delete(fn);
    let micAvailable = false;
    const requestedConstraints = [];
    const lateStream = fakeStream({ video: false });
    r.media.getUserMedia = async constraints => {
        requestedConstraints.push(constraints);
        if (!micAvailable) throw new Error('Requested device not found');
        return lateStream;
    };

    const res = plain(await r.daddy.startCapture());
    assert.equal(res.success, true);
    assert.ok(res.warning);

    micAvailable = true;
    for (const fn of listeners.get('devicechange') || []) fn();
    await new Promise(resolve => setTimeout(resolve, 300));

    assert.equal(
        requestedConstraints.some(c => c?.audio?.deviceId?.exact === 'usb-mic'),
        true,
        'respects selected micDeviceId'
    );
    assert.equal(lateStream.stopped, 0, 'late mic stream is active');

    r.daddy.stopCapture();
    assert.equal(lateStream.stopped, 1, 'late mic stream is stopped on stopCapture');
    assert.equal(listeners.get('devicechange')?.size || 0, 0, 'devicechange listener removed on stopCapture');
});

test('stopCapture while late-connected mic getUserMedia is pending stops the late stream and removes listener', async () => {
    const r = loadRenderer({ platform: 'darwin', prefs: { audioMode: 'both', micDeviceId: 'default' } });
    const listeners = new Map();
    r.sandbox.navigator.mediaDevices.addEventListener = (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev).add(fn);
    };
    r.sandbox.navigator.mediaDevices.removeEventListener = (ev, fn) => listeners.get(ev)?.delete(fn);
    let pendingDef = null;
    r.media.getUserMedia = async () => {
        if (!pendingDef) throw new Error('No mic yet');
        return pendingDef.promise;
    };

    const res = plain(await r.daddy.startCapture());
    assert.equal(res.success, true);
    assert.ok(res.warning);

    pendingDef = deferred();
    for (const fn of listeners.get('devicechange') || []) fn();
    await new Promise(resolve => setTimeout(resolve, 300));

    r.daddy.stopCapture();
    const lateStream = fakeStream({ video: false });
    pendingDef.resolve(lateStream);
    await tick();
    assert.equal(lateStream.stopped, 1, 'late stream resolved after stopCapture is stopped');
    assert.equal(listeners.get('devicechange')?.size || 0, 0, 'devicechange listener removed on stopCapture');
});

test('switchMicDevice while no mic is active starts the chosen device and handles concurrent switches', async () => {
    const r = loadRenderer({ platform: 'darwin', prefs: { audioMode: 'both', micDeviceId: 'default' } });
    r.sandbox.navigator.mediaDevices.addEventListener = () => {};
    r.sandbox.navigator.mediaDevices.removeEventListener = () => {};
    let allowMic = false;
    const requestedIds = [];
    const firstDef = deferred();
    let firstUsed = false;
    r.media.getUserMedia = async constraints => {
        const exact = constraints?.audio?.deviceId?.exact || 'default';
        requestedIds.push(exact);
        if (!allowMic) throw new Error('No mic yet');
        if (exact === 'mic-1' && !firstUsed) {
            firstUsed = true;
            return firstDef.promise;
        }
        return fakeStream({ video: false });
    };

    const startRes = plain(await r.daddy.startCapture());
    assert.equal(startRes.success, true);
    assert.ok(startRes.warning);

    allowMic = true;
    const p1 = r.daddy.switchMicDevice('mic-1');
    const p2 = r.daddy.switchMicDevice('mic-2');
    const staleStream = fakeStream({ video: false });
    firstDef.resolve(staleStream);

    const [res1, res2] = [plain(await p1), plain(await p2)];
    assert.equal(res1.success, true);
    assert.equal(res2.success, true);
    assert.equal(res2.active, true);
    assert.equal(res2.deviceId, 'mic-2');
    assert.equal(staleStream.stopped, 1, 'stale stream from superseded switch is stopped');
    assert.ok(requestedIds.includes('mic-2'));

    r.daddy.stopCapture();
});

