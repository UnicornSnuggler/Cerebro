const { ArtistDao } = require('../dao/artistDao');
const { AuthorDao } = require('../dao/authorDao');
const { CardDao } = require('../dao/cardDao');
const { ConfigurationDao } = require('../dao/configurationDao');
const { FormattingDao } = require('../dao/formattingDao');
const { GroupDao } = require('../dao/groupDao');
const { PackDao } = require('../dao/packDao');
const { RuleDao } = require('../dao/ruleDao');
const { SetDao } = require('../dao/setDao');
const { ArtistEntity } = require('../models/artistEntity');
const { AuthorEntity } = require('../models/authorEntity');
const { CardEntity } = require('../models/cardEntity');
const { FormattingEntity } = require('../models/formattingEntity');
const { GroupEntity } = require('../models/groupEntity');
const { PackEntity } = require('../models/packEntity');
const { RuleEntity } = require('../models/ruleEntity');
const { SetEntity } = require('../models/setEntity');
const { WatchDatabase, CloseMongoClient, MONGO_DATABASE } = require('./mongoHelper');

let activeWatcher = null;

/**
 * Loads all static reference, card, and rule caches from MongoDB.
 */
const LoadAllCaches = exports.LoadAllCaches = async function() {
    await Promise.all([
        ArtistDao.UpdateArtistList(),
        AuthorDao.RetrieveAllAuthors(),
        FormattingDao.RetrieveAllFormattings(),
        GroupDao.RetrieveAllGroups(),
        PackDao.RetrieveAllPacks(),
        RuleDao.RetrieveAllRules(),
        SetDao.RetrieveAllSets(),
        CardDao.RetrieveAllCards(),
        ConfigurationDao.RetrieveConfiguration(),
    ]);
};

/**
 * Loads all caches and attaches a single database-level Change Stream to keep them live.
 */
exports.InitializeCachesAndWatchers = async function() {
    await LoadAllCaches();

    if (activeWatcher) {
        await activeWatcher.close();
        activeWatcher = null;
    }

    const handlers = {
        [ArtistEntity.COLLECTION]: (change) => ArtistDao.HandleChange(change),
        [AuthorEntity.COLLECTION]: (change) => AuthorDao.HandleChange(change),
        [CardEntity.COLLECTION]: (change) => CardDao.HandleChange(change),
        [ConfigurationDao.COLLECTION]: (change) => ConfigurationDao.HandleChange(change),
        [FormattingEntity.COLLECTION]: (change) => FormattingDao.HandleChange(change),
        [GroupEntity.COLLECTION]: (change) => GroupDao.HandleChange(change),
        [PackEntity.COLLECTION]: (change) => PackDao.HandleChange(change),
        [RuleEntity.COLLECTION]: (change) => RuleDao.HandleChange(change),
        [SetEntity.COLLECTION]: (change) => SetDao.HandleChange(change),
    };

    activeWatcher = await WatchDatabase(MONGO_DATABASE, handlers, {
        onReconnect: async () => {
            console.log('MongoDB Change Stream reconnected; refreshing local caches...');
            await LoadAllCaches();
        },
        onError: (err, collName) => {
            console.error(`Cache Change Stream error${collName ? ` (${collName})` : ''}:`, err);
        },
    });

    return activeWatcher;
};

exports.ShutdownCachesAndMongo = async function() {
    if (activeWatcher) {
        await activeWatcher.close();
        activeWatcher = null;
    }
    await CloseMongoClient();
};
