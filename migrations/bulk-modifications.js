const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { CardEntity } = require('../models/cardEntity');
const { RuleEntity } = require('../models/ruleEntity');
const { GetMongoCollection, CloseMongoClient, MONGO_DATABASE } = require('../utilities/mongoHelper');

async function backfillMissingQueries(collectionName) {
    const collection = await GetMongoCollection(MONGO_DATABASE, collectionName);
    const result = await collection.updateMany(
        { $or: [{ Queries: { $exists: false } }, { Queries: null }] },
        { $set: { Queries: 0 } }
    );

    console.log(`[${MONGO_DATABASE}.${collectionName}] Backfilled Queries=0 on ${result.modifiedCount} document(s).`);
}

async function execute() {
    console.log('Executing bulk modifications...');

    try {
        await backfillMissingQueries(CardEntity.COLLECTION);
        await backfillMissingQueries(RuleEntity.COLLECTION);
        console.log('Done!');
    }
    finally {
        await CloseMongoClient();
    }
}

execute().catch(err => {
    console.error('Bulk modifications failed:', err);
    process.exit(1);
});
