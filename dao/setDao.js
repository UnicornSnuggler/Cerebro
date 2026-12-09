const { ALL, OFFICIAL } = require('../constants');
const { SetEntity } = require('../models/setEntity');
const { LoadCollectionEntities, ApplyCollectionChange } = require('../utilities/mongoHelper');
const { SafeRegex } = require('../utilities/searchHelper');

class SetDao {
    constructor() { }

    static SETS = [];
    static CAMPAIGN_SET_IDS = [];

    static RefreshDerivedLists() {
        this.CAMPAIGN_SET_IDS = this.SETS
            .filter(set => set.Type === 'Campaign Set')
            .map(set => set.Id);
    }

    static async RetrieveAllSets() {
        console.log(`Starting to load sets from the database...`);

        this.SETS = await LoadCollectionEntities(SetEntity.COLLECTION, SetEntity);
        this.RefreshDerivedLists();

        console.log(` - Found ${this.SETS.filter(x => x.Official).length} official sets in the database...`);
        console.log(` - Found ${this.SETS.filter(x => !x.Official).length} unofficial sets in the database...`);
        console.log(` - Discovered ${this.CAMPAIGN_SET_IDS.length} campaign sets among the results...`);
        console.log(`Loaded ${this.SETS.length} total sets from the database!\n`);
    }

    static HandleChange(change) {
        const changed = ApplyCollectionChange(this.SETS, SetEntity, change);
        if (changed) {
            this.RefreshDerivedLists();
        }
        return changed;
    }

    static RetrieveByNameLocally(terms, origin = ALL) {
        let results = this.SETS.filter(x => x.Name.toLowerCase().includes(terms.toLowerCase()));

        if (origin !== ALL) {
            let official = origin === OFFICIAL;
            results = results.filter(x => x.Official === official);
        }

        return results;
    }

    static async RetrieveWithFilters(origin = ALL, filters = {}) {
        if (this.SETS.length === 0) {
            await this.RetrieveAllSets();
        }

        const idRegex = filters.hasOwnProperty('id') ? SafeRegex(filters.id, 'i') : null;
        const nameRegex = filters.hasOwnProperty('name') ? SafeRegex(filters.name, 'i') : null;
        const typeRegex = filters.hasOwnProperty('type') ? SafeRegex(filters.type, 'i') : null;

        return this.SETS.filter(set => {
            if (origin !== ALL && set.Official !== (origin === OFFICIAL)) return false;
            if (idRegex && !idRegex.test(set.Id ?? '')) return false;
            if (nameRegex && !nameRegex.test(set.Name ?? '')) return false;
            if (typeRegex && !typeRegex.test(set.Type ?? '')) return false;
            return true;
        });
    }
}

module.exports = { SetDao }
