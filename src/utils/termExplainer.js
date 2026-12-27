const crypto = require('node:crypto');

const MAX_TERM_LENGTH = 120;
const MAX_CONTEXT_LENGTH = 4000;
const DEFAULT_MAX_CACHE = 100;

function normalizeTerm(term) {
    return String(term ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function hashContext(context) {
    return crypto
        .createHash('sha256')
        .update(String(context ?? ''))
        .digest('hex')
        .slice(0, 16);
}

function buildExplainPrompt({ term, context, mode }) {
    const modeLabel = mode === 'general_call' ? 'General Call' : 'Technical Interview';
    return [
        `Explain the technical term "${term}" concisely in plain, direct European/Nordic English (no American corporate idioms).`,
        `Context: the user is in a ${modeLabel} and just saw this answer:`,
        context ? `"""\n${context}\n"""` : '(no extra context)',
        '',
        'Include:',
        '1. **Definition:** one clear sentence.',
        '2. **Formula:** if maths or a score defines it, give the core equation in LaTeX ($...$ or $$...$$); otherwise omit.',
        '3. **Intuition:** 1–2 short sentences on how it works.',
        '4. **Why it matters here:** 1 short sentence tying it to the answer above.',
        'Keep the whole explanation under 140 words.',
    ].join('\n');
}

function createTermExplainer({ generate, maxCacheSize = DEFAULT_MAX_CACHE } = {}) {
    if (typeof generate !== 'function') {
        throw new TypeError('createTermExplainer requires a generate(prompt) function');
    }
    const cache = new Map();

    async function explain({ term, context = '', mode = 'discussant' } = {}) {
        const cleanTerm = String(term ?? '')
            .replace(/["`]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!cleanTerm) throw new Error('Term is required');
        if (cleanTerm.length > MAX_TERM_LENGTH) throw new Error(`Term exceeds ${MAX_TERM_LENGTH} characters`);

        // The answer is untrusted text (it can echo speech): keep it inside its quoted block.
        const cleanContext = String(context ?? '')
            .replace(/"{3,}/g, "''")
            .slice(0, MAX_CONTEXT_LENGTH);
        const key = `${normalizeTerm(cleanTerm)}::${hashContext(cleanContext)}`;

        if (cache.has(key)) {
            const cached = cache.get(key);
            cache.delete(key);
            cache.set(key, cached);
            return { markdown: cached, cached: true };
        }

        const prompt = buildExplainPrompt({ term: cleanTerm, context: cleanContext, mode });
        const result = await generate(prompt);
        const markdown = String(result ?? '').trim();
        if (!markdown) {
            throw new Error('Empty explanation returned');
        }

        if (cache.size >= maxCacheSize) {
            const oldestKey = cache.keys().next().value;
            cache.delete(oldestKey);
        }
        cache.set(key, markdown);
        return { markdown, cached: false };
    }

    return { explain, cache };
}

module.exports = {
    MAX_TERM_LENGTH,
    MAX_CONTEXT_LENGTH,
    normalizeTerm,
    hashContext,
    buildExplainPrompt,
    createTermExplainer,
};
