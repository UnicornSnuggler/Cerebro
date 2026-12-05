const { ObjectId } = require('mongodb/lib/bson');
const { UserEntity } = require('../models/userEntity');
const { GetMongoCollection } = require('../utilities/mongoHelper');

class UserDao {
    constructor() { }

    static limitedProjection = { projection: { username: 1, created: 1, updated: 1 } };

    static async DeleteUser(id) {
        let result = null;
        
        try {
            const collection = await GetMongoCollection(UserEntity.DATABASE, UserEntity.COLLECTION);

            result = await collection.deleteOne({ _id: new ObjectId(id) });
        }
        catch (e) {
            if (e.name != 'MongoServerError') {
                console.error(`An error occurred while deleting an existing user!\n${e}`);
            }
            else {
                result = e;
            }
        }

        return result;
    }

    static async RetrieveAllUsers(limited) {
        let users = null;
        
        try {
            const collection = await GetMongoCollection(UserEntity.DATABASE, UserEntity.COLLECTION);
            const options = limited ? this.limitedProjection : {};

            users = await collection.find({}, options).toArray();
        }
        catch (e) {
            console.error(`An error occurred while retrieving all users!\n${e}`);
        }

        return users;
    }

    static async RetrieveUserWithFilters(limited, filters) {
        let user = null;
        
        try {
            const collection = await GetMongoCollection(UserEntity.DATABASE, UserEntity.COLLECTION);

            let query = {};
            
            if (filters.hasOwnProperty('_id')) {
                query._id = new ObjectId(filters._id);
            }

            if (filters.hasOwnProperty('emailAddress')) {
                query.emailAddress = filters.emailAddress;
            }

            if (filters.hasOwnProperty('username')) {
                query.username = filters.username;
            }

            const options = limited ? this.limitedProjection : {};

            user = await collection.findOne(query, options);
        }
        catch (e) {
            console.error(`An error occurred while retrieving a user with filters!\n${e}`);
        }

        return user;
    }

    static async StoreNewUser(user) {
        let result = null;
        
        try {
            const collection = await GetMongoCollection(UserEntity.DATABASE, UserEntity.COLLECTION);

            result = await collection.insertOne(user);
        }
        catch (e) {
            if (e.name != 'MongoServerError') {
                console.error(`An error occurred while storing a new user!\n${e}`);
            }
            else {
                result = e;
            }
        }

        return result;
    }

    static async UpdateUser(id, user) {
        let result = null;
        
        try {
            const collection = await GetMongoCollection(UserEntity.DATABASE, UserEntity.COLLECTION);

            result = await collection.updateOne({ _id: new ObjectId(id) }, { $set: user }, {});
        }
        catch (e) {
            if (e.name != 'MongoServerError') {
                console.error(`An error occurred while updating an existing user!\n${e}`);
            }
            else {
                result = e;
            }
        }

        return result;
    }
}

module.exports = { UserDao }