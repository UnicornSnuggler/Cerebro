const { PackDao } = require('../dao/packDao');
const { SetDao } = require('../dao/setDao');

exports.Summary = function(printing, spoilerFree = false) {
    let pack = printing.PackId ? PackDao.PACKS.find(x => x.Id === printing.PackId) : null;
    let set = printing.SetId ? SetDao.SETS.find(x => x.Id === printing.SetId) : null;

    if (!spoilerFree && pack?.SpoilerTag) return "[Redacted]";

    let parts = [];

    if (pack) {
        parts.push(printing.PackNumber ? `${pack.Name} #${printing.PackNumber}` : pack.Name);
    }

    if (set) {
        parts.push(printing.SetNumber ? `${set.Name} #${printing.SetNumber}` : set.Name);
    }

    return parts.join(', ');
}