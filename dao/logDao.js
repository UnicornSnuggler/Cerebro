const { randomUUID } = require('crypto');
const { WIZARD, ACOLYTE } = require('../constants');
const { CardResultLogEntity } = require('../models/cardResultLogEntity');
const { CollectionResultLogEntity } = require('../models/collectionResultLogEntity');
const { CommandLogEntity } = require('../models/commandLogEntity');
const { RuleResultLogEntity } = require('../models/ruleResultLogEntity');
const { GetMongoCollection, MONGO_DATABASE } = require('../utilities/mongoHelper');

const INDEX_TO_MODEL = {
    [`all${CardResultLogEntity.COLLECTION}`]: { collection: CardResultLogEntity.COLLECTION, Entity: CardResultLogEntity },
    [`all${CollectionResultLogEntity.COLLECTION}`]: { collection: CollectionResultLogEntity.COLLECTION, Entity: CollectionResultLogEntity },
    [`all${CommandLogEntity.COLLECTION}`]: { collection: CommandLogEntity.COLLECTION, Entity: CommandLogEntity },
    [`all${RuleResultLogEntity.COLLECTION}`]: { collection: RuleResultLogEntity.COLLECTION, Entity: RuleResultLogEntity },
};

class LogDao {
    constructor() { }

    static async RetrieveLogCountByCardId(cardId) {
        const collection = await GetMongoCollection(MONGO_DATABASE, CardResultLogEntity.COLLECTION);

        return await collection.countDocuments({ Deleted: { $ne: true }, CardId: cardId });
    }

    static async RetrieveLogs(index, cutoff, guildId = null, userId = null) {
        const mapping = INDEX_TO_MODEL[index];
        if (!mapping) return null;

        const collection = await GetMongoCollection(MONGO_DATABASE, mapping.collection);
        const query = {
            Deleted: { $ne: true },
            Timestamp: { $gte: cutoff },
        };

        if (userId) query.UserId = userId;
        else if (guildId) query.GuildId = guildId;

        const documents = await collection.find(query).toArray();
        const results = documents.map(document => new mapping.Entity(document));

        return results.length > 0 ? results : null;
    }

    static async StoreLogEntity(logEntity) {
        if ([WIZARD, ACOLYTE].includes(logEntity.UserId)) return;

        const ravenCollection = logEntity['@metadata']?.['@collection'];
        const targetCollection = INDEX_TO_MODEL[ravenCollection]?.collection
            ?? (ravenCollection ? ravenCollection.replace(/^all/, '') : CommandLogEntity.COLLECTION);

        const { '@metadata': _meta, id: _legacyId, ...fields } = logEntity;
        const id = randomUUID();

        const collection = await GetMongoCollection(MONGO_DATABASE, targetCollection);
        await collection.insertOne({ _id: id, ...fields });

        console.log(`Stored '${id}' into '${targetCollection}'!`);
    }
}

module.exports = { LogDao }
