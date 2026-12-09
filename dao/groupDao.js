const { GroupEntity } = require('../models/groupEntity');
const { LoadCollectionEntities, ApplyCollectionChange } = require('../utilities/mongoHelper');

class GroupDao {
    constructor() { }

    static GROUPS = [];

    static async RetrieveAllGroups() {
        console.log(`Starting to load groups from the database...`);

        this.GROUPS = await LoadCollectionEntities(GroupEntity.COLLECTION, GroupEntity);

        console.log(` - Found ${this.GROUPS.filter(x => x.Official).length} official groups in the database...`);
        console.log(` - Found ${this.GROUPS.filter(x => !x.Official).length} unofficial groups in the database...`);
        console.log(`Loaded ${this.GROUPS.length} total groups from the database!\n`);
    }

    static HandleChange(change) {
        return ApplyCollectionChange(this.GROUPS, GroupEntity, change);
    }
}

module.exports = { GroupDao }
