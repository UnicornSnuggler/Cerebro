const { ALL, OFFICIAL } = require('../constants');
const { PackEntity } = require('../models/packEntity');
const { LoadCollectionEntities, ApplyCollectionChange } = require('../utilities/mongoHelper');
const { SafeRegex } = require('../utilities/searchHelper');

class PackDao {
    constructor() { }

    static PACKS = [];

    static async RetrieveAllPacks() {
        console.log(`Starting to load packs from the database...`);

        this.PACKS = await LoadCollectionEntities(PackEntity.COLLECTION, PackEntity);

        console.log(` - Found ${this.PACKS.filter(x => x.Official).length} official packs in the database...`);
        console.log(` - Found ${this.PACKS.filter(x => !x.Official).length} unofficial packs in the database...`);
        console.log(`Loaded ${this.PACKS.length} total packs from the database!\n`);
    }

    static HandleChange(change) {
        return ApplyCollectionChange(this.PACKS, PackEntity, change);
    }

    static RetrieveByNameLocally(terms, origin = ALL) {
        let results = this.PACKS.filter(x => x.Name.toLowerCase().includes(terms.toLowerCase()));

        if (origin !== ALL) {
            let official = origin === OFFICIAL;
            results = results.filter(x => x.Official === official);
        }

        return results;
    }

    static async RetrieveWithFilters(origin = ALL, id = null, incomplete = null, name = null) {
        if (this.PACKS.length === 0) {
            await this.RetrieveAllPacks();
        }

        const idRegex = id ? SafeRegex(id, 'i') : null;
        const nameRegex = name ? SafeRegex(name, 'i') : null;
        const hasIncompleteFilter = incomplete !== null && incomplete !== undefined;
        const expectedIncomplete = typeof incomplete === 'string'
            ? incomplete.toLowerCase() === 'true'
            : Boolean(incomplete);

        return this.PACKS.filter(pack => {
            if (origin !== ALL && pack.Official !== (origin === OFFICIAL)) return false;
            if (idRegex && !idRegex.test(pack.Id ?? '')) return false;
            if (hasIncompleteFilter && Boolean(pack.Incomplete) !== expectedIncomplete) return false;
            if (nameRegex && !nameRegex.test(pack.Name ?? '')) return false;
            return true;
        });
    }
}

module.exports = { PackDao }
