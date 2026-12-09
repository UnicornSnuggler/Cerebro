const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { MongoClient } = require('mongodb');
const { setupMongo, TARGET_DB } = require('./setup-mongo');

const BATCH_SIZE = 500;

const LEGACY_MONGO_MAPPINGS = [
    { sourceDb: 'cerebrodecks', sourceCollection: 'decks', targetCollection: 'decks' },
    { sourceDb: 'cerebrousers', sourceCollection: 'users', targetCollection: 'users' },
];

/**
 * Copies existing cerebrodecks.decks and cerebrousers.users documents into the
 * consolidated `cerebro` database idempotently (intended for Production cutover).
 */
async function migrateLegacyMongo() {
    if (!process.env.mongoConnectionString) {
        throw new Error('mongoConnectionString is not configured in .env');
    }

    await setupMongo();

    const client = new MongoClient(process.env.mongoConnectionString);

    try {
        await client.connect();
        const targetDb = client.db(TARGET_DB);

        for (const { sourceDb, sourceCollection, targetCollection } of LEGACY_MONGO_MAPPINGS) {
            const source = client.db(sourceDb).collection(sourceCollection);
            const target = targetDb.collection(targetCollection);

            const docs = await source.find({}).toArray();
            if (docs.length === 0) {
                console.log(`[${sourceDb}.${sourceCollection} -> ${TARGET_DB}.${targetCollection}] 0 docs (skipped)`);
                continue;
            }

            let upserted = 0;
            let modified = 0;

            for (let i = 0; i < docs.length; i += BATCH_SIZE) {
                const slice = docs.slice(i, i + BATCH_SIZE);
                const ops = slice.map(doc => ({
                    replaceOne: {
                        filter: { _id: doc._id },
                        replacement: doc,
                        upsert: true,
                    },
                }));

                const res = await target.bulkWrite(ops, { ordered: false });
                upserted += res.upsertedCount;
                modified += res.modifiedCount;
            }

            const targetCount = await target.countDocuments();
            console.log(
                `[${sourceDb}.${sourceCollection} -> ${TARGET_DB}.${targetCollection}] ` +
                `source=${docs.length}, target=${targetCount}, upserted=${upserted}, modified=${modified}`
            );
        }

        console.log('\nLegacy MongoDB consolidation complete!');
    }
    finally {
        await client.close();
    }
}

if (require.main === module) {
    migrateLegacyMongo().catch(err => {
        console.error('Legacy MongoDB migration failed:', err);
        process.exit(1);
    });
}

module.exports = { migrateLegacyMongo };
