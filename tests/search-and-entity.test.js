const test = require('node:test');
const assert = require('node:assert/strict');
const { CardEntity } = require('../models/cardEntity');
const { CardDao } = require('../dao/cardDao');
const { PackDao } = require('../dao/packDao');
const { SetDao } = require('../dao/setDao');
const { FormattingDao } = require('../dao/formattingDao');
const { BuildEmbed, EvaluateRules } = require('../utilities/cardHelper');
const {
    IndexCard,
    FilterCards,
    EvaluateAdvancedQueryLanguage,
    MatchesCardText,
} = require('../utilities/searchHelper');
const { SYMBOLS } = require('../constants');

test('CardEntity preserves FormattedRules and FormattedSpecial through JSON serialization', () => {
    const entity = new CardEntity({
        _id: '01001',
        Name: 'Aerial Ace',
        Classification: 'Aggression',
        Type: 'Event',
        Official: true,
        Rules: 'Hero Action: Exhaust an [AERIAL] character.',
        FormattedRules: '**Hero Action**: Exhaust an [AERIAL] character.',
        Special: '{s} Boost: Gain [AERIAL].',
        FormattedSpecial: '{s} **Boost**: Gain [AERIAL].',
        Printings: [{ ArtificialId: '01001', PackId: 'core', PackNumber: '1' }],
    });

    const roundTripped = JSON.parse(JSON.stringify(entity));
    assert.equal(roundTripped.FormattedRules, '**Hero Action**: Exhaust an [AERIAL] character.');
    assert.equal(roundTripped.FormattedSpecial, '{s} **Boost**: Gain [AERIAL].');
    assert.equal(roundTripped.Rules, 'Hero Action: Exhaust an [AERIAL] character.');
    assert.equal(roundTripped.Special, '{s} Boost: Gain [AERIAL].');
});

test('Search helpers match card text with or without [TRAIT] brackets', () => {
    const card = new CardEntity({
        _id: '01010',
        Name: 'Sky Strike',
        Classification: 'Aggression',
        Type: 'Event',
        Official: true,
        Rules: 'Hero Action: Exhaust an [AERIAL] character.',
        Special: '{s} Boost: Give an [AVENGER] ally +1 ATK.',
        Printings: [{ ArtificialId: '01010', PackId: 'core', PackNumber: '10' }],
    });

    const indexed = [IndexCard(card)];

    // FilterCards (text filter)
    assert.equal(FilterCards(indexed, { text: 'Exhaust an AERIAL character' }).length, 1);
    assert.equal(FilterCards(indexed, { text: 'Exhaust an [AERIAL] character' }).length, 1);
    assert.equal(FilterCards(indexed, { text: 'Give an AVENGER ally' }).length, 1);

    // EvaluateAdvancedQueryLanguage (AQL rules/special)
    assert.equal(EvaluateAdvancedQueryLanguage(indexed, 'rules:"Exhaust an AERIAL character"').length, 1);
    assert.equal(EvaluateAdvancedQueryLanguage(indexed, 'rules:"Exhaust an \\[AERIAL\\] character"').length, 1);
    assert.equal(EvaluateAdvancedQueryLanguage(indexed, 'special:"Give an AVENGER ally"').length, 1);

    // MatchesCardText helper (used by server.js and cardCommands.js when name + text are combined)
    assert.equal(MatchesCardText(card, 'exhaust an aerial character'), true);
    assert.equal(MatchesCardText(card, 'exhaust an [aerial] character'), true);
    assert.equal(MatchesCardText(card, 'give an avenger ally'), true);
    assert.equal(MatchesCardText(card, 'nonexistent phrase'), false);
});

test('BuildEmbed prefers FormattedRules/FormattedSpecial and falls back to FormatText for legacy cards', () => {
    const prevPacks = PackDao.PACKS;
    const prevFormattings = FormattingDao.FORMATTINGS;
    const prevImagePrefix = process.env.cardImagePrefix;

    process.env.cardImagePrefix = 'https://example.com/';
    PackDao.PACKS = [{ Id: 'core', Name: 'Core Set', Official: true, Emoji: '' }];
    FormattingDao.FORMATTINGS = [
        { Priority: 'Medium', Operation: 'Bold', Regex: false, Match: 'Action', Replacement: null },
    ];

    try {
        const migrated = new CardEntity({
            _id: '01001',
            Name: 'Migrated',
            Classification: 'Aggression',
            Type: 'Event',
            Official: true,
            Rules: 'Hero Action: Exhaust an [AERIAL] character.',
            FormattedRules: '**Hero Action**: Exhaust an [AERIAL] character.',
            Special: '{s} Boost: *(except for [TRAITS])*',
            FormattedSpecial: '{s} **Boost**: *(except for [TRAITS])*',
            Printings: [{ ArtificialId: '01001', PackId: 'core', PackNumber: '1' }],
        });

        const legacy = new CardEntity({
            _id: '01002',
            Name: 'Legacy',
            Classification: 'Aggression',
            Type: 'Event',
            Official: true,
            Rules: 'Action: Exhaust an [AERIAL] character.',
            Printings: [{ ArtificialId: '01002', PackId: 'core', PackNumber: '2' }],
        });

        const migratedEmbed = BuildEmbed(migrated).toJSON();
        assert.ok(migratedEmbed.description.includes('> **Hero Action**: Exhaust an ***AERIAL*** character.'));
        assert.ok(migratedEmbed.description.includes(`> ${SYMBOLS['{s}']} **Boost**: *(except for **TRAITS**)*`));

        const legacyEmbed = BuildEmbed(legacy).toJSON();
        assert.ok(legacyEmbed.description.includes('> **Action**: Exhaust an ***AERIAL*** character.'));

        // EvaluateRules still matches clean Rules even on migrated cards
        assert.equal(EvaluateRules(migrated), null);
    } finally {
        PackDao.PACKS = prevPacks;
        FormattingDao.FORMATTINGS = prevFormattings;
        if (prevImagePrefix === undefined) delete process.env.cardImagePrefix;
        else process.env.cardImagePrefix = prevImagePrefix;
    }
});

test('RetrieveRandomCard allows Linked cards for COTD but excludes them when omitLinked is enabled (DOTW)', async () => {
    const prevCards = CardDao.CARDS;
    const prevCampaignIds = SetDao.CAMPAIGN_SET_IDS;

    const linkedTreachery = new CardEntity({
        _id: '99035',
        Name: 'Backstab',
        Classification: 'Justice',
        Type: 'Treachery',
        Official: true,
        Rules: 'Linked (Double-Cross).\nWhen Revealed: Deal 4 damage to the villain. This card gains surge.',
        Printings: [{ ArtificialId: '99035', PackId: 'pack', PackNumber: '35' }],
    });
    const identityLocked = new CardEntity({
        _id: '99036',
        Name: 'Locked Card',
        Classification: 'Justice',
        Type: 'Event',
        Official: true,
        Rules: 'Play only if your identity has the [SPY] trait.',
        Printings: [{ ArtificialId: '99036', PackId: 'pack', PackNumber: '36' }],
    });
    const normalJustice = new CardEntity({
        _id: '99037',
        Name: 'Double-Cross',
        Classification: 'Justice',
        Type: 'Event',
        Official: true,
        Rules: 'Hero Action: Set aside Backstab.',
        Printings: [{ ArtificialId: '99037', PackId: 'pack', PackNumber: '37' }],
    });

    SetDao.CAMPAIGN_SET_IDS = [];

    try {
        // Only the Linked treachery is present -> COTD (encounter=false, omitLinked=false) should still return it
        CardDao.CARDS = [linkedTreachery];
        const cotdResult = await CardDao.RetrieveRandomCard(false);
        assert.equal(cotdResult?.Id, '99035');

        // DOTW call (omitIdentityLocking=true, omitLinked=true) should exclude Linked and identity-locked cards
        CardDao.CARDS = [linkedTreachery, identityLocked, normalJustice];
        for (let i = 0; i < 15; i++) {
            const dotwResult = await CardDao.RetrieveRandomCard(false, ['Justice'], true, true);
            assert.equal(dotwResult?.Id, '99037');
        }

        // If only Linked cards match DOTW filters, RetrieveRandomCard returns null
        CardDao.CARDS = [linkedTreachery];
        const emptyDotw = await CardDao.RetrieveRandomCard(false, ['Justice'], true, true);
        assert.equal(emptyDotw, null);
    } finally {
        CardDao.CARDS = prevCards;
        SetDao.CAMPAIGN_SET_IDS = prevCampaignIds;
    }
});

test('CardDao.RetrieveWithFilters combines name search with resource, incomplete, and other filters', async () => {
    const prevCards = CardDao.CARDS;
    const prevIndexed = CardDao.INDEXED_CARDS;
    const prevFuse = CardDao.CARD_FUSE;
    const prevCampaignIds = SetDao.CAMPAIGN_SET_IDS;

    const energyStrike = new CardEntity({
        _id: '01001',
        Name: 'Energy Strike',
        Classification: 'Aggression',
        Type: 'Event',
        Resource: '{e}',
        Official: true,
        Incomplete: false,
        Printings: [{ ArtificialId: '01001', PackId: 'core', PackNumber: '1' }],
    });
    const resourcelessStrike = new CardEntity({
        _id: '01002',
        Name: 'Resourceless Strike',
        Classification: 'Hero',
        Type: 'Event',
        Official: true,
        Incomplete: false,
        Printings: [{ ArtificialId: '01002', PackId: 'core', PackNumber: '2' }],
    });
    const incompleteStrike = new CardEntity({
        _id: '01003',
        Name: 'Draft Strike',
        Classification: 'Aggression',
        Type: 'Event',
        Resource: '{e}',
        Official: true,
        Incomplete: true,
        Printings: [{ ArtificialId: '01003', PackId: 'core', PackNumber: '3' }],
    });

    SetDao.CAMPAIGN_SET_IDS = [];
    CardDao.CARDS = [energyStrike, resourcelessStrike, incompleteStrike];
    CardDao.RebuildIndexes();

    try {
        const withEnergy = await CardDao.RetrieveWithFilters({
            origin: 'official',
            name: 'strike',
            resource: '{e}',
            incomplete: false,
        });
        assert.deepEqual(withEnergy.map(c => c.Id), ['01001']);

        const withNoneResource = await CardDao.RetrieveWithFilters({
            origin: 'official',
            name: 'strike',
            resource: 'none',
        });
        assert.deepEqual(withNoneResource.map(c => c.Id), ['01002']);

        const invalidName = await CardDao.RetrieveWithFilters({
            origin: 'official',
            name: '---',
        });
        assert.deepEqual(invalidName, []);
    } finally {
        CardDao.CARDS = prevCards;
        CardDao.INDEXED_CARDS = prevIndexed;
        CardDao.CARD_FUSE = prevFuse;
        SetDao.CAMPAIGN_SET_IDS = prevCampaignIds;
    }
});
