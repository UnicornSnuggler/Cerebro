const { MongoClient } = require('mongodb');

let client = null;
let connectionPromise = null;

/**
 * Lazily connects a shared MongoClient pool and returns the requested collection.
 */
exports.GetMongoCollection = async function(database, collection) {
    if (!client) {
        client = new MongoClient(process.env.mongoConnectionString);
    }

    if (!connectionPromise) {
        connectionPromise = client.connect().catch(error => {
            connectionPromise = null;
            throw error;
        });
    }

    await connectionPromise;

    return client.db(database).collection(collection);
}
