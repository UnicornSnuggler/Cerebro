const { bold, spoiler } = require('discord.js');
const { FormattingDao } = require('../dao/formattingDao');
const { SYMBOLS } = require('../constants');

const superscriptCharacters = {
	0: '\u2070',
	1: '\u00B9',
	2: '\u00B2',
	3: '\u00B3',
	4: '\u2074',
	5: '\u2075',
	6: '\u2076',
	7: '\u2077',
	8: '\u2078',
	9: '\u2079'
};

exports.CapitalizedTitleElement = function(element) {
    return element === 'all-time' ? 'All-Time' : element.charAt(0).toUpperCase() + element.slice(1);
}

exports.EscapeRegex = function(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

let FormatKeywords = exports.FormatKeywords = function(text) {
    return text.replace(/[\[\]]/g, '***');
}

let FormatSymbols = exports.FormatSymbols = function(text) {
    for (let key in SYMBOLS) text = text.replaceAll(key, SYMBOLS[key]);

    return text;
}

const LINE_BULLET_RX = /^(\s*\*\s+)(.*)$/;
const ESCAPED_MD_CHAR_RX = /^\\([*_~`|\\[\]])/;
const INLINE_TOKEN_RX = /^\{[a-z]\}/;
const TRAIT_BRACKET_RX = /^\[([^\[\]]+)\]/;

exports.StripTraitBrackets = function(text) {
    return text ? text.replace(/[\[\]]/g, '') : '';
};

/**
 * Renders inline-formatted `FormattedRules` / `FormattedSpecial` into Discord markdown + symbols.
 * Contextually expands `[TRAIT]` brackets based on active bold/italic state so traits inside
 * `*...*` become `**TRAIT**` and inside `**...**` become `*TRAIT*` (avoiding `***` collisions).
 */
exports.FormatCardText = function(text) {
    if (!text) return '';

    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const renderedLines = lines.map(line => {
        let prefix = '';
        let body = line;
        const bulletMatch = LINE_BULLET_RX.exec(line);
        if (bulletMatch) {
            prefix = bulletMatch[1];
            body = bulletMatch[2];
        }

        let bold = false;
        let italic = false;
        let out = prefix;
        let i = 0;

        while (i < body.length) {
            const rest = body.slice(i);

            const escaped = ESCAPED_MD_CHAR_RX.exec(rest);
            if (escaped) {
                out += escaped[0];
                i += escaped[0].length;
                continue;
            }

            const token = INLINE_TOKEN_RX.exec(rest);
            if (token) {
                out += token[0];
                i += token[0].length;
                continue;
            }

            if (rest.startsWith('***')) {
                bold = !bold;
                italic = !italic;
                out += '***';
                i += 3;
                continue;
            }

            if (rest.startsWith('**')) {
                bold = !bold;
                out += '**';
                i += 2;
                continue;
            }

            if (rest[0] === '*') {
                italic = !italic;
                out += '*';
                i += 1;
                continue;
            }

            const trait = TRAIT_BRACKET_RX.exec(rest);
            if (trait) {
                const inner = trait[1];
                if (bold && italic) {
                    out += inner;
                } else if (italic) {
                    out += `**${inner}**`;
                } else if (bold) {
                    out += `*${inner}*`;
                } else {
                    out += `***${inner}***`;
                }
                i += trait[0].length;
                continue;
            }

            out += body[i];
            i += 1;
        }

        return out;
    });

    return FormatSymbols(renderedLines.join('\n'));
};

exports.FormatText = function(text, exclusion = null) {
    let replacements = {};

    for (let priority of ['Severe', 'Exclusion', 'High', 'Medium', 'Low']) {
        if (priority != 'Exclusion') {
            let formattings = FormattingDao.FORMATTINGS.filter(x => x.Priority == priority);

            for (let formatting of formattings) {
                let matches = {};

                let search = formatting.Regex ? new RegExp(formatting.Match, 'g') : formatting.Match;

                let output = text.replaceAll(search, m => {
                    let key = `{${Object.keys(replacements).length + Object.keys(matches).length}}`;
                    
                    matches[key] = m;

                    return key;
                });

                for (let key of Object.keys(matches)) {
                    let replacedText = null;

                    switch (formatting.Operation) {
                        case 'Bold':
                            replacedText = bold(matches[key]);
                            break;
                        case 'Emphasis':
                            replacedText = bold(ItalicizeText(matches[key]));
                            break;
                        case 'Italic':
                            replacedText = ItalicizeText(matches[key]);
                            break;
                        case 'Override':
                            replacedText = formatting.Replacement ? formatting.Replacement : matches[key];
                            break;
                    }

                    replacements[key] = replacedText;
                }
                
                text = output;
            }
        }
        else {
            if (exclusion && text.includes(exclusion)) {
                let index = Object.keys(replacements).length;

                replacements[`{${index}}`] = exclusion;
                text = text.replaceAll(exclusion, `{${index}}`);
            }
        }
    }

    for (let key of Object.keys(replacements)) text = text.replaceAll(key, replacements[key]);

    return FormatSymbols(FormatKeywords(text));
}

const ItalicizeText = exports.ItalicizeText = function(text) {
    return `*${text}*`;
}

exports.QuoteText = function(text) {
    return text.split('\n').map(line => `> ${line}`).join('\n');
}

exports.SpoilerIfSpoilerTagged = function(text, spoilerTag) {
    return spoilerTag ? spoiler(text) : text;
}

exports.SuperscriptNumber = function(number) {
	return number.toString().split('').map(x => superscriptCharacters[x] ?? '').join('');
}