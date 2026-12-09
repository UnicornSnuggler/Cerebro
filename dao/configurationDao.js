const { GetMongoCollection, MONGO_DATABASE } = require('../utilities/mongoHelper');

class ConfigurationDao {
    constructor() { }

    static COLLECTION = 'configurations';
    static CONFIGURATION = {};

    static async RetrieveConfiguration() {
        console.log(`Starting to load the primary configuration from the database...`);

        const collection = await GetMongoCollection(MONGO_DATABASE, this.COLLECTION);
        const documents = await collection.find({ Deleted: { $ne: true } }).toArray();

        this.CONFIGURATION = documents[0] ?? {};

        console.log(` - Found ${documents.length} configuration in the database...`);
        console.log(`Loaded the primary configuration from the database!\n`);
    }

    static HandleChange(change) {
        if (change.operationType === 'delete' || !change.fullDocument || change.fullDocument.Deleted === true) {
            this.CONFIGURATION = {};
            return;
        }

        this.CONFIGURATION = change.fullDocument;
    }
}

module.exports = { ConfigurationDao }
