const test = require('node:test');
const assert = require('node:assert/strict');
const { CardDao } = require('../dao/cardDao');
const { PackDao } = require('../dao/packDao');
const { SetDao } = require('../dao/setDao');
const { CardEntity } = require('../models/cardEntity');
const { PackEntity } = require('../models/packEntity');
const { SetEntity } = require('../models/setEntity');
const { GetSpecialSetVillains } = require('../utilities/dangerRoomHelper');
const { GenerateScenario, FormatScenarioName } = require('../global_commands/dangerRoomCommands');

test('GetSpecialSetVillains deduplicates A/B faces, multi-stage groups, and excludes Linked cards', () => {
    const specialSet = new SetEntity({
        _id: 'set-dark-protege',
        Name: 'Dark Protégé',
        Type: 'Special Set',
        PackId: 'pack-shadowland',
        Official: true,
        CanSimulate: false,
    });

    const cards = [
        // Double-sided villain where side B has a different Name
        new CardEntity({
            _id: '65001A',
            Name: 'Archpriestess',
            Type: 'Villain',
            Official: true,
            Printings: [{ ArtificialId: '65001A', PackId: 'pack-shadowland', SetId: 'set-dark-protege' }],
        }),
        new CardEntity({
            _id: '65001B',
            Name: 'Archpriestess Unleashed',
            Type: 'Villain',
            Official: true,
            Printings: [{ ArtificialId: '65001B', PackId: 'pack-shadowland', SetId: 'set-dark-protege' }],
        }),
        // Multi-stage villain sharing a GroupId
        new CardEntity({
            _id: '65002',
            Name: 'Elektra',
            Type: 'Villain',
            GroupId: 'grp-elektra',
            Official: true,
            Printings: [{ ArtificialId: '65002', PackId: 'pack-shadowland', SetId: 'set-dark-protege' }],
        }),
        new CardEntity({
            _id: '65003',
            Name: 'Elektra',
            Type: 'Villain',
            GroupId: 'grp-elektra',
            Official: true,
            Printings: [{ ArtificialId: '65003', PackId: 'pack-shadowland', SetId: 'set-dark-protege' }],
        }),
        // Linked Villain-typed card should NOT be treated as a selectable starting villain
        new CardEntity({
            _id: '65010',
            Name: 'Shadow Aspect',
            Type: 'Villain',
            Rules: 'Linked (Archpriestess).',
            Official: true,
            Printings: [{ ArtificialId: '65010', PackId: 'pack-shadowland', SetId: 'set-dark-protege' }],
        }),
        // Non-villain Linked card in the same Special Set
        new CardEntity({
            _id: '65013',
            Name: 'Rite of Offering',
            Type: 'Side Scheme',
            Rules: 'Linked (Archpriestess, Elektra, or White Tiger).',
            Official: true,
            Printings: [{ ArtificialId: '65013', PackId: 'pack-shadowland', SetId: 'set-dark-protege' }],
        }),
    ];

    const villains = GetSpecialSetVillains([specialSet], cards);
    assert.deepEqual(
        villains.map(v => v.Name),
        ['Archpriestess', 'Elektra']
    );
});

test('GenerateScenario separates Special Sets from Modular hazards and picks a random Villain on Deviation', () => {
    const prevSets = SetDao.SETS;
    const prevPacks = PackDao.PACKS;
    const prevCards = CardDao.CARDS;

    try {
        PackDao.PACKS = [
            new PackEntity({ _id: 'pack-sl', Name: 'Shadowland', Type: 'Scenario Pack', Number: '65', Official: true, SpoilerTag: false }),
        ];
        SetDao.SETS = [
            new SetEntity({
                _id: 'set-sl-1',
                Name: 'Shadowland Scenario 1',
                Type: 'Villain Set',
                PackId: 'pack-sl',
                Official: true,
                CanSimulate: true,
                Deviation: true,
                Modulars: 1,
                Requires: ['set-dark-protege'],
            }),
            new SetEntity({
                _id: 'set-dark-protege',
                Name: 'Dark Protégé',
                Type: 'Special Set',
                PackId: 'pack-sl',
                Official: true,
                CanSimulate: false,
            }),
            new SetEntity({
                _id: 'set-mod-1',
                Name: 'Hand Ninjas',
                Type: 'Modular Set',
                PackId: 'pack-sl',
                Official: true,
                CanSimulate: true,
            }),
        ];
        CardDao.CARDS = [
            new CardEntity({
                _id: '65001A',
                Name: 'Archpriestess',
                Type: 'Villain',
                Official: true,
                Printings: [{ ArtificialId: '65001A', PackId: 'pack-sl', SetId: 'set-dark-protege' }],
            }),
            new CardEntity({
                _id: '65001B',
                Name: 'Archpriestess',
                Type: 'Villain',
                Official: true,
                Printings: [{ ArtificialId: '65001B', PackId: 'pack-sl', SetId: 'set-dark-protege' }],
            }),
        ];

        const result = GenerateScenario(false, null, null, false);

        assert.equal(result.scenario.Name, 'Shadowland Scenario 1');
        assert.equal(result.villain?.Name, 'Archpriestess');
        assert.deepEqual(result.modulars.map(m => m.Name), ['Hand Ninjas']);
        assert.equal(
            FormatScenarioName(result, result.contributions),
            '**Shadowland Scenario 1** (**Archpriestess**)'
        );
    } finally {
        SetDao.SETS = prevSets;
        PackDao.PACKS = prevPacks;
        CardDao.CARDS = prevCards;
    }
});
