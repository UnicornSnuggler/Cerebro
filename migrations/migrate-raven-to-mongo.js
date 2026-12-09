const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { DocumentStore } = require('ravendb');
const { MongoClient } = require('mongodb');
const { setupMongo, TARGET_DB } = require('./setup-mongo');

const BATCH_SIZE = 500;

/**
 * Maps each RavenDB database + @collection name to its unified MongoDB collection.
 */
const RAVEN_TO_MONGO_MAP = {
    cerebrocards: {
        officialcards: 'cards',
        unofficialcards: 'cards',
    },
    cerebrorules: {
        officialrules: 'rules',
        unofficialrules: 'rules',
    },
    cerebrocollections: {
        officialgroups: 'groups',
        unofficialgroups: 'groups',
        officialpacks: 'packs',
        unofficialpacks: 'packs',
        officialsets: 'sets',
        unofficialsets: 'sets',
        allartists: 'artists',
        allauthors: 'authors',
    },
    cerebroformattings: {
        generalformattings: 'formattings',
    },
    cerebroconfigurations: {
        primary: 'configurations',
    },
    cerebrorequests: {
        datarequests: 'requests',
        featurerequests: 'requests',
    },
};

const COLLECTIONS_WITH_QUERIES = new Set(['cards', 'rules']);

function toMongoDocument(doc, meta, targetCollection) {
    const id = doc.id ?? meta?.['@id'];
    if (!id) {
        throw new Error(`Document missing RavenDB id in target collection '${targetCollection}'`);
    }

    const { id: _ravenId, '@metadata': _meta, ...rest } = doc;
    const mongoDoc = { _id: id, ...rest };

    if (COLLECTIONS_WITH_QUERIES.has(targetCollection) && (mongoDoc.Queries === undefined || mongoDoc.Queries === null)) {
        mongoDoc.Queries = 0;
    }

    return mongoDoc;
}

async function upsertBatch(mongoCollection, docs) {
    let upserted = 0;
    let modified = 0;
    let matched = 0;

    for (let i = 0; i < docs.length; i += BATCH_SIZE) {
        const slice = docs.slice(i, i + BATCH_SIZE);
        const ops = slice.map(doc => ({
            replaceOne: {
                filter: { _id: doc._id },
                replacement: doc,
                upsert: true,
            },
        }));

        const res = await mongoCollection.bulkWrite(ops, { ordered: false });
        upserted += res.upsertedCount;
        modified += res.modifiedCount;
        matched += res.matchedCount;
    }

    return { upserted, modified, matched };
}

async function migrateRavenToMongo() {
    if (!process.env.ravenUri || !process.env.ravenPem) {
        throw new Error('ravenUri and ravenPem must be configured in .env');
    }

    await setupMongo();

    const ravenOptions = {
        certificate: Buffer.from(process.env.ravenPem, 'base64'),
        type: 'pem',
    };

    const mongoClient = new MongoClient(process.env.mongoConnectionString);
    const sourceCounts = {};

    try {
        await mongoClient.connect();
        const db = mongoClient.db(TARGET_DB);

        for (const [ravenDb, collectionMap] of Object.entries(RAVEN_TO_MONGO_MAP)) {
            const store = new DocumentStore([process.env.ravenUri], ravenDb, ravenOptions).initialize();

            try {
                const session = store.openSession();
                const docs = await session.advanced.rawQuery('from @all_docs').all();
                const grouped = {};

                for (const doc of docs) {
                    const meta = session.advanced.getMetadataFor(doc);
                    const ravenCollection = meta?.['@collection'];
                    const targetCollection = collectionMap[ravenCollection];

                    if (!targetCollection) {
                        throw new Error(`Unmapped RavenDB collection '${ravenDb}.${ravenCollection}'`);
                    }

                    if (!grouped[targetCollection]) grouped[targetCollection] = [];
                    grouped[targetCollection].push(toMongoDocument(doc, meta, targetCollection));
                }

                for (const [targetCollection, batch] of Object.entries(grouped)) {
                    const stats = await upsertBatch(db.collection(targetCollection), batch);
                    sourceCounts[targetCollection] = (sourceCounts[targetCollection] || 0) + batch.length;
                    console.log(
                        `[${ravenDb} -> ${TARGET_DB}.${targetCollection}] ${batch.length} docs ` +
                        `(upserted=${stats.upserted}, modified=${stats.modified}, matched=${stats.matched})`
                    );
                }
            } finally {
                store.dispose();
            }
        }

        console.log('\n=== PARITY VERIFICATION ===');
        let hasMismatch = false;
        for (const [collName, expectedCount] of Object.entries(sourceCounts)) {
            const actualCount = await db.collection(collName).countDocuments();
            const ok = actualCount === expectedCount;
            if (!ok) hasMismatch = true;
            console.log(`  ${TARGET_DB}.${collName}: source=${expectedCount}, mongo=${actualCount} ${ok ? 'OK' : 'MISMATCH!'}`);
        }

        if (hasMismatch) {
            throw new Error('Parity verification failed: one or more collection counts did not match!');
        }

        console.log('\nRavenDB -> MongoDB migration complete and verified!');
    } finally {
        await mongoClient.close();
    }
}

if (require.main === module) {
    migrateRavenToMongo().catch(err => {
        console.error('Migration failed:', err);
        process.exit(1);
    });
}

module.exports = { migrateRavenToMongo };
