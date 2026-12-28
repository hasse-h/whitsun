require('./setup');
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_TERMS, MAX_TERMS, extractSttGlossary, createNameCorrector } = require('../src/utils/sttGlossary');
const { buildSttConfig, connectWithVocabulary } = require('../src/utils/liveSession');

test('built-in names always come first', () => {
    const { ML_SEARCH_TERMS } = require('../src/utils/sttGlossary');
    assert.deepEqual(extractSttGlossary(), [...DEFAULT_TERMS, ...ML_SEARCH_TERMS]);
    for (const t of ['Hasse', 'Hallström', 'QuTwo', 'Synderesis', 'Zalando', 'twoday', 'Mehiläinen', 'Whitsun'])
        assert.ok(DEFAULT_TERMS.includes(t), t);
});

test('names and terms come from My Facts and the prep materials, ordinary words do not', () => {
    const g = extractSttGlossary({
        myFacts: [
            { text: 'I built the search for Mehiläinen with pgvector and BM25.' },
            { text: "Worked with Anna Virtanen on Lakera's guardrails." },
        ],
        prepMaterials: [
            {
                name: 'brief.md',
                text: '# Interviewers\n- Samantha Okafor leads Search. Her team uses Vespa.\nThe panel starts on Monday. Vespa runs in Berlin.',
            },
            'We discuss NDCG and embeddings.',
        ],
        extraTerms: ['Priya Sharma', 'hasse', ''],
    });
    for (const t of ['BM25', 'pgvector', 'Anna Virtanen', 'Lakera', 'Samantha Okafor', 'Vespa', 'Berlin', 'NDCG', 'embeddings', 'Priya Sharma'])
        assert.ok(g.includes(t), `${t} in ${g}`);
    for (const t of ['The', 'Worked', 'Monday', 'We', 'Her', 'I', 'hasse']) assert.ok(!g.includes(t), t);
    assert.equal(new Set(g.map(t => t.toLowerCase())).size, g.length, 'no duplicates');
});

test('the list is capped, and names from My Facts survive a flood of prep names', () => {
    const letters = n => [...String(n)].map(d => 'abcdefghij'[d]).join('');
    const flood = Array.from({ length: 500 }, (_, i) => `We met Zed${letters(i)} there.`).join('\n');
    const g = extractSttGlossary({ myFacts: 'I led the Fortum project.', prepMaterials: flood });
    assert.equal(g.length, MAX_TERMS);
    assert.ok(g.includes('Fortum'));
    assert.ok(g.every(t => t.length <= 40));
});

test('names: a misheard "Hasse" is corrected where someone is addressed', () => {
    const fix = createNameCorrector(['Hasse']);
    for (const [heard, right] of [
        ['Hi Has, good evening. Thanks for making the time.', 'Hi Hasse, good evening. Thanks for making the time.'],
        ['Hi has, good', 'Hi Hasse, good'],
        ['Hi Hase, nice to meet you.', 'Hi Hasse, nice to meet you.'],
        ['Hello Haas nice to meet you', 'Hello Hasse nice to meet you'],
        ["That's all from us today, Hase.", "That's all from us today, Hasse."],
        ['Hase, what do you think?', 'Hasse, what do you think?'],
        ['Hi Hasse, welcome', 'Hi Hasse, welcome'],
    ])
        assert.equal(fix(heard), right);
});

test('names: ordinary English is left alone, and nothing happens without the name in the glossary', () => {
    const fix = createNameCorrector(extractSttGlossary());
    for (const t of [
        'He has, I think, two of them.',
        'Hi, has anyone seen the agenda?',
        'Hi has anyone joined yet?',
        'She has a phase plan and the database has it.',
        'What has changed?',
        'The house, the hassle and the haze.',
        'We need two queues, two days and two databases.',
        'It takes two days today.',
    ])
        assert.equal(fix(t), t);
    assert.equal(createNameCorrector(['Zalando'])('Hi Has, hello'), 'Hi Has, hello');
});

test('names: accents and inner capitals of glossary words are restored', () => {
    const fix = createNameCorrector(extractSttGlossary({ prepMaterials: 'We use GitHub Actions.' }));
    assert.equal(fix('Did Hallstrom work at mehilainen or qutwo with github?'), 'Did Hallström work at Mehiläinen or QuTwo with GitHub?');
    assert.equal(fix('Tell me about cue two.'), 'Tell me about QuTwo.');
});

test('STT setup: hints go only into the documented field; no system instruction', () => {
    assert.deepEqual(buildSttConfig(), { responseModalities: ['TEXT'], inputAudioTranscription: {}, sessionResumption: {} });
    assert.deepEqual(buildSttConfig({ handle: 'h', vocabulary: ['Hasse'] }), {
        responseModalities: ['TEXT'],
        inputAudioTranscription: { customVocabulary: ['Hasse'] },
        sessionResumption: { handle: 'h' },
    });
});

test('STT setup: other failures are not blamed on the hints; refused hints are left out from then on', async () => {
    const calls = [];
    const down = async v => {
        calls.push(v);
        throw new Error('connect boom');
    };
    await assert.rejects(connectWithVocabulary(down, ['Hasse']), /boom/);
    assert.equal(calls.length, 1);

    const tried = [];
    let refused = 0;
    const picky = async v => {
        tried.push(v);
        if (v.length)
            throw new Error(
                'Live connection closed before setup completed (code 1007): Invalid JSON payload received. Unknown name "customVocabulary"'
            );
        return 'session';
    };
    assert.equal(await connectWithVocabulary(picky, ['Hasse'], () => refused++), 'session');
    assert.equal(await connectWithVocabulary(picky, ['Hasse'], () => refused++), 'session');
    assert.deepEqual([tried, refused], [[['Hasse'], [], []], 1]);
});

test('extractSttGlossary includes ML/search terms without crowding out user names', () => {
    const { ML_SEARCH_TERMS } = require('../src/utils/sttGlossary');
    const glossary = extractSttGlossary({
        myFacts: 'Alice Wonderland built a system.',
        prepMaterials: 'Bob Builder worked on ranking.',
    });
    assert.ok(glossary.includes('Alice Wonderland'));
    assert.ok(glossary.includes('Bob Builder'));
    for (const term of ['InfoNCE', 'NDCG', 'BM25', 'SPLADE', 'ColBERT', 'FlashAttention']) {
        assert.ok(ML_SEARCH_TERMS.includes(term));
        assert.ok(glossary.includes(term));
    }
});

test('normalizeAsrTerms fixes ML/search mishearings and leaves normal English unchanged', () => {
    const { normalizeAsrTerms } = require('../src/utils/sttGlossary');
    assert.equal(normalizeAsrTerms('We used info and CE loss with offline ND CG.'), 'We used InfoNCE loss with offline NDCG.');
    assert.equal(normalizeAsrTerms('Compare B M 25 against coal bert and flash attention.'), 'Compare BM25 against ColBERT and FlashAttention.');
    assert.equal(normalizeAsrTerms('Try sparse splayed retrieval or splayed vectors.'), 'Try sparse SPLADE retrieval or SPLADE vectors.');
    assert.equal(
        normalizeAsrTerms('Use pre ln, bi encoder, cross encoder, and kv cache on v llm.'),
        'Use Pre-LN, Bi-Encoder, Cross-Encoder, and KV cache on vLLM.'
    );

    // Negative cases: ordinary English and French must not be corrupted
    const normal =
        "The cat splayed its paws on the mat. We have info and coffee, and the coal mine is closed. J'ai eu l'info ce matin. info and CE certification.";
    assert.equal(normalizeAsrTerms(normal), normal);
});

test('normalizeAsrTerms and createNameCorrector keep the surname Colbert and fix ColBERT in technical context', () => {
    const { normalizeAsrTerms, createNameCorrector, extractSttGlossary } = require('../src/utils/sttGlossary');
    assert.equal(normalizeAsrTerms('Stephen Colbert hosted it.'), 'Stephen Colbert hosted it.');
    assert.equal(normalizeAsrTerms('Mr. Colbert said so.'), 'Mr. Colbert said so.');
    assert.equal(normalizeAsrTerms('Does Colbert scale?'), 'Does ColBERT scale?');
    assert.equal(normalizeAsrTerms('How does colbert work?'), 'How does ColBERT work?');
    assert.equal(normalizeAsrTerms('Compare col bert and Colbert retrieval.'), 'Compare ColBERT and ColBERT retrieval.');

    const correct = createNameCorrector(extractSttGlossary());
    assert.equal(correct('Stephen Colbert hosted it.'), 'Stephen Colbert hosted it.');
    assert.equal(correct('Mr. Colbert said so.'), 'Mr. Colbert said so.');
    assert.equal(correct('Does Colbert scale?'), 'Does ColBERT scale?');
    assert.equal(correct("J'ai eu l'info ce matin."), "J'ai eu l'info ce matin.");
});
