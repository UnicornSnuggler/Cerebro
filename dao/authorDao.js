const { AuthorEntity } = require('../models/authorEntity');
const { LoadCollectionEntities, ApplyCollectionChange } = require('../utilities/mongoHelper');

class AuthorDao {
    constructor() { }

    static AUTHORS = [];

    static async RetrieveAllAuthors() {
        console.log(`Starting to load authors from the database...`);

        this.AUTHORS = await LoadCollectionEntities(AuthorEntity.COLLECTION, AuthorEntity);

        console.log(` - Found ${this.AUTHORS.length} authors in the database...`);
        console.log(`Loaded ${this.AUTHORS.length} total authors from the database!\n`);
    }

    static HandleChange(change) {
        return ApplyCollectionChange(this.AUTHORS, AuthorEntity, change);
    }
}

module.exports = { AuthorDao }
