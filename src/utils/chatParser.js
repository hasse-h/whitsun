const DEFAULT_SELF_NAMES = ['you', 'me', 'hasse', 'hasse hallström'];

// "23:55", "11:55 PM" and the Nordic "23.55".
const CLOCK = '(?:[01]?\\d|2[0-3])[:.][0-5]\\d(?:\\s?[AP]\\.?M\\.?)?';
const TIME_ONLY_RE = new RegExp(`^((?:(?:today|yesterday)\\s+)?${CLOCK})$`, 'i');
const SENDER_TIME_RE = new RegExp(`^(.+?)\\s*[•·|]\\s*((?:(?:today|yesterday)\\s+)?${CLOCK})$`, 'i');
// OCR often reads the sender and the time as one line. Every word must look like a name, so "Meet at 10:30" stays a message.
const OCR_SENDER_TIME_RE = new RegExp(
    `^(\\p{Lu}[\\p{L}\\p{M}.'’-]*(?:\\s+[\\p{Lu}(][\\p{L}\\p{M}.'’()-]*){0,3})\\s+(${CLOCK.replace('[AP]', '[APap]').replace('?M', '?[Mm]')})$`,
    'u'
);
// A message does not name its sender; a name may end in an initial or "Jr.", but not like a sentence.
const NAME_WITH_DOT_RE = /\s(?:\p{L}|Jr|Sr)\.$/u;
const COLON_MSG_RE = /^([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 .'-]{0,40}):\s+(.+)$/;

// Labels of the chat panel itself. They sit next to messages in the accessibility tree and are never messages.
const PANEL_TEXT_RE =
    /^(?:in-call messages|chat messages|meeting chat|chat|chatt|keskustelu|meddelanden i samtalet|meddelanden under samtalet|chattmeddelanden|möteschatt|puhelun viestit|chat-viestit|kokouschat|send (?:a )?message(?: to everyone)?|skicka ett meddelande(?: till alla)?|lähetä viesti(?: kaikille)?|type a (?:new )?message|skriv ett meddelande|kirjoita viesti|let (?:participants|everyone) send messages|(?:continuous chat is|messages can only be seen|messages won't be saved|you can pin a message|unless they're pinned).*)$/i;

const OCR_SYSTEM_NOTICE_RE =
    /^(?:external participants? (?:joined|left)|[\p{L}\p{N} .,'()-]{1,40}\s+(?:joined|left) the (?:meeting|call|chat)\.?|[\p{L}\p{N} .,'()-]{1,40}\s+(?:anslöt(?: till)?|lämnade) (?:mötet|samtalet)\.?|[\p{L}\p{N} .,'()-]{1,40}\s+(?:liittyi|poistui) (?:kokoukseen|puhelusta)\.?|recording (?:started|stopped)|transcription (?:started|stopped)|you(?:'re| are) muted|microphone (?:is )?(?:on|off)|camera (?:is )?(?:on|off)|raise hand|share screen|leave call|end call)$/iu;

const OCR_UI_SENDER_RE =
    /^(?:alla bokmärken|bookmarks?|registrera|sign in|log in|new tab|ny flik|gitlab|github|projects|settings|inställningar|history|downloads|extensions|profiles?|chrome|safari|edge|firefox|external participants?)$/i;

function isValidOcrSender(sender) {
    const s = norm(sender).replace(/^[•·|\s]+|[•·|\s]+$/g, '');
    if (!s || s.length < 2 || s.length > 50) return false;
    if (!/\p{L}/u.test(s)) return false;
    if (/^\d+$/.test(s)) return false;
    if (/https?:\/\/|\.(?:com|org|net|io|se|fi)\b/i.test(s)) return false;
    if (OCR_UI_SENDER_RE.test(s)) return false;
    if (PANEL_TEXT_RE.test(s)) return false;
    return looksLikeSender(s);
}

function isOcrNoise(text) {
    const t = norm(text);
    if (!t) return true;
    // Pure punctuation / symbols (no letters or digits)
    if (!/[\p{L}\p{N}]/u.test(t)) return true;
    if (!t.includes('?') && OCR_SYSTEM_NOTICE_RE.test(t)) return true;
    if (PANEL_TEXT_RE.test(t)) return true;
    return false;
}

function norm(s) {
    return String(s || '')
        .replace(/\s+/g, ' ')
        .trim();
}

function isSelfSender(sender, extraSelfNames = []) {
    const s = norm(sender).toLowerCase();
    if (!s) return false;
    const all = DEFAULT_SELF_NAMES.concat(Array.isArray(extraSelfNames) ? extraSelfNames : []);
    return all.some(name => norm(name).toLowerCase() === s);
}

function normalizeMessage(msg, defaults = {}) {
    const source = norm(msg?.source || defaults.source || '');
    return {
        sender: norm(msg?.sender || defaults.sender || ''),
        text: norm(msg?.text || ''),
        time: norm(msg?.time || defaults.time || ''),
        platform: norm(msg?.platform || defaults.platform || 'meet').toLowerCase(),
        app: norm(msg?.app || defaults.app || ''),
        ...(source ? { source } : {}),
    };
}

// Minutes since midnight for a message time, or null when it is missing, unreadable or from another day.
function parseClockMinutes(time) {
    const m = /^(?:today\s+)?(\d{1,2})[:.](\d{2})(?:\s?([AP])\.?M\.?)?$/i.exec(norm(time));
    if (!m) return null;
    let hours = Number(m[1]);
    if (m[3]) hours = (hours % 12) + (m[3].toUpperCase() === 'P' ? 12 : 0);
    return hours * 60 + Number(m[2]);
}

function looksLikeSender(line) {
    return line.length <= 60 && (!/[?!.]$/.test(line) || NAME_WITH_DOT_RE.test(line));
}

// Turns the text of a chat panel, in reading order, into messages. Text without a sender is page furniture and is dropped.
function parseLines(lines, { platform = 'meet', app = '', ocr = false } = {}) {
    if (!Array.isArray(lines) || lines.length === 0) return [];
    const cleaned = lines.map(l => norm(l)).filter(l => l && !PANEL_TEXT_RE.test(l));
    const results = [];

    let currentSender = '';
    let currentTime = '';
    let ocrLines = [];

    function flushOcr() {
        if (!currentSender || ocrLines.length === 0) {
            ocrLines = [];
            return;
        }
        const merged = norm(ocrLines.join(' '));
        ocrLines = [];
        if (merged && !isOcrNoise(merged)) {
            results.push(
                normalizeMessage(
                    {
                        sender: currentSender,
                        text: merged,
                        time: currentTime,
                        platform,
                        app,
                        source: 'ocr',
                    },
                    { platform, app, source: 'ocr' }
                )
            );
        }
    }

    for (let i = 0; i < cleaned.length; i++) {
        const line = cleaned[i];

        const senderTimeMatch = line.match(SENDER_TIME_RE) || (ocr && line.match(OCR_SENDER_TIME_RE));
        if (senderTimeMatch) {
            const candidateSender = norm(senderTimeMatch[1]);
            if (!ocr || isValidOcrSender(candidateSender)) {
                if (ocr) flushOcr();
                currentSender = candidateSender;
                currentTime = norm(senderTimeMatch[2]);
            } else {
                flushOcr();
                currentSender = '';
                currentTime = '';
            }
            continue;
        }

        const timeMatch = line.match(TIME_ONLY_RE);
        if (timeMatch) {
            currentTime = norm(timeMatch[1]);
            continue;
        }

        // Lookahead: if next line is a timestamp, this line is likely the sender name.
        if (i + 1 < cleaned.length && TIME_ONLY_RE.test(cleaned[i + 1]) && looksLikeSender(line)) {
            if (!ocr || isValidOcrSender(line)) {
                if (ocr) flushOcr();
                currentSender = line;
            } else {
                flushOcr();
                currentSender = '';
                currentTime = '';
            }
            continue;
        }

        if (!ocr) {
            const colonMatch = line.match(COLON_MSG_RE);
            if (colonMatch && !currentSender) {
                results.push(
                    normalizeMessage(
                        {
                            sender: colonMatch[1],
                            text: colonMatch[2],
                            time: currentTime,
                            platform,
                            app,
                        },
                        { platform, app }
                    )
                );
                continue;
            }
        }

        if (!currentSender) continue;
        if (ocr) {
            if (!isOcrNoise(line)) ocrLines.push(line);
        } else {
            results.push(
                normalizeMessage(
                    {
                        sender: currentSender,
                        text: line,
                        time: currentTime,
                        platform,
                        app,
                    },
                    { platform, app }
                )
            );
        }
    }

    if (ocr) flushOcr();

    return results.filter(m => m.text.length > 0);
}

function parseReaderOutput(payload) {
    if (!payload || !Array.isArray(payload.messages)) return [];
    const out = [];
    for (const item of payload.messages) {
        if (!item) continue;
        const defaults = {
            platform: item.platform || 'meet',
            app: item.app || '',
        };
        if (norm(item.text)) {
            out.push(normalizeMessage(item, defaults));
        } else if (Array.isArray(item.lines) && item.lines.length > 0) {
            out.push(...parseLines(item.lines, { ...defaults, ocr: item.source === 'ocr' }));
        }
    }
    return out.filter(m => m.text.length > 0);
}

// Remembers what was already handled. Both maps are bounded: the least recently seen message goes first, and a message
// that is still on screen counts as seen on every poll, so it is never forgotten and answered twice.
function createDeduplicator({ fuzzyWindowMs = 60000, maxEntries = 10000 } = {}) {
    const seenExact = new Map();
    const seenBySenderText = new Map();
    const ocrByLen = new Map(); // tk.length -> Set<fk> for O(1) length-bucketed OCR fuzzy lookup

    function touch(map, key, value) {
        map.delete(key);
        map.set(key, value);
        if (map.size > maxEntries) map.delete(map.keys().next().value);
    }

    // Letters and digits only, so OCR reading a comma differently does not make a new message. Emoji-only text is kept as is.
    function textKey(text) {
        const t = norm(text).toLowerCase();
        return t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || t;
    }

    function senderKey(sender) {
        const s = norm(sender).toLowerCase();
        return s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || s;
    }

    function fuzzyKey(m) {
        return `${senderKey(m.sender)}|${textKey(m.text)}`;
    }

    function exactKey(m) {
        return `${fuzzyKey(m)}|${norm(m.time).toLowerCase()}`;
    }

    function editDistance(a, b, maxDist = 2) {
        if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
        const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
            const curr = [i];
            let rowMin = i;
            for (let j = 1; j <= b.length; j++) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                const val = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
                curr.push(val);
                if (val < rowMin) rowMin = val;
            }
            if (rowMin > maxDist) return maxDist + 1;
            for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
        }
        return prev[b.length];
    }

    function sameOcrMeaning(tkA, tkB) {
        if (tkA.replace(/\D+/g, '') !== tkB.replace(/\D+/g, '')) return false;
        const wordsA = tkA.split(' ');
        const wordsB = tkB.split(' ');
        if (wordsA.length !== wordsB.length) return false;
        for (let i = 0; i < wordsA.length; i++) {
            if (wordsA[i] === wordsB[i]) continue;
            if (wordsA[i].length < 4 || wordsB[i].length < 4) return false;
            if (editDistance(wordsA[i], wordsB[i], 2) > 2) return false;
        }
        return true;
    }

    function isDuplicate(msg, now = Date.now()) {
        const ek = exactKey(msg);
        const fk = fuzzyKey(msg);
        const prev = seenBySenderText.get(fk);
        const isOcr = msg?.source === 'ocr';
        if (seenExact.has(ek)) {
            touch(seenExact, ek, true);
            if (prev !== undefined) touch(seenBySenderText, fk, prev);
            return true;
        }
        if (prev !== undefined && (isOcr || !norm(msg.time) || now - prev < fuzzyWindowMs)) {
            touch(seenBySenderText, fk, prev);
            return true;
        }
        if (isOcr) {
            const tk = textKey(msg.text);
            if (tk.length >= 12) {
                const sk = senderKey(msg.sender);
                for (let len = tk.length - 2; len <= tk.length + 2; len++) {
                    const bucket = ocrByLen.get(len);
                    if (!bucket) continue;
                    for (const existingFk of bucket) {
                        if (!seenBySenderText.has(existingFk)) {
                            bucket.delete(existingFk);
                            continue;
                        }
                        const sep = existingFk.indexOf('|');
                        if (sep === -1) continue;
                        const existingSk = existingFk.slice(0, sep);
                        const existingTk = existingFk.slice(sep + 1);
                        if (
                            editDistance(sk, existingSk, 2) <= 2 &&
                            editDistance(tk, existingTk, 2) <= 2 &&
                            sameOcrMeaning(tk, existingTk)
                        ) {
                            touch(seenBySenderText, existingFk, seenBySenderText.get(existingFk));
                            return true;
                        }
                    }
                }
            }
        }
        return false;
    }

    function markSeen(msg, now = Date.now()) {
        const fk = fuzzyKey(msg);
        touch(seenExact, exactKey(msg), true);
        touch(seenBySenderText, fk, now);
        if (msg?.source === 'ocr') {
            const tk = textKey(msg.text);
            if (tk.length >= 12) {
                let bucket = ocrByLen.get(tk.length);
                if (!bucket) {
                    bucket = new Set();
                    ocrByLen.set(tk.length, bucket);
                }
                bucket.add(fk);
            }
        }
    }

    function seed(messages, now = Date.now()) {
        for (const msg of messages) {
            if (norm(msg?.text)) markSeen(msg, now);
        }
    }

    function filterNew(messages, { selfNames = [], now = Date.now() } = {}) {
        const fresh = [];
        for (const msg of messages) {
            if (!norm(msg?.text)) continue;
            if (isSelfSender(msg.sender, selfNames)) {
                markSeen(msg, now);
                continue;
            }
            if (isDuplicate(msg, now)) continue;
            markSeen(msg, now);
            fresh.push(msg);
        }
        return fresh;
    }

    function clear() {
        seenExact.clear();
        seenBySenderText.clear();
        ocrByLen.clear();
    }

    return {
        isDuplicate,
        markSeen,
        seed,
        filterNew,
        clear,
        size: () => seenExact.size,
    };
}

module.exports = {
    DEFAULT_SELF_NAMES,
    isSelfSender,
    normalizeMessage,
    parseClockMinutes,
    parseLines,
    parseReaderOutput,
    createDeduplicator,
};
