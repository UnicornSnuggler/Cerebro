const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { MongoClient } = require('mongodb');

const TARGET_DB = process.env.MONGO_TARGET_DB || 'cerebro';

const SIMPLE_COLLECTIONS = [
    'cards',
    'rules',
    'groups',
    'packs',
    'sets',
    'artists',
    'authors',
    'formattings',
    'configurations',
    'requests',
    'commands',
    'collectionresults',
];

const VALIDATORS = {
    decks: {
        $jsonSchema: {
            bsonType: 'object',
            required: ['aspects', 'authorId', 'cards', 'heroSetId', 'isOfficial', 'isPublic', 'title', 'created', 'updated'],
            properties: {
                aspects: {
                    bsonType: 'array',
                    minItems: 1,
                    description: 'must be a non-empty array of aspect names',
                    items: {
                        bsonType: 'string',
                        description: 'must be a string',
                    },
                },
                authorId: {
                    bsonType: 'objectId',
                    description: 'must be a valid ObjectId',
                },
                cards: {
                    bsonType: 'array',
                    minItems: 1,
                    description: 'must be a non-empty array of card entries',
                },
                description: {
                    bsonType: ['string', 'null'],
                    description: 'must be a string',
                },
                heroSetId: {
                    bsonType: 'string',
                    description: 'must be a string',
                },
                isOfficial: {
                    bsonType: 'bool',
                    description: 'must be a boolean',
                },
                isPublic: {
                    bsonType: 'bool',
                    description: 'must be a boolean',
                },
                title: {
                    bsonType: 'string',
                    description: 'must be a string',
                },
                created: {
                    bsonType: 'number',
                    description: 'must be a timestamp number',
                },
                updated: {
                    bsonType: 'number',
                    description: 'must be a timestamp number',
                },
            },
        },
    },
    users: {
        $jsonSchema: {
            bsonType: 'object',
            required: ['emailAddress', 'passwordHash', 'username', 'created', 'updated'],
            properties: {
                discordId: {
                    bsonType: ['string', 'null'],
                    description: 'must be a string',
                },
                emailAddress: {
                    bsonType: 'string',
                    description: 'must be a string',
                },
                passwordHash: {
                    bsonType: 'string',
                    description: 'must be a string',
                },
                username: {
                    bsonType: 'string',
                    description: 'must be a string',
                },
                created: {
                    bsonType: 'number',
                    description: 'must be a timestamp number',
                },
                updated: {
                    bsonType: 'number',
                    description: 'must be a timestamp number',
                },
            },
        },
    },
};

const INDEX_SPECS = {
    users: [
        { key: { emailAddress: 1 }, name: 'uniq_emailAddress', unique: true },
        { key: { username: 1 }, name: 'idx_username' },
        { key: { discordId: 1 }, name: 'idx_discordId_sparse', sparse: true },
    ],
    decks: [
        { key: { isPublic: 1, heroSetId: 1, updated: -1 }, name: 'idx_public_heroSet_updated' },
        { key: { isPublic: 1, isOfficial: 1, updated: -1 }, name: 'idx_public_official_updated' },
        { key: { authorId: 1, updated: -1 }, name: 'idx_author_updated' },
        { key: { title: 'text' }, name: 'idx_title_text' },
    ],
    requests: [
        { key: { Deleted: 1, Type: 1 }, name: 'idx_deleted_type' },
        { key: { UserId: 1, Deleted: 1 }, name: 'idx_user_deleted' },
    ],
    commands: [
        { key: { Timestamp: -1 }, name: 'idx_timestamp_desc' },
        { key: { UserId: 1, Timestamp: -1 }, name: 'idx_user_timestamp' },
        { key: { GuildId: 1, Timestamp: -1 }, name: 'idx_guild_timestamp' },
    ],
    collectionresults: [
        { key: { Timestamp: -1 }, name: 'idx_timestamp_desc' },
        { key: { UserId: 1, Timestamp: -1 }, name: 'idx_user_timestamp' },
        { key: { GuildId: 1, Timestamp: -1 }, name: 'idx_guild_timestamp' },
    ],
};

/**
 * Creates missing collections and applies JSON Schema validators + indexes idempotently.
 */
async function setupMongo() {
    if (!process.env.mongoConnectionString) {
        throw new Error('mongoConnectionString is not configured in .env');
    }

    const client = new MongoClient(process.env.mongoConnectionString);

    try {
        await client.connect();
        const db = client.db(TARGET_DB);
        const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name));

        for (const name of SIMPLE_COLLECTIONS) {
            if (!existing.has(name)) {
                await db.createCollection(name);
                console.log(`Created collection ${TARGET_DB}.${name}`);
            }
        }

        for (const [name, validator] of Object.entries(VALIDATORS)) {
            if (!existing.has(name)) {
                await db.createCollection(name, {
                    validator,
                    validationLevel: 'strict',
                    validationAction: 'error',
                });
                console.log(`Created validated collection ${TARGET_DB}.${name}`);
            } else {
                await db.command({
                    collMod: name,
                    validator,
                    validationLevel: 'strict',
                    validationAction: 'error',
                });
                console.log(`Updated validator on ${TARGET_DB}.${name}`);
            }
        }

        for (const [name, indexes] of Object.entries(INDEX_SPECS)) {
            const coll = db.collection(name);
            for (const spec of indexes) {
                const { key, ...options } = spec;
                await coll.createIndex(key, options);
            }
            console.log(`Ensured ${indexes.length} indexes on ${TARGET_DB}.${name}`);
        }

        console.log(`\nMongoDB setup complete for database '${TARGET_DB}'!`);
    } finally {
        await client.close();
    }
}

if (require.main === module) {
    setupMongo().catch(err => {
        console.error('MongoDB setup failed:', err);
        process.exit(1);
    });
}

module.exports = { setupMongo, TARGET_DB };
