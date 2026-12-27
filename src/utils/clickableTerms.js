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

// Curated terms (case-insensitive for multi-word/lowercase, exact/smart for acronyms), plus:
// - Acronyms: 2-8 uppercase letters/digits/hyphens (e.g. NDCG, BM25, ROC-AUC, PR-AUC)
// - Inner capitals or digits: e.g. InfoNCE, ColBERT, FlashAttention, XGBoost, Pre-LN, vLLM
const CURATED_PATTERN = CURATED_TERMS.map(escapeRegex).join('|');
const TERM_REGEX = new RegExp(
    `\\b(?:${CURATED_PATTERN}|[A-Z][A-Z0-9]{1,7}(?:-[A-Z0-9]{1,6})?|[A-Za-z]+[A-Z][A-Za-z0-9-]*|[A-Za-z]+\\d+[A-Za-z0-9-]*)\\b`,
    'g'
);

const STOP_ACRONYMS = new Set(['I', 'A', 'AM', 'PM', 'US', 'UK', 'EU', 'OR', 'AND', 'THE', 'FOR', 'NOT', 'BUT', 'YES', 'NO', 'OK', 'VS', 'EG', 'IE']);

function findTermMatches(text) {
    if (!text || typeof text !== 'string') return [];
    const matches = [];
    TERM_REGEX.lastIndex = 0;
    let m;
    while ((m = TERM_REGEX.exec(text)) !== null) {
        const value = m[0];
        if (STOP_ACRONYMS.has(value)) continue;
        matches.push({ term: value, index: m.index, length: value.length });
    }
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

function getHeadlineElement(container) {
    const firstP = container.querySelector('p');
    if (firstP && firstP.querySelector('strong, b')) return firstP;
    return null;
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
        const span = doc.createElement('span');
        span.className = 'term-link';
        span.setAttribute('role', 'button');
        span.setAttribute('tabindex', '0');
        span.setAttribute('data-term', term);
        span.textContent = term;
        frag.appendChild(span);
        lastIndex = index + length;
    }
    if (lastIndex < text.length) {
        frag.appendChild(doc.createTextNode(text.slice(lastIndex)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
}

function annotateClickableTerms(container, { isStreaming = false } = {}) {
    if (!container || !container.ownerDocument) return;
    const doc = container.ownerDocument;
    const headlineEl = getHeadlineElement(container);

    // Collect text nodes first so DOM mutation doesn't interfere with traversal.
    const textNodes = [];
    const walk = node => {
        if (node.nodeType === 3) {
            if (node.nodeValue && node.nodeValue.trim() && !shouldSkipNode(node, headlineEl)) {
                textNodes.push(node);
            }
            return;
        }
        if (node.nodeType === 1 && !shouldSkipNode(node, headlineEl)) {
            for (const child of node.childNodes) walk(child);
        }
    };
    walk(container);

    // During streaming, skip the very last text node to avoid flicker on an unfinished trailing word.
    const limit = isStreaming && textNodes.length > 1 ? textNodes.length - 1 : textNodes.length;
    for (let i = 0; i < limit; i++) {
        wrapTextNode(doc, textNodes[i]);
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CURATED_TERMS, findTermMatches, annotateClickableTerms };
}
if (typeof window !== 'undefined') {
    window.DiscussantClickableTerms = { CURATED_TERMS, findTermMatches, annotateClickableTerms };
}
