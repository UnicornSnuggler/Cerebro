const { ObjectId } = require('mongodb/lib/bson');
const { DeckEntity } = require('../models/deckEntity');
const { GetMongoCollection } = require('../utilities/mongoHelper');

class DeckDao {
    constructor() { }

    static async DeleteDeck(id) {
        let result = null;
        
        try {
            const collection = await GetMongoCollection(DeckEntity.DATABASE, DeckEntity.COLLECTION);

            result = await collection.deleteOne({ _id: new ObjectId(id) });
        }
        catch (e) {
            if (e.name != 'MongoServerError') {
                console.error(`An error occurred while deleting an existing deck!\n${e}`);
            }
            else {
                result = e;
            }
        }

        return result;
    }

    static async RetrieveAllDecks() {
        let result = null;
        
        try {
            const collection = await GetMongoCollection(DeckEntity.DATABASE, DeckEntity.COLLECTION);

            result = await collection.find({}).toArray();
        }
        catch (e) {
            console.error(`An error occurred while retrieving all decks!\n${e}`);
        }

        return result;
    }

    static async RetrieveDeckWithFilters(filters) {
        let result = null;
        
        try {
            const collection = await GetMongoCollection(DeckEntity.DATABASE, DeckEntity.COLLECTION);

            let query = {};
            
            if (filters.hasOwnProperty('_id')) {
                query._id = new ObjectId(filters._id);
            }

            if (filters.hasOwnProperty('authorId')) {
                query.authorId = new ObjectId(filters.authorId);
            }

            if (filters.hasOwnProperty('heroSetId')) {
                query.heroSetId = filters.heroSetId;
            }

            if (filters.hasOwnProperty('isOfficial')) {
                query.isOfficial = /^true$/i.test(filters.isOfficial);
            }

            if (filters.hasOwnProperty('isPublic')) {
                query.isPublic = /^true$/i.test(filters.isPublic);
            }

            if (filters.hasOwnProperty('title')) {
                query.title = filters.title;
            }

            result = await collection.find(query, {}).toArray();
        }
        catch (e) {
            console.error(`An error occurred while retrieving a deck with filters!\n${e}`);
        }

        return result;
    }

    static async StoreNewDeck(deck) {
        let result = null;
        
        try {
            const collection = await GetMongoCollection(DeckEntity.DATABASE, DeckEntity.COLLECTION);

            result = await collection.insertOne(deck);
        }
        catch (e) {
            if (e.name != 'MongoServerError') {
                console.error(`An error occurred while storing a new deck!\n${e}`);
            }
            else {
                result = e;
            }
        }

        return result;
    }

    static async UpdateDeck(id, deck) {
        let result = null;
        
        try {
            const collection = await GetMongoCollection(DeckEntity.DATABASE, DeckEntity.COLLECTION);

            result = await collection.updateOne({ _id: new ObjectId(id) }, { $set: deck }, {});
        }
        catch (e) {
            if (e.name != 'MongoServerError') {
                console.error(`An error occurred while updating an existing deck!\n${e}`);
            }
            else {
                result = e;
            }
        }

        return result;
    }
}

module.exports = { DeckDao }