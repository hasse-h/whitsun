const test = require('node:test');
const assert = require('node:assert/strict');
const { findTermMatches, annotateClickableTerms } = require('../src/utils/clickableTerms');
const { createTermExplainer } = require('../src/utils/termExplainer');

test('findTermMatches detects curated ML/search terms, acronyms, and inner-capital/digit terms', () => {
    const text = 'Use InfoNCE with BM25, NDCG, ColBERT, FlashAttention, and Pre-LN instead of softmax.';
    const found = findTermMatches(text).map(m => m.term);
    for (const expected of ['InfoNCE', 'BM25', 'NDCG', 'ColBERT', 'FlashAttention', 'Pre-LN', 'softmax']) {
        assert.ok(found.includes(expected), `expected ${expected} in ${JSON.stringify(found)}`);
    }
});

test('findTermMatches ignores common stop acronyms', () => {
    const found = findTermMatches('I AM IN THE US OR UK').map(m => m.term);
    assert.equal(found.includes('I'), false);
    assert.equal(found.includes('AM'), false);
    assert.equal(found.includes('US'), false);
});

test('annotateClickableTerms wraps terms while skipping headline, katex, diagram, code, and links', () => {
    function makeNode(nodeType, tagName, classNames = [], text = '') {
        const node = {
            nodeType,
            tagName,
            nodeValue: text,
            childNodes: [],
            parentNode: null,
            parentElement: null,
            attrs: {},
            className: classNames.join(' '),
            classList: { contains: cls => classNames.includes(cls) },
            setAttribute(k, v) {
                this.attrs[k] = v;
            },
            getAttribute(k) {
                return this.attrs[k];
            },
            appendChild(child) {
                child.parentNode = this;
                if (this.nodeType === 1) child.parentElement = this;
                this.childNodes.push(child);
                return child;
            },
            replaceChild(newChild, oldChild) {
                const idx = this.childNodes.indexOf(oldChild);
                if (idx === -1) return;
                const items = newChild.nodeType === 11 ? newChild.childNodes : [newChild];
                for (const item of items) {
                    item.parentNode = this;
                    item.parentElement = this;
                }
                this.childNodes.splice(idx, 1, ...items);
            },
            querySelector(sel) {
                if (sel === 'p') return this.childNodes.find(c => c.tagName === 'P') || null;
                if (sel === 'strong, b') return this.childNodes.find(c => c.tagName === 'STRONG' || c.tagName === 'B') || null;
                return null;
            },
        };
        return node;
    }

    const doc = {
        createElement: tag => makeNode(1, tag.toUpperCase()),
        createTextNode: text => makeNode(3, null, [], text),
        createDocumentFragment: () => makeNode(11, null),
    };

    const container = makeNode(1, 'DIV');
    container.ownerDocument = doc;

    const p1 = makeNode(1, 'P');
    const strong = makeNode(1, 'STRONG');
    strong.appendChild(doc.createTextNode('Use BM25 and InfoNCE for hybrid search.'));
    p1.appendChild(strong);

    const p2 = makeNode(1, 'P');
    p2.appendChild(doc.createTextNode('We combine BM25 with InfoNCE and '));
    const code = makeNode(1, 'CODE');
    code.appendChild(doc.createTextNode('ColBERT'));
    p2.appendChild(code);

    const p3 = makeNode(1, 'P');
    const katex = makeNode(1, 'SPAN', ['katex']);
    katex.appendChild(doc.createTextNode('InfoNCE'));
    p3.appendChild(katex);

    container.appendChild(p1);
    container.appendChild(p2);
    container.appendChild(p3);

    annotateClickableTerms(container, { isStreaming: false });

    const collectLinks = node => {
        const out = [];
        for (const c of node.childNodes) {
            if (c.className === 'term-link') out.push(c.getAttribute('data-term'));
            else if (c.childNodes?.length) out.push(...collectLinks(c));
        }
        return out;
    };

    assert.deepEqual(collectLinks(p1), [], 'headline is untouched');
    assert.deepEqual(collectLinks(p2), ['BM25', 'InfoNCE'], 'body terms wrapped, code untouched');
    assert.deepEqual(collectLinks(p3), [], 'katex is untouched');
});

test('createTermExplainer caches by normalized term + context hash, evicts LRU, and does not cache failures', async () => {
    let calls = 0;
    let shouldFail = false;
    const explainer = createTermExplainer({
        maxCacheSize: 2,
        generate: async prompt => {
            calls++;
            if (shouldFail) throw new Error('API offline');
            return `**Definition:** ${prompt.slice(0, 20)}`;
        },
    });

    const first = await explainer.explain({ term: 'InfoNCE', context: 'Contrastive loss', mode: 'discussant' });
    assert.equal(first.cached, false);
    assert.equal(calls, 1);

    const second = await explainer.explain({ term: '  infonce ', context: 'Contrastive loss', mode: 'discussant' });
    assert.equal(second.cached, true);
    assert.equal(calls, 1);

    // Fill cache to evict InfoNCE
    await explainer.explain({ term: 'BM25', context: 'ctx1' });
    await explainer.explain({ term: 'NDCG', context: 'ctx2' });
    const afterEvict = await explainer.explain({ term: 'InfoNCE', context: 'Contrastive loss' });
    assert.equal(afterEvict.cached, false);

    // Failures are not cached
    shouldFail = true;
    await assert.rejects(() => explainer.explain({ term: 'ColBERT', context: 'ctx3' }), /API offline/);
    shouldFail = false;
    const recovered = await explainer.explain({ term: 'ColBERT', context: 'ctx3' });
    assert.equal(recovered.cached, false);
});
