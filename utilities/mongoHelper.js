const { MongoClient } = require('mongodb');

const DEFAULT_DATABASE = process.env.MONGO_TARGET_DB || 'cerebro';

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

let client = null;
let connectionPromise = null;

/**
 * Returns the shared connected MongoClient singleton, lazily initializing the pool.
 */
const GetMongoClient = exports.GetMongoClient = async function() {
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

    return client;
};

/**
 * Lazily connects a shared MongoClient pool and returns the requested collection.
 */
exports.GetMongoCollection = async function(database, collection) {
    const connectedClient = await GetMongoClient();

    return connectedClient.db(database || DEFAULT_DATABASE).collection(collection);
};

/**
 * Closes the shared MongoClient pool (used during graceful shutdown or scripts).
 */
exports.CloseMongoClient = async function() {
    if (client) {
        const activeClient = client;
        client = null;
        connectionPromise = null;
        await activeClient.close();
    }
};

/**
 * Loads all non-deleted documents from a collection in the shared database and wraps each in EntityClass.
 */
exports.LoadCollectionEntities = async function(collectionName, EntityClass) {
    const collection = await exports.GetMongoCollection(DEFAULT_DATABASE, collectionName);
    const documents = await collection.find({ Deleted: { $ne: true } }).toArray();

    return documents.map(doc => new EntityClass(doc));
};

/**
 * Patches an in-memory entity array from a MongoDB Change Stream event.
 * Returns true if the cache array was modified.
 */
exports.ApplyCollectionChange = function(list, EntityClass, change) {
    const id = change.documentKey?._id;
    if (id === undefined || id === null) return false;

    const existingIndex = list.findIndex(item => item.Id === id);
    const shouldRemove =
        change.operationType === 'delete' ||
        !change.fullDocument ||
        change.fullDocument.Deleted === true;

    if (shouldRemove) {
        if (existingIndex === -1) return false;
        list.splice(existingIndex, 1);
        return true;
    }

    const entity = new EntityClass(change.fullDocument);
    if (existingIndex !== -1) list[existingIndex] = entity;
    else list.push(entity);

    return true;
};

function isQueriesOnlyUpdate(change) {
    if (change.operationType !== 'update') return false;

    const updatedFields = Object.keys(change.updateDescription?.updatedFields || {});
    const removedFields = change.updateDescription?.removedFields || [];

    return removedFields.length === 0 && updatedFields.length === 1 && updatedFields[0] === 'Queries';
}

/**
 * Opens a single database-level Change Stream (staying within Atlas M0's 5-stream limit)
 * and dispatches non-counter changes to per-collection handlers with automatic reconnect.
 */
exports.WatchDatabase = async function(database, handlersByCollection, { onReconnect, onError } = {}) {
    const dbName = database || DEFAULT_DATABASE;
    const collectionNames = Object.keys(handlersByCollection);

    if (collectionNames.length === 0) {
        return { close: async () => {} };
    }

    // Atlas M0 limits ns filters in $match to plain strings or regexes (no $in on ns.coll).
    const collectionRegex = `^(${collectionNames.map(escapeRegex).join('|')})$`;
    const pipeline = [
        {
            $match: {
                'ns.coll': { $regex: collectionRegex },
                operationType: { $in: ['insert', 'update', 'replace', 'delete'] }
            }
        }
    ];

    let activeStream = null;
    let closed = false;
    let reconnectTimer = null;
    let attempt = 0;

    const openStream = async (isReconnect = false) => {
        if (closed) return;

        try {
            const connectedClient = await GetMongoClient();
            if (closed) return;

            const stream = connectedClient.db(dbName).watch(pipeline, { fullDocument: 'updateLookup' });
            activeStream = stream;

            if (isReconnect && typeof onReconnect === 'function') {
                await onReconnect();
            }

            attempt = 0;

            stream.on('change', async (change) => {
                if (isQueriesOnlyUpdate(change)) return;

                const collName = change.ns?.coll;
                const handler = handlersByCollection[collName];
                if (!handler) return;

                try {
                    await handler(change);
                }
                catch (err) {
                    if (typeof onError === 'function') onError(err, collName);
                    else console.error(`Change stream handler error on '${collName}':`, err);
                }
            });

            const scheduleReconnect = (err) => {
                if (activeStream !== stream) return;
                activeStream = null;

                if (err) {
                    if (typeof onError === 'function') onError(err);
                    else console.error(`MongoDB Change Stream error on '${dbName}':`, err);
                }

                stream.close().catch(() => {});
                if (closed) return;

                const delayMs = Math.min(30000, 1000 * Math.pow(2, attempt++));
                reconnectTimer = setTimeout(() => {
                    reconnectTimer = null;
                    openStream(true);
                }, delayMs);
            };

            stream.on('error', scheduleReconnect);
            stream.on('close', () => scheduleReconnect(null));
        }
        catch (err) {
            if (typeof onError === 'function') onError(err);
            else console.error(`Failed to open Change Stream on '${dbName}':`, err);

            if (!closed) {
                const delayMs = Math.min(30000, 1000 * Math.pow(2, attempt++));
                reconnectTimer = setTimeout(() => {
                    reconnectTimer = null;
                    openStream(true);
                }, delayMs);
            }
        }
    };

    await openStream(false);

    return {
        close: async () => {
            closed = true;
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            if (activeStream) {
                const streamToClose = activeStream;
                activeStream = null;
                await streamToClose.close().catch(() => {});
            }
        }
    };
};

exports.MONGO_DATABASE = DEFAULT_DATABASE;
