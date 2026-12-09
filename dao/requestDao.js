const { randomUUID } = require('crypto');
const { RequestEntity } = require('../models/requestEntity');
const { GetMongoCollection, MONGO_DATABASE } = require('../utilities/mongoHelper');

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class RequestDao {
    constructor() { }

    static async DeleteRequestById(requestId) {
        try {
            const collection = await GetMongoCollection(MONGO_DATABASE, RequestEntity.COLLECTION);
            await collection.updateOne({ _id: requestId }, { $set: { Deleted: true } });

            console.log(`Marked request '${requestId}' as 'Deleted'...`);
        }
        catch (exception) {
            console.log(exception);
        }
    }
    
    static async RetrieveAllRequests(type) {
        const collection = await GetMongoCollection(MONGO_DATABASE, RequestEntity.COLLECTION);
        const query = { Deleted: { $ne: true } };

        if (type !== 'all') {
            query.Type = type;
        }

        const documents = await collection.find(query).toArray();
        const results = documents.map(document => new RequestEntity(document));

        return results.length > 0 ? results : null;
    }

    static async RetrieveRequestById(requestId) {
        const collection = await GetMongoCollection(MONGO_DATABASE, RequestEntity.COLLECTION);
        const documents = await collection.find({
            Deleted: { $ne: true },
            _id: { $regex: escapeRegex(requestId), $options: 'i' },
        }).toArray();

        const results = documents.map(document => new RequestEntity(document));

        return results.length > 0 ? results : null;
    }

    static async RetrieveRequestsByUserId(userId, type) {
        const collection = await GetMongoCollection(MONGO_DATABASE, RequestEntity.COLLECTION);
        const query = { Deleted: { $ne: true }, UserId: userId };

        if (type !== 'all') {
            query.Type = type;
        }

        const documents = await collection.find(query).toArray();
        const results = documents.map(document => new RequestEntity(document));

        return results.length > 0 ? results : null;
    }
    
    static async StoreRequestEntity(requestEntity) {
        const collection = await GetMongoCollection(MONGO_DATABASE, RequestEntity.COLLECTION);
        const id = randomUUID();
        const { '@metadata': _meta, id: _legacyId, ...fields } = requestEntity;

        await collection.insertOne({ _id: id, ...fields });

        console.log(`Stored request '${id}' into the database!`);

        return id;
    }

    static async UpdateRequestFlagById(requestId, newFlag, reasoning) {
        const collection = await GetMongoCollection(MONGO_DATABASE, RequestEntity.COLLECTION);
        const update = { Flag: newFlag };

        if (reasoning) {
            update.Reasoning = reasoning;
        }

        await collection.updateOne({ _id: requestId }, { $set: update });

        console.log(`Marked request '${requestId}' as '${newFlag}'...`);
    }
}

module.exports = { RequestDao }
