const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
let app, page, home;

const send = (channel, data) =>
    app.evaluate(({ BrowserWindow }, [ch, d]) => BrowserWindow.getAllWindows()[0].webContents.send(ch, d), [channel, data]);

const showAssistant = () =>
    page.evaluate(() => {
        const el = document.querySelector('cheating-daddy-app');
        Object.assign(el, { responses: [], responseMeta: [], currentResponseIndex: -1, currentView: 'assistant' });
    });

test.before(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'whitsun-terms-'));
    app = await _electron.launch({
        args: [root],
        cwd: root,
        env: {
            ...process.env,
            HOME: home,
            USERPROFILE: home,
            DISCUSSANT_CONFIG_DIR: path.join(home, 'config'),
            DISCUSSANT_PREP_DIR: path.join(home, 'prep'),
        },
    });
    page = await app.firstWindow();
    await page.waitForSelector('main-view');
    await app.evaluate(({ ipcMain }) => {
        globalThis.termCalls = [];
        globalThis.failNextTerm = false;
        ipcMain.removeHandler('term:explain');
        ipcMain.handle('term:explain', (e, payload) => {
            globalThis.termCalls.push(payload);
            if (globalThis.failNextTerm) {
                globalThis.failNextTerm = false;
                return { success: false, error: 'Simulated explain failure' };
            }
            if (payload.term.toLowerCase() === 'bm25') {
                return { success: true, data: { markdown: '**BM25** is a ranking function using TF-IDF.', cached: false } };
            }
            return { success: true, data: { markdown: `**${payload.term}** is a technical concept.`, cached: false } };
        });
    });
});

test.after(async () => {
    if (app) await app.close().catch(() => {});
    if (home) fs.rmSync(home, { recursive: true, force: true });
});

test('term popover: open, audio-status preserves DOM & selection, nested term, Back, Retry, double-click, Escape', async () => {
    await showAssistant();
    await send('new-response', '**Use BM25 for lexical search.**\n\n---\n\n- Pair BM25 with **NDCG** for evaluation.');
    await send('update-status', 'Listening…');

    const bm25Link = page.locator('assistant-view #responseContainer .term-link', { hasText: 'BM25' }).first();
    await bm25Link.waitFor();
    await bm25Link.click();

    const popover = page.locator('assistant-view .term-popover');
    await popover.waitFor();
    await popover.getByText('ranking function').waitFor();

    // Audio-status ticks must not rebuild .term-popover-body or clear selection
    await page.evaluate(() => {
        const av = document.querySelector('cheating-daddy-app').shadowRoot.querySelector('assistant-view');
        const body = av.shadowRoot.querySelector('.term-popover-body');
        window.__popoverBodyRef = body;
        const range = document.createRange();
        range.selectNodeContents(body);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        window.__selectedBefore = sel.toString();
    });
    for (let i = 0; i < 4; i++) {
        await send('audio-status', { level: 0.2 * (i + 1), active: true });
        await page.waitForTimeout(30);
    }
    const { sameNode, selectedAfter, selectedBefore } = await page.evaluate(() => {
        const av = document.querySelector('cheating-daddy-app').shadowRoot.querySelector('assistant-view');
        const body = av.shadowRoot.querySelector('.term-popover-body');
        return {
            sameNode: body === window.__popoverBodyRef,
            selectedBefore: window.__selectedBefore,
            selectedAfter: window.getSelection().toString(),
        };
    });
    assert.equal(sameNode, true, 'audio-status ticks must not rebuild .term-popover-body');
    assert.ok(selectedBefore.length > 0);
    assert.equal(selectedAfter, selectedBefore, 'audio-status ticks must not clear text selection');
    await page.evaluate(() => window.getSelection().removeAllRanges());

    // Nested term click + Back
    const nestedLink = popover.locator('.term-link', { hasText: 'TF-IDF' }).first();
    await nestedLink.waitFor();
    await nestedLink.click();
    await popover.getByText('TF-IDF is a technical concept.').waitFor();
    await popover.getByRole('button', { name: /Back/i }).click();
    await popover.getByText('ranking function').waitFor();

    // Escape closes popover
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'detached' });

    // Double-click does not immediately close popover
    await bm25Link.dblclick();
    await page.waitForTimeout(50);
    assert.equal(await popover.isVisible(), true, 'double-click should leave popover open');
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'detached' });

    // Retry on failure
    await app.evaluate(() => {
        globalThis.failNextTerm = true;
    });
    const ndcgLink = page.locator('assistant-view #responseContainer .term-link', { hasText: 'NDCG' }).first();
    await ndcgLink.click();
    await popover.getByText('Simulated explain failure').waitFor();
    await popover.getByRole('button', { name: /Retry/i }).click();
    await popover.getByText('NDCG is a technical concept.').waitFor();
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'detached' });
});

test('term popover: click while streaming still opens; drag-select and outside pointerup do not', async () => {
    await showAssistant();
    await send('new-response', '**Use lexical search.**\n\n---\n\n- Use BM25 for search, and more.');
    await send('update-status', 'Answering…');

    const bm25Link = page.locator('assistant-view #responseContainer .term-link', { hasText: 'BM25' }).first();
    await bm25Link.waitFor();
    const box = await bm25Link.boundingBox();

    // Press down on term, stream a chunk, then release
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await send('update-response', '**Use lexical search.**\n\n---\n\n- Use BM25 for search, and more streaming text.');
    await page.mouse.up();

    const popover = page.locator('assistant-view .term-popover');
    await popover.waitFor();
    await popover.getByText('ranking function').waitFor();
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'detached' });

    // Dragging to select text does not open popover, and pointerup outside #responseContainer does not leak
    const box2 = await page.locator('assistant-view #responseContainer .term-link', { hasText: 'BM25' }).first().boundingBox();
    await page.mouse.move(box2.x + 2, box2.y + box2.height / 2);
    await page.mouse.down();
    await page.mouse.move(box2.x + 2, 5, { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(50);
    assert.equal(await popover.count(), 0, 'pointerup outside #responseContainer should not open popover');
});
