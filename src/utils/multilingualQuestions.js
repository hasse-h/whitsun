// Questions, requests, objections and small talk in the languages Whitsun hears most besides English: Swedish, Danish and
// Norwegian, Finnish, German, Polish, French and Spanish. A question mark is enough in any language; these patterns are for
// speech that the recogniser wrote without one. English has its own rules in discussionMemory.js.
//
// A starter that is also an English word ("was", "co", "comment", "var") counts only together with a word of its own language.

const START = '^[\\s"\'«„“”¿¡(-]*';
const END = "(?![\\p{L}\\p{M}\\p{N}'-])"; // \b knows ASCII letters only
const anyOf = (list, before = START, after = END) => new RegExp(`${before}(?:${list.join('|')})${after}`, 'iu');

const STARTERS = [
    // Swedish
    'vad(?! (?:bra|kul|roligt|trevligt|skönt|synd))|vem|vilken|vilket|vilka|varför|hur|varifrån',
    'var (?:är|ligger|finns|kan|ska|har|bor|sitter|kommer|går|hittar|jobbar|står)',
    'när (?:är|kan|ska|skulle|har|får|börjar|kommer|behöver|vill|måste|tror|blir|tar|går|levererar|planerar|släpper)',
    '(?:kan|kunde|skulle|vill|har|hade|är|får|ska|måste|behöver|tror|tycker|menar|finns|går|använder|vet) (?:ni|du|vi|man|det|den|de|han|hon|er|din|ditt|era|någon|något)',
    'berätta|förklara|beskriv|(?:ge|visa) (?:mig|oss)|jag undrar|(?:jag|vi) (?:skulle vilja|vill gärna) (?:veta|höra|förstå)',
    // Danish and Norwegian
    'hvad|hva|hvem|hvor|hvorfor|hvordan|hvornår|når (?:kan|skal|vil|har|er|kommer|leverer|starter|begynner|trenger)|hvilken|hvilket|hvilke',
    '(?:kan|kunne|vil|ville|har|er|skal|må|tror|synes|bruger|bruker) (?:I|dere|du|vi|man|det|den|de)',
    'fortæl|fortell|forklar|beskriv',
    // Finnish: question words, and verbs with the question ending -ko/-kö ("voitteko", "pystyykö")
    'mitä|mikä|mitkä|mihin|missä|mistä|miksi|miten|milloin|minkä|minne|millainen|millaisia|millä|kuka|ketkä|kuinka|paljonko|montako|kumpi|kumman',
    '\\p{L}+(?:tte|t|mme|vat|ivat|isi|aa|ee|ii|uu|oi|ui|aan)ko(?:han|s)?|\\p{L}{2,}kö(?:hän|s)?|(?:voi|oli|sai|tuli|on|voin|voisin|saan|saisin|olen|olin|olisin|tiedän|haluan|haluaisin|tarvitsen|pystyn|ehdin|tulen|kuulun|osaan|löydän|otan|annan)ko(?:han|s)?',
    'kerro|kertokaa|selitä|selittäkää|kuvaile|kuvailkaa|haluaisin (?:kuulla|tietää|ymmärtää)',
    // German
    'wer|wie(?! (?:gesagt|besprochen|vereinbart|erwähnt|angekündigt|immer|üblich))|wo|wann|warum|wieso|weshalb|wohin|woher|womit|wofür|wozu|worum|wodurch|welche[rsnm]?|inwiefern|inwieweit',
    'was (?:ist|sind|war|waren|hat|haben|halten|kostet|kosten|macht|machen|meinen|meinst|denken|denkst|würde|würden|passiert|bedeutet|wäre|für|genau|kann|können|muss|müssen|soll|sollen|sollte|sollten|gibt|spricht|braucht|brauchen|bietet|bieten|unterscheidet)',
    '(?:können|könnten|könntest|kannst|kann|haben|hätten|habt|hast|sind|seid|bist|ist|würden|würdest|wollen|willst|möchten|möchtest|dürfen|darf|soll|sollen|sollten|müssen|muss|gibt|wäre|wären|wissen|kennen|nutzen|verwenden|arbeiten|sehen) (?:sie|du|ihr|wir|ich|es|man|das|die|der|er|ein|eine|ihre?|deine?|eure?)',
    '(?:erzählen|erklären|beschreiben|sagen|zeigen|geben) sie|erzähl|erklär|beschreib|sag mal|ich (?:würde|möchte) gerne? (?:wissen|hören|verstehen)|mich (?:würde interessieren|interessiert)',
    // Polish
    'kto|kogo|komu|gdzie|kiedy|dlaczego|czemu|jaki|jaka|jakie|jakich|jakim|który|która|które|których|ile|czy|skąd|dokąd',
    'jak(?! (?:mówi|wspom|wiadomo|już))|po co|na czym|z czym|o co|od kiedy|do kiedy|za ile|w jaki sposób',
    'co (?:to|jest|pan|pani|państwo|się|by|było|będzie|macie|masz|oznacza|dalej|jeszcze|dokładnie|konkretnie|najbardziej|sądzi\\p{L}*|myśli\\p{L}*|robi\\p{L}*|może\\p{L}*|proponuj\\p{L}*)',
    'proszę (?:powiedzieć|opowiedzieć|wyjaśnić|opisać)|opowiedz(?:cie)?|powiedz(?:cie)?|wyjaśnij(?:cie)?|opisz(?:cie)?|chciał(?:a)?bym (?:wiedzieć|usłyszeć|zrozumieć)|(?:mógłby|mogłaby|może) (?:pan|pani)|(?:możesz|możecie) \\p{L}+',
    // French
    'quoi|qui|que|où|quand (?:est-ce|pouvez(?:-vous)?|pouvons(?:-nous)?|livrez(?:-vous)?|commence|sort|sera|allez(?:-vous)?|avez(?:-vous)?)|pourquoi|combien|quel|quelle|quels|quelles|lequel|laquelle|est-ce(?: que)?|qu.est-ce(?: que| qui)?',
    'quand (?:est-ce|est|pouvez|allez|sera|serez|avez|prévoyez|pensez|commence|commencez)',
    'comment (?:vous|tu|nous|ça|cela|est|sont|se|fait|faites|allez|avez|pouvez|peut|gérez|fonctionne|voyez|marche|pensez|comptez|évaluez|expliquez|votre|vos)',
    '(?:pouvez|pourriez|avez|êtes|savez|voulez|seriez|auriez|pensez|utilisez|connaissez|faites|allez)[- ]vous|(?:peux|pourrais|as|es|sais|veux|penses)-tu|(?:peut|doit|pourrait)-on',
    '(?:expliquez|parlez|racontez|décrivez|dites|donnez|montrez|présentez|explique|raconte|décris|dis)(?:[- ](?:moi|nous))?|(?:je|nous) (?:voudrais|voudrions|aimerais|aimerions) (?:savoir|comprendre|entendre|connaître)',
    // Spanish: the accents tell "qué" (what) from "que" (that)
    '(?:a |de |con |por |para |en )?(?:qué|quién|quiénes|cuál|cuáles)|cuándo|dónde|cómo|cuánto|cuánta|cuántos|cuántas',
    '(?:me |nos )?(?:puede|puedes|podría|podrías|pueden|podrían|tiene|tienen|tienes) (?:usted|ustedes|tú|explicar\\p{L}*|contar\\p{L}*|decir\\p{L}*|describir\\p{L}*|hablar\\p{L}*|dar\\p{L}*|mostrar\\p{L}*)',
    'explíca(?:me|nos)|explíque(?:me|nos)|cuénta(?:me|nos)|cuénte(?:me|nos)|hábla(?:me|nos)|háble(?:me|nos)|dígame|díganos|dime (?:por favor|si|qué|cómo|cuándo|cuál|cuánto|cuánta|cuántos|cuántas|dónde|quién|quiénes|más|sobre|algo)|describa|me gustaría (?:saber|entender|escuchar|conocer)',
];
const ASK = anyOf(STARTERS);

// What comes before the question: "Okej, hur ...", "Kiitos, mitä ...", "Also gut, was ...", "Anna, kan du ...".
const LEAD = anyOf(
    [
        'så|och|men|okej|okay|ok|jo|ja|jaha|alltså|då|hej|hejsan|tack|bra|først|først og fremst|og',
        'no|niin|joo|mutta|eli|entä|sitten|hei|moi|kiitos|hyvä',
        'also|und|aber|gut|na|dann|hallo|danke|genau|so',
        'więc|a|i|ale|dobrze|to|cześć|dziękuję|dzięki',
        'alors|et|mais|bon|donc|bonjour|merci|d.accord',
        'pues|entonces|y|pero|bueno|vale|hola|gracias|mira',
    ],
    START,
    "(?![\\p{L}\\p{M}\\p{N}'-])[\\s,.!–-]*"
);
const NAME = /^\p{Lu}\p{L}+,\s+/u;

// German, Finnish and Polish put a comma before every subordinate clause ("Ich weiß, wie das geht"), so only the beginning
// of a sentence counts here, not the beginning of each clause.
function asksInOtherLanguage(text) {
    return String(text || '')
        .normalize('NFC')
        .split(/(?<=[.!?;])\s+/)
        .some(sentence => {
            let rest = sentence.trim();
            if (rest.startsWith('¿')) return true;
            for (let i = 0; i < 4; i++) {
                if (ASK.test(rest)) return true;
                const next = rest.replace(LEAD, '').replace(NAME, '');
                if (next === rest) return false;
                rest = next;
            }
            return false;
        });
}

// Objections and doubts: the other party wants a reaction although nothing is asked.
const OBJECTION = anyOf(
    [
        'inte säker på|håller inte med|inte övertygad|orolig för|oroar (?:mig|oss)|tveksam till|ikke sikker på|ikke enig|ikke overbevist|bekymret for',
        'en ole varma|emme ole varmoja|eri mieltä|en ole vakuuttunut|huolissa(?:ni|mme|an)|huolestuttaa|epäilen',
        'nicht (?:ganz )?sicher|nicht überzeugt|nicht einverstanden|bedenken|sorge(?:n)? (?:macht|machen)|zu teuer',
        'nie jestem pew(?:ien|na)|nie zgadzam się|nie jestem przekonan[ya]|obawiam się|martwi (?:mnie|nas)|wątpię',
        'pas (?:sûre?|convaincue?|d.accord)|inquièt?e?t?|inquiet|je doute',
        'no estoy (?:segur[oa]|convencid[oa]|de acuerdo)|me preocupa|nos preocupa|lo dudo',
    ],
    '(?<![\\p{L}\\p{M}])'
);
const objectsInOtherLanguage = text => OBJECTION.test(String(text || '').normalize('NFC'));

// Greetings, thanks and checks of the call. Each must match the whole clause, as in the English rules.
const SOCIAL = anyOf(
    [
        '(?:hej|hejsan|hallå|god (?:morgon|kväll|dag|morgen|aften)|hei|moi|terve|hyvää (?:huomenta|päivää|iltaa)|hallo|guten (?:tag|morgen|abend)|grüß gott|cześć|dzień dobry|dobry wieczór|bonjour|bonsoir|salut|hola|buen(?:os|as) (?:días|tardes|noches))(?: \\p{L}+){0,2}',
        '(?:tack|tusen tack|tack så mycket|tak|takk|kiitos|kiitoksia|kiitos paljon|danke|danke schön|vielen dank|dziękuję|dzięki|merci|merci beaucoup|gracias|muchas gracias)',
        '(?:hej då|vi hörs|ha det|näkemiin|kuulemiin|hei hei|auf wiedersehen|tschüss|do widzenia|na razie|au revoir|à bientôt|adiós|hasta luego)',
        '(?:okej|visst|just det|bra|joo|niin|selvä|kyllä|aivan|genau|alles klar|verstehe|dobrze|jasne|rozumiem|d.accord|bien sûr|vale|claro|de acuerdo)',
        '(?:hör (?:ni|du) mig|kan (?:ni|du) höra mig|hur (?:mår|är det med) (?:ni|du|dig|er)|hur är läget)(?: (?:nu|bra|idag))?',
        '(?:kuuletteko|kuuletko|kuuluuko|kuulutteko)(?: (?:te|minua|minut|minä|ääneni|nyt|hyvin))*|mitä kuuluu|miten menee',
        '(?:hören sie|hört ihr|hörst du|können sie|könnt ihr|kannst du) mich(?: (?:gut|jetzt|hören))*|wie geht(?: es|.s)(?: (?:ihnen|dir|euch))?(?: heute)?',
        '(?:czy )?(?:mnie )?(?:słychać|słyszycie|słyszysz|słyszą państwo)(?: mnie)?(?: dobrze)?|jak się (?:masz|macie|pan ma|pani ma)|co słychać',
        '(?:vous|tu) m.entend(?:ez|s)(?: bien)?|(?:comment )?(?:ça va|allez-vous|vas-tu)(?: bien)?',
        '(?:me )?(?:oyen|oyes|escuchan|escuchas)(?: bien)?|cómo (?:está|estás|están)(?: usted(?:es)?)?|qué tal',
    ],
    START,
    '[\\s.!?,]*$'
);
const GREETING_LEAD =
    /^[\s"'«„“”¿¡(-]*(?:hej|hejsan|hallå|god (?:morgon|kväll|dag|morgen|aften)|hei|moi|terve|hyvää (?:huomenta|päivää|iltaa)|hallo|guten (?:tag|morgen|abend)|grüß gott|cześć|dzień dobry|dobry wieczór|bonjour|bonsoir|salut|hola|buen(?:os|as) (?:días|tardes|noches))[\s,!:]+(.+)$/iu;

// H3: a greeting followed by a question ("Hej vad kostar?", "Hei paljonko maksaa?", "Hola cuánto cuesta?") is never small talk.
const NAME_ONLY_TAIL = /^\p{Lu}\p{L}+[\s.!?]*$/u;

const isSmallTalkInOtherLanguage = clause => {
    const norm = String(clause || '')
        .normalize('NFC')
        .trim();
    if (!norm) return false;
    const gm = norm.match(GREETING_LEAD);
    if (gm) {
        const tail = gm[1].trim();
        if (SOCIAL.test(tail)) return true;
        if (asksInOtherLanguage(tail)) return false;
        if (NAME_ONLY_TAIL.test(tail)) return true;
        if (tail.includes('?')) return false;
    }
    return SOCIAL.test(norm);
};

module.exports = { asksInOtherLanguage, objectsInOtherLanguage, isSmallTalkInOtherLanguage };
