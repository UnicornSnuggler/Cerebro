const test = require('node:test');
const assert = require('node:assert/strict');
const { FormatCardText, StripTraitBrackets } = require('../utilities/stringHelper');
const { SYMBOLS } = require('../constants');

test('FormatCardText expands [TRAIT] contextually and formats {tokens}', () => {
    assert.equal(
        FormatCardText('**Hero Action**: Exhaust an [AERIAL] character and spend {e}.'),
        `**Hero Action**: Exhaust an ***AERIAL*** character and spend ${SYMBOLS['{e}']}.`
    );

    assert.equal(
        FormatCardText('*(except for [TRAITS])*'),
        '*(except for **TRAITS**)*'
    );

    assert.equal(
        FormatCardText('**If a [DAILY BUGLE] support leaves play, the players lose.**'),
        '**If a *DAILY BUGLE* support leaves play, the players lose.**'
    );

    assert.equal(
        FormatCardText('***[AERIAL] trait***'),
        '***AERIAL trait***'
    );

    assert.equal(
        FormatCardText('* Stun an [AERIAL] enemy.\n* Remove 1 threat.'),
        '* Stun an ***AERIAL*** enemy.\n* Remove 1 threat.'
    );
});

test('StripTraitBrackets removes [ and ] cleanly', () => {
    assert.equal(StripTraitBrackets('Exhaust an [AERIAL] character.'), 'Exhaust an AERIAL character.');
    assert.equal(StripTraitBrackets(null), '');
});
