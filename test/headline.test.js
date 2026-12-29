const test = require('node:test');
const assert = require('node:assert/strict');
const { capHeadline, hasHeadlineLimit, MAX_HEADLINE_WORDS } = require('../src/utils/headline');
const { WORKED_ANSWER, getSystemPrompt } = require('../src/utils/prompts');

const REST = '\n\n---\n\n- A point, because of a reason.\n\n---\n\n**Example:** One line.';
const n = count => Array.from({ length: count }, (_, i) => `word${i + 1}`).join(' ');
const headlineOf = text => /\*\*([^\n]*?)\*\*/.exec(text)[1];
const count = text => text.trim().split(/\s+/).length;

test('a headline of at most 20 words is unchanged', () => {
    for (const answer of [WORKED_ANSWER, `**${n(1)}**${REST}`, `**${n(20)}**${REST}`, 'Plain text', '', `## **${n(20)}**`])
        assert.equal(capHeadline(answer), answer);
    assert.equal(capHeadline(undefined), undefined);
});

test('a headline of any length is returned unchanged without ellipsis', () => {
    for (const words of [1, 20, 21, 22, 40, 200]) {
        const answer = `**${n(words)}**${REST}`;
        assert.equal(capHeadline(answer), answer);
        assert.ok(!capHeadline(answer).includes('…'));
    }
    const clause = '**I would use a two-stage ranker with a cheap first pass, because the heavy model is far too slow to score every single item.**';
    assert.equal(capHeadline(clause), clause);
    assert.equal(capHeadline(`**Yes**, ${n(25)}. A second sentence stays.${REST}`), `**Yes**, ${n(25)}. A second sentence stays.${REST}`);
});

test('only profiles with a headline are limited, and the prompt tells the model to count', () => {
    assert.ok(hasHeadlineLimit('discussant') && hasHeadlineLimit('interview'));
    assert.ok(!hasHeadlineLimit('sales') && !hasHeadlineLimit('meeting'));
    for (const profile of ['discussant', 'interview']) {
        const p = getSystemPrompt(profile, '', false, '');
        assert.match(p, /Aim for 12 to 16 words and count them before you write/);
        assert.match(p, /at most 20 words \(aim for 12 to 16, count them\)/);
    }
});
