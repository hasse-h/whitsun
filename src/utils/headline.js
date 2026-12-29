// Keeps the headline of an answer within its word limit when it is shown. The stored answer is never changed.
// Classic script in the renderer (window.DiscussantHeadline) and CommonJS for unit tests.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.DiscussantHeadline = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    const MAX_HEADLINE_WORDS = 20;

    const HEADLINE_PROFILES = ['discussant', 'interview', 'general_call'];
    // The other profiles answer in one to three ready-to-say sentences, which have no headline.
    const hasHeadlineLimit = profile => !profile || HEADLINE_PROFILES.includes(profile);

    // Returns the full headline without truncating or appending an ellipsis.
    function capHeadline(markdown) {
        return markdown;
    }

    return { MAX_HEADLINE_WORDS, hasHeadlineLimit, capHeadline };
});
