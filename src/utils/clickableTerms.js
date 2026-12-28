// Detects and annotates clickable technical terms in rendered answer DOM without touching KaTeX, Mermaid, code, links, or the bold headline.

const ML_SEARCH_TERMS =
    typeof require === 'function'
        ? require('./sttGlossary').ML_SEARCH_TERMS
        : [
              'InfoNCE',
              'NDCG',
              'BM25',
              'SPLADE',
              'SPLARE',
              'ColBERT',
              'RRF',
              'FAISS',
              'HNSW',
              'LoRA',
              'QLoRA',
              'RoPE',
              'FlashAttention',
              'softmax',
              'Pre-LN',
              'Bi-Encoder',
              'Cross-Encoder',
              'LambdaMART',
              'GBDT',
              'XGBoost',
              'LightGBM',
              'PR-AUC',
              'ROC-AUC',
              'MRR',
              'IPS',
              'TF-IDF',
              'KV cache',
              'vLLM',
              'BERT',
          ];

const EXTRA_GLOSSARY_TERMS = [
    'Transformer',
    'self-attention',
    'multi-head attention',
    'LayerNorm',
    'KL divergence',
    'cross-entropy',
    'cosine similarity',
    'dot-product',
    'propensity',
    'counterfactual',
    'distillation',
    'quantization',
    'pgvector',
    'embeddings',
    'reranking',
    'RAG',
    'LLM',
    'MLP',
    'FFN',
];

const CURATED_TERMS = [...new Set([...ML_SEARCH_TERMS, ...EXTRA_GLOSSARY_TERMS])].sort((a, b) => b.length - a.length);

const SKIP_TAGS = new Set(['CODE', 'PRE', 'A', 'BUTTON', 'SCRIPT', 'STYLE', 'SVG', 'MATH']);
const SKIP_CLASSES = ['katex', 'diagram', 'term-link'];

function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Curated terms (matched case-insensitively), plus generic acronyms / inner-capital / letter+digit rules (case-sensitive).
const CURATED_PATTERN = CURATED_TERMS.map(escapeRegex).join('|');
const CURATED_REGEX = new RegExp(`\\b(?:${CURATED_PATTERN})\\b`, 'gi');
const GENERIC_REGEX = new RegExp(
    `\\b(?:[A-Z]{2,}[A-Z0-9]{0,6}(?:-[A-Z0-9]{1,6})?|[A-Za-z]+[A-Z][A-Za-z0-9-]*|[A-Z]{2,}\\d+[A-Za-z0-9-]*|[A-Z]\\d{2,}[A-Za-z0-9-]*)\\b`,
    'g'
);

const STOP_ACRONYMS = new Set([
    'I',
    'A',
    'AM',
    'PM',
    'US',
    'UK',
    'EU',
    'OR',
    'AND',
    'THE',
    'FOR',
    'NOT',
    'BUT',
    'YES',
    'NO',
    'OK',
    'VS',
    'EG',
    'IE',
    'ETC',
    'CEO',
    'CTO',
    'CFO',
    'COO',
    'VP',
    'IT',
    'HR',
    'PR',
    'IN',
    'ON',
    'AT',
    'TO',
    'OF',
    'IS',
    'AS',
    'BY',
    'IF',
    'SO',
    'UP',
    'DO',
    'GO',
    'WE',
    'HE',
    'ME',
    'MY',
    'WHY',
    'HOW',
    'WHO',
    'WHAT',
    'WHEN',
    'WHERE',
    'ALL',
    'ANY',
    'ONE',
    'TWO',
    'NEW',
    'OLD',
    'BIG',
    'OUT',
    'OFF',
    'SET',
    'GET',
    'PUT',
    'RUN',
    'USE',
    'SEE',
    'TRY',
    'ADD',
    'END',
    'TOP',
    'LOW',
    'MAX',
    'MIN',
    'AVG',
    'SUM',
    'ID',
    'GitHub',
    'JavaScript',
    'TypeScript',
    'macOS',
    'iOS',
    'iPhone',
    'iPad',
    'YouTube',
    'LinkedIn',
    'OpenAI',
    'ChatGPT',
    'GraphQL',
    'PostgreSQL',
    'MySQL',
    'NoSQL',
    'DevOps',
]);

function findTermMatches(text) {
    if (!text || typeof text !== 'string') return [];
    const matches = [];
    const overlaps = (start, end) => matches.some(m => start < m.index + m.length && end > m.index);

    CURATED_REGEX.lastIndex = 0;
    let m;
    while ((m = CURATED_REGEX.exec(text)) !== null) {
        const value = m[0];
        if (STOP_ACRONYMS.has(value)) continue;
        matches.push({ term: value, index: m.index, length: value.length });
    }

    GENERIC_REGEX.lastIndex = 0;
    while ((m = GENERIC_REGEX.exec(text)) !== null) {
        const value = m[0];
        if (STOP_ACRONYMS.has(value)) continue;
        const start = m.index;
        const end = start + value.length;
        if (overlaps(start, end)) continue;
        matches.push({ term: value, index: start, length: value.length });
    }

    matches.sort((a, b) => a.index - b.index);
    return matches;
}

function shouldSkipNode(node, headlineEl) {
    let cur = node.nodeType === 3 ? node.parentElement : node;
    while (cur) {
        if (cur === headlineEl) return true;
        if (SKIP_TAGS.has(cur.tagName)) return true;
        if (cur.classList && SKIP_CLASSES.some(cls => cur.classList.contains(cls))) return true;
        cur = cur.parentElement;
    }
    return false;
}

function getHeadlineElement(container, skipHeadline) {
    if (!skipHeadline) return null;
    return container.querySelector('.headline');
}

function isWordSpan(node) {
    return node && node.nodeType === 1 && node.tagName === 'SPAN' && node.hasAttribute('data-word');
}

function makeTermSpan(doc, term) {
    const span = doc.createElement('span');
    span.className = 'term-link';
    span.setAttribute('role', 'button');
    span.setAttribute('tabindex', '0');
    span.setAttribute('data-term', term);
    span.textContent = term;
    return span;
}

function wrapTextNode(doc, textNode) {
    const text = textNode.nodeValue;
    const matches = findTermMatches(text);
    if (!matches.length) return;

    const frag = doc.createDocumentFragment();
    let lastIndex = 0;
    for (const { term, index, length } of matches) {
        if (index > lastIndex) {
            frag.appendChild(doc.createTextNode(text.slice(lastIndex, index)));
        }
        frag.appendChild(makeTermSpan(doc, term));
        lastIndex = index + length;
    }
    if (lastIndex < text.length) {
        frag.appendChild(doc.createTextNode(text.slice(lastIndex)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
}

function getNodeText(node) {
    return node.nodeType === 3 ? node.nodeValue || '' : node.textContent || '';
}

function annotateWordSpanRun(doc, run, { skipLast = false } = {}) {
    const combined = run.map(getNodeText).join('');
    let matches = findTermMatches(combined);
    if (!matches.length) return;
    if (skipLast) {
        const trimmedLen = combined.replace(/\s+$/, '').length;
        matches = matches.filter(m => m.index + m.length < trimmedLen);
        if (!matches.length) return;
    }

    const parent = run[0].parentNode;
    const frag = doc.createDocumentFragment();
    let pos = 0;
    let nodeIdx = 0;
    let nodeOffset = 0;

    const appendRange = (start, end) => {
        while (nodeIdx < run.length && pos < end) {
            const node = run[nodeIdx];
            const nodeText = getNodeText(node);
            const len = nodeText.length;
            const nodeStart = pos;
            const nodeEnd = pos + len;
            const sliceStart = Math.max(start, nodeStart) - nodeStart;
            const sliceEnd = Math.min(end, nodeEnd) - nodeStart;
            if (sliceEnd > sliceStart) {
                const slice = nodeText.slice(sliceStart, sliceEnd);
                if (isWordSpan(node)) {
                    const s = doc.createElement('span');
                    s.setAttribute('data-word', '');
                    s.textContent = slice;
                    frag.appendChild(s);
                } else {
                    frag.appendChild(doc.createTextNode(slice));
                }
            }
            if (end >= nodeEnd) {
                pos = nodeEnd;
                nodeIdx++;
                nodeOffset = 0;
            } else {
                nodeOffset = sliceEnd;
                break;
            }
        }
    };

    const advanceTo = target => {
        while (nodeIdx < run.length && pos + getNodeText(run[nodeIdx]).length <= target) {
            pos += getNodeText(run[nodeIdx]).length;
            nodeIdx++;
            nodeOffset = 0;
        }
        if (nodeIdx < run.length) {
            nodeOffset = target - pos;
        }
    };

    let cursor = 0;
    for (const { term, index, length } of matches) {
        if (index > cursor) {
            appendRange(cursor, index);
        }
        frag.appendChild(makeTermSpan(doc, term));
        cursor = index + length;
        advanceTo(cursor);
    }
    if (cursor < combined.length) {
        appendRange(cursor, combined.length);
    }

    parent.insertBefore(frag, run[0]);
    for (const n of run) parent.removeChild(n);
}

function annotateClickableTerms(container, { isStreaming = false, skipHeadline = true } = {}) {
    if (!container || !container.ownerDocument) return;
    const doc = container.ownerDocument;
    const headlineEl = getHeadlineElement(container, skipHeadline);

    // Collect either contiguous runs of (textNode | span[data-word]) or standalone textNodes.
    const runs = [];
    const walk = el => {
        if (shouldSkipNode(el, headlineEl)) return;
        let currentRun = [];
        const flush = () => {
            if (currentRun.length) {
                runs.push(currentRun);
                currentRun = [];
            }
        };
        for (const child of [...el.childNodes]) {
            if (child.nodeType === 3 || isWordSpan(child)) {
                currentRun.push(child);
            } else {
                flush();
                if (child.nodeType === 1) walk(child);
            }
        }
        flush();
    };
    walk(container);

    const nonEmptyRuns = runs.filter(r => r.some(n => getNodeText(n).trim()));
    for (let i = 0; i < nonEmptyRuns.length; i++) {
        const run = nonEmptyRuns[i];
        const isLast = isStreaming && i === nonEmptyRuns.length - 1;
        if (run.some(isWordSpan)) {
            annotateWordSpanRun(doc, run, { skipLast: isLast });
        } else if (!isLast || nonEmptyRuns.length === 1) {
            for (const n of run) {
                if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim()) wrapTextNode(doc, n);
            }
        }
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CURATED_TERMS, findTermMatches, annotateClickableTerms };
}
if (typeof window !== 'undefined') {
    window.DiscussantClickableTerms = { CURATED_TERMS, findTermMatches, annotateClickableTerms };
}
