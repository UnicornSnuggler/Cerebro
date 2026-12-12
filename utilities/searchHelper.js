const Fuse = require('fuse.js');
const { ALL, OFFICIAL, FILTERS } = require('../constants');
const { StripTraitBrackets } = require('./stringHelper');

const CARD_FUSE_OPTIONS = {
    includeScore: true,
    ignoreLocation: true,
    fieldNormWeight: 0.2,
    threshold: 0.45,
    keys: [
        'convertedName',
        'tokenizedName',
        'strippedName',
        'convertedSubname',
        'tokenizedSubname',
        'strippedSubname',
    ],
};

const RULE_FUSE_OPTIONS = {
    includeScore: true,
    ignoreLocation: true,
    fieldNormWeight: 0.2,
    threshold: 0.45,
    keys: [
        'convertedTitle',
        'tokenizedTitle',
        'strippedTitle',
    ],
};

function stripDiacritics(value) {
    return (value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const safeRegex = exports.SafeRegex = function(pattern, flags = 'i') {
    try {
        return new RegExp(pattern, flags);
    }
    catch {
        return new RegExp(escapeRegex(pattern), flags);
    }
};

function tokenizeWords(value) {
    if (!value) return [];
    return value.split(/[^a-z0-9]+/i).filter(Boolean);
}

function matchesAllTokens(tokenSet, queryTokens) {
    if (queryTokens.length === 0) return false;
    return queryTokens.every(token => tokenSet.has(token));
}

function buildWildcardRegex(query) {
    const escaped = query.split('*').map(escapeRegex).join('.*');
    return safeRegex(escaped, 'i');
}

function compareById(a, b) {
    return (a.Id ?? '').localeCompare(b.Id ?? '');
}

function matchesOrigin(entity, origin) {
    if (!origin || origin === ALL) return true;
    return entity.Official === (origin === OFFICIAL);
}

/**
 * Computes normalized search fields mirroring RavenDB's `allcards` static index.
 */
const IndexCard = exports.IndexCard = function(card) {
    const convertedName = stripDiacritics(card.Name);
    const tokenizedName = convertedName.replace(/[^a-z0-9 -]/gmi, '').replace(/[-]/gmi, ' ');
    const strippedName = convertedName.replace(/[^a-z0-9]/gmi, '');

    const convertedSubname = card.Subname ? stripDiacritics(card.Subname) : null;
    const tokenizedSubname = convertedSubname ? convertedSubname.replace(/[^a-z0-9 -]/gmi, '').replace(/[-]/gmi, ' ') : null;
    const strippedSubname = convertedSubname ? convertedSubname.replace(/[^a-z0-9]/gmi, '') : null;

    const printings = card.Printings ?? [];
    const artificialIds = printings.map(p => (p.ArtificialId ?? '').toLowerCase()).filter(Boolean);
    const packIds = new Set(printings.map(p => p.PackId).filter(Boolean));
    const setIds = new Set(printings.map(p => p.SetId).filter(Boolean));
    const packIdsLower = new Set(Array.from(packIds, id => id.toLowerCase()));
    const setIdsLower = new Set(Array.from(setIds, id => id.toLowerCase()));
    const traitsNormalized = (card.Traits ?? []).map(t => (t ?? '').toLowerCase().replace(/[^a-z0-9]/gmi, ''));
    const searchableRules = StripTraitBrackets(card.Rules);
    const searchableSpecial = StripTraitBrackets(card.Special);

    return {
        card,
        convertedName,
        tokenizedName,
        strippedName,
        convertedSubname,
        tokenizedSubname,
        strippedSubname,
        artificialIds,
        packIds,
        setIds,
        packIdsLower,
        setIdsLower,
        traitsNormalized,
        searchableRules,
        searchableSpecial,
        tokenSets: {
            artificialIds: new Set(artificialIds),
            name: new Set(tokenizeWords(convertedName)),
            tokenizedName: new Set(tokenizeWords(tokenizedName)),
            strippedName: new Set(tokenizeWords(strippedName)),
            subname: new Set(tokenizeWords(convertedSubname)),
            tokenizedSubname: new Set(tokenizeWords(tokenizedSubname)),
            strippedSubname: new Set(tokenizeWords(strippedSubname)),
        },
    };
};

/**
 * Computes normalized search fields mirroring RavenDB's `allrules` static index.
 */
const IndexRule = exports.IndexRule = function(rule) {
    const convertedTitle = stripDiacritics(rule.Title);
    const tokenizedTitle = convertedTitle.replace(/[^a-z0-9 {}-]/gmi, '').replace(/[-]/gmi, ' ');
    const strippedTitle = convertedTitle.replace(/[^a-z0-9{}]/gmi, '');

    const rawTerms = Array.isArray(rule.Terms) ? rule.Terms : [rule.Terms ?? ''];
    const termsNormalized = rawTerms.map(t => stripDiacritics(t)).filter(Boolean);
    const termsTokens = new Set();

    for (const term of termsNormalized) {
        for (const token of term.split(/[\s,]+/).filter(Boolean)) {
            termsTokens.add(token);
        }
        for (const token of tokenizeWords(term)) {
            termsTokens.add(token);
        }
    }

    return {
        rule,
        convertedTitle,
        tokenizedTitle,
        strippedTitle,
        termsNormalized,
        termsTokens,
    };
};

exports.CreateCardFuse = function(indexedCards) {
    return new Fuse(indexedCards, CARD_FUSE_OPTIONS);
};

exports.CreateRuleFuse = function(indexedRules) {
    return new Fuse(indexedRules, RULE_FUSE_OPTIONS);
};

/**
 * Executes Cerebro's 3-pass card name search (exact/tokenized -> regex/wildcard -> fuzzy) in memory.
 */
exports.SearchCardsByName = function(indexedCards, cardFuse, terms, origin = ALL) {
    const lowered = (terms ?? '').toLowerCase();
    const wildcard = lowered.includes('*');

    const convertedQuery = stripDiacritics(lowered);
    const tokenizedQuery = convertedQuery.replace(/[^a-z0-9 -]/gmi, '').replace(/[-]/gmi, ' ');
    const strippedQuery = convertedQuery.replace(/[^a-z0-9]/gmi, '');

    const pool = indexedCards.filter(entry => matchesOrigin(entry.card, origin));
    let matched = [];

    // Pass 1: Whole-token AND match across indexed name/subname/artificialId fields
    if (!wildcard) {
        const convertedTokens = tokenizeWords(convertedQuery);
        const tokenizedTokens = tokenizeWords(tokenizedQuery);
        const strippedTokens = tokenizeWords(strippedQuery);

        matched = pool.filter(entry =>
            entry.tokenSets.artificialIds.has(convertedQuery) ||
            matchesAllTokens(entry.tokenSets.artificialIds, convertedTokens) ||
            matchesAllTokens(entry.tokenSets.name, convertedTokens) ||
            matchesAllTokens(entry.tokenSets.tokenizedName, tokenizedTokens) ||
            matchesAllTokens(entry.tokenSets.strippedName, strippedTokens) ||
            matchesAllTokens(entry.tokenSets.subname, convertedTokens) ||
            matchesAllTokens(entry.tokenSets.tokenizedSubname, tokenizedTokens) ||
            matchesAllTokens(entry.tokenSets.strippedSubname, strippedTokens)
        );
    }

    // Pass 2: Regex / substring / wildcard match
    if (matched.length === 0) {
        const tokenizedRegex = wildcard ? buildWildcardRegex(convertedQuery.replace(/[^a-z0-9 *-]/gmi, '').replace(/[-]/gmi, ' ')) : safeRegex(tokenizedQuery);
        const strippedRegex = wildcard ? buildWildcardRegex(convertedQuery.replace(/[^a-z0-9*]/gmi, '')) : safeRegex(strippedQuery);

        matched = pool.filter(entry =>
            (tokenizedQuery && tokenizedRegex.test(entry.tokenizedName)) ||
            (strippedQuery && strippedRegex.test(entry.strippedName)) ||
            (entry.tokenizedSubname && tokenizedQuery && tokenizedRegex.test(entry.tokenizedSubname)) ||
            (entry.strippedSubname && strippedQuery && strippedRegex.test(entry.strippedSubname))
        );
    }

    // Pass 3: Fuzzy match via Fuse.js
    if (matched.length === 0 && cardFuse) {
        const candidates = new Map();
        const queries = [convertedQuery, tokenizedQuery, strippedQuery].filter(Boolean);

        for (const q of queries) {
            for (const hit of cardFuse.search(q)) {
                if (!matchesOrigin(hit.item.card, origin)) continue;
                const existing = candidates.get(hit.item.card.Id);
                if (!existing || hit.score < existing.score) {
                    candidates.set(hit.item.card.Id, hit);
                }
            }
        }

        if (candidates.size > 0) {
            const hits = Array.from(candidates.values()).sort((a, b) => a.score - b.score);
            const bestScore = hits[0].score;
            const cutoff = Math.min(CARD_FUSE_OPTIONS.threshold, bestScore + 0.12);
            matched = hits.filter(h => h.score <= cutoff).map(h => h.item);
        }
    }

    if (matched.length === 0) return [];

    const results = matched.map(entry => entry.card).sort(compareById);

    const exactMatches = results.filter(card =>
        card.Name.toLowerCase() === lowered ||
        (card.Subname != null && card.Subname.toLowerCase() === lowered) ||
        (card.Id ?? '').toLowerCase() === lowered
    );

    return exactMatches.length > 0 && !wildcard ? exactMatches : results;
};

/**
 * Executes Cerebro's 3-pass rule lookup (Terms token match -> Title regex -> fuzzy) in memory.
 */
exports.SearchRulesByTerm = function(indexedRules, ruleFuse, terms, origin = ALL) {
    const convertedQuery = (terms ?? '').normalize('NFD').replace(/[^a-z0-9 {}-]/gmi, '').toLowerCase();
    const tokenizedQuery = convertedQuery.replace(/[^a-z0-9 {}-]/gmi, '').replace(/[-]/gmi, ' ');
    const strippedQuery = convertedQuery.replace(/[^a-z0-9]/gmi, '');

    const pool = indexedRules.filter(entry => matchesOrigin(entry.rule, origin));
    const queryTokens = tokenizeWords(convertedQuery);

    // Pass 1: Terms AND match
    let matched = pool.filter(entry =>
        entry.termsNormalized.some(t => t === convertedQuery.trim()) ||
        matchesAllTokens(entry.termsTokens, queryTokens)
    );

    // Pass 2: Regex / substring match on Title variants
    if (matched.length === 0) {
        const convertedRegex = safeRegex(convertedQuery);
        const tokenizedRegex = safeRegex(tokenizedQuery);
        const strippedRegex = safeRegex(strippedQuery);

        matched = pool.filter(entry =>
            (convertedQuery && convertedRegex.test(entry.convertedTitle)) ||
            (tokenizedQuery && tokenizedRegex.test(entry.tokenizedTitle)) ||
            (strippedQuery && strippedRegex.test(entry.strippedTitle))
        );
    }

    // Pass 3: Fuzzy match via Fuse.js
    if (matched.length === 0 && ruleFuse) {
        const candidates = new Map();
        const queries = [convertedQuery, tokenizedQuery, strippedQuery].filter(Boolean);

        for (const q of queries) {
            for (const hit of ruleFuse.search(q)) {
                if (!matchesOrigin(hit.item.rule, origin)) continue;
                const existing = candidates.get(hit.item.rule.Id);
                if (!existing || hit.score < existing.score) {
                    candidates.set(hit.item.rule.Id, hit);
                }
            }
        }

        if (candidates.size > 0) {
            const hits = Array.from(candidates.values()).sort((a, b) => a.score - b.score);
            const bestScore = hits[0].score;
            const cutoff = Math.min(RULE_FUSE_OPTIONS.threshold, bestScore + 0.12);
            matched = hits.filter(h => h.score <= cutoff).map(h => h.item);
        }
    }

    if (matched.length === 0) return null;

    return matched.map(entry => entry.rule).sort(compareById);
};

exports.MatchesCardText = function(card, text) {
    if (!text) return true;
    const target = text.toLowerCase();
    return Boolean(
        (card.Rules && (card.Rules.toLowerCase().includes(target) || StripTraitBrackets(card.Rules).toLowerCase().includes(target))) ||
        (card.Special && (card.Special.toLowerCase().includes(target) || StripTraitBrackets(card.Special).toLowerCase().includes(target)))
    );
};

/**
 * Evaluates structured `/card` and `GET /cards` filters against cached indexed cards.
 */
exports.FilterCards = function(
    indexedCards,
    { origin = ALL, author, boost, classification, cost, excludeCampaign, incomplete, pack, resource, set, text, traits, type },
    campaignSetIds = []
) {
    const authorRegex = author ? safeRegex(author) : null;
    const boostRegex = boost ? safeRegex(boost) : null;
    const costRegex = cost ? safeRegex(cost) : null;
    const classificationRegex = classification && !['aspect', 'player'].includes(classification) ? safeRegex(classification) : null;
    const resourceRegex = resource && resource !== 'none' ? safeRegex(resource) : null;
    const textRegex = text ? new RegExp(escapeRegex(text), 'i') : null;
    const traitRegexes = traits ? traits.map(t => new RegExp(escapeRegex(t), 'i')) : null;
    const typeRegex = type ? safeRegex(type) : null;
    const campaignSetLookup = new Set(campaignSetIds);

    const results = [];

    for (const entry of indexedCards) {
        const card = entry.card;

        if (!matchesOrigin(card, origin)) continue;

        if (classification) {
            const cls = card.Classification ?? '';
            if (classification === 'aspect' && (/encounter/i.test(cls) || /hero/i.test(cls))) continue;
            if (classification === 'player' && /encounter/i.test(cls)) continue;
            if (classificationRegex && !classificationRegex.test(cls)) continue;
        }

        if (authorRegex && (!card.AuthorId || !authorRegex.test(card.AuthorId))) continue;
        if (boostRegex && (!card.Boost || !boostRegex.test(String(card.Boost)))) continue;
        if (costRegex && (card.Cost == null || !costRegex.test(String(card.Cost)))) continue;

        if (incomplete !== null && incomplete !== undefined && incomplete !== false) {
            const expected = typeof incomplete === 'string' ? incomplete.toLowerCase() === 'true' : Boolean(incomplete);
            if (Boolean(card.Incomplete) !== expected) continue;
        }

        if (pack && !pack.some(packId => entry.packIds.has(packId))) continue;

        if (resource) {
            if (resource === 'none' && card.Resource) continue;
            if (resourceRegex && (!card.Resource || !resourceRegex.test(card.Resource))) continue;
        }

        if (set && !set.some(setId => entry.setIds.has(setId))) continue;

        if (textRegex) {
            const matchesText =
                (card.Rules && textRegex.test(card.Rules)) ||
                (entry.searchableRules && textRegex.test(entry.searchableRules)) ||
                (card.Special && textRegex.test(card.Special)) ||
                (entry.searchableSpecial && textRegex.test(entry.searchableSpecial));
            if (!matchesText) continue;
        }

        if (traitRegexes) {
            const rawTraits = card.Traits ?? [];
            const allMatch = traitRegexes.every(rx =>
                entry.traitsNormalized.some(t => rx.test(t)) ||
                rawTraits.some(t => rx.test(t))
            );
            if (!allMatch) continue;
        }

        if (typeRegex && (!card.Type || !typeRegex.test(card.Type))) continue;

        if (excludeCampaign && campaignSetLookup.size > 0) {
            const inCampaign = (card.Printings ?? []).some(p => campaignSetLookup.has(p.SetId));
            if (inCampaign) continue;
        }

        results.push(card);
    }

    return results.sort(compareById);
};

function buildAqlPredicate(property, formattedQuery) {
    if (property === 'PackIds') {
        const target = formattedQuery.toLowerCase();
        return (entry) => entry.packIdsLower.has(target);
    }

    if (property === 'SetIds') {
        const target = formattedQuery.toLowerCase();
        return (entry) => entry.setIdsLower.has(target);
    }

    const regex = safeRegex(formattedQuery, 'i');

    if (property === 'id()') {
        return (entry) => regex.test(entry.card.Id ?? '');
    }

    if (property === 'Traits') {
        return (entry) =>
            entry.traitsNormalized.some(t => regex.test(t)) ||
            (entry.card.Traits ?? []).some(t => regex.test(t));
    }

    if (property === 'Name') {
        return (entry) => regex.test(entry.card.Name ?? '') || regex.test(entry.convertedName);
    }

    if (property === 'Subname') {
        return (entry) =>
            (entry.card.Subname != null && regex.test(entry.card.Subname)) ||
            (entry.convertedSubname != null && regex.test(entry.convertedSubname));
    }

    if (property === 'Rules') {
        return (entry) =>
            (entry.card.Rules != null && regex.test(entry.card.Rules)) ||
            (entry.searchableRules.length > 0 && regex.test(entry.searchableRules));
    }

    if (property === 'Special') {
        return (entry) =>
            (entry.card.Special != null && regex.test(entry.card.Special)) ||
            (entry.searchableSpecial.length > 0 && regex.test(entry.searchableSpecial));
    }

    return (entry) => {
        const value = entry.card[property];
        if (value === undefined || value === null) return false;
        if (Array.isArray(value)) return value.some(item => regex.test(String(item)));
        return regex.test(String(value));
    };
}

/**
 * Parses and evaluates validated `/query` AQL strings against cached indexed cards.
 */
exports.EvaluateAdvancedQueryLanguage = function(indexedCards, input) {
    const predicates = {};

    const tokenized = input.toLowerCase().replaceAll(/(?<property>[a-z]+?):((?<!(?<!\\)\\)\"(?<query>.*?)(?<!(?<!\\)\\)\")/gmi, (match, property, query) => {
        const key = `{${Object.keys(predicates).length}}`;
        const convertedProperty = FILTERS.find(x => x.verbose === property || x.shorthand === property);
        const formattedQuery = query.replaceAll(/(?<!(?<!\\)\\)\"/gmi, '');

        predicates[key] = buildAqlPredicate(convertedProperty.property, formattedQuery);
        return key;
    });

    let cursor = 0;

    function parseOr() {
        let node = parseAnd();
        while (cursor < tokenized.length && tokenized[cursor] === '|') {
            cursor++;
            const right = parseAnd();
            const left = node;
            node = (entry) => left(entry) || right(entry);
        }
        return node;
    }

    function parseAnd() {
        let node = parseUnary();
        while (cursor < tokenized.length && tokenized[cursor] === '&') {
            cursor++;
            const right = parseUnary();
            const left = node;
            node = (entry) => left(entry) && right(entry);
        }
        return node;
    }

    function parseUnary() {
        if (tokenized[cursor] === '-') {
            cursor++;
            const inner = parseUnary();
            return (entry) => !inner(entry);
        }
        return parsePrimary();
    }

    function parsePrimary() {
        if (tokenized[cursor] === '(') {
            cursor++;
            const inner = parseOr();
            if (tokenized[cursor] === ')') cursor++;
            return inner;
        }

        const end = tokenized.indexOf('}', cursor);
        const key = tokenized.substring(cursor, end + 1);
        cursor = end + 1;
        return predicates[key];
    }

    const evaluator = tokenized.length > 0 ? parseOr() : () => false;

    return indexedCards
        .filter(evaluator)
        .map(entry => entry.card)
        .sort(compareById);
};
