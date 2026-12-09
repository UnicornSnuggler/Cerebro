const { FormattingEntity } = require('../models/formattingEntity');
const { LoadCollectionEntities, ApplyCollectionChange } = require('../utilities/mongoHelper');

class FormattingDao {
    constructor() { }

    static FORMATTINGS = [];

    static async RetrieveAllFormattings() {
        console.log(`Starting to load formattings from the database...`);

        this.FORMATTINGS = await LoadCollectionEntities(FormattingEntity.COLLECTION, FormattingEntity);

        console.log(` - Found ${this.FORMATTINGS.length} formattings in the database...`);
        console.log(`Loaded ${this.FORMATTINGS.length} total formattings from the database!\n`);
    }

    static HandleChange(change) {
        return ApplyCollectionChange(this.FORMATTINGS, FormattingEntity, change);
    }

    static async RetrieveWithFilters() {
        if (this.FORMATTINGS.length === 0) {
            await this.RetrieveAllFormattings();
        }

        return [...this.FORMATTINGS];
    }
}

module.exports = { FormattingDao }
