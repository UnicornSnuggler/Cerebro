const { ALL } = require('../constants');
const { GroupDao } = require('./groupDao');
const { CardEntity } = require('../models/cardEntity');
const { NavigationCollection } = require('../models/navigationCollection');
const { GetBaseId, BuildCollectionFromBatch } = require('../utilities/cardHelper');
const { GetMongoCollection, LoadCollectionEntities, ApplyCollectionChange, MONGO_DATABASE } = require('../utilities/mongoHelper');
const { IndexCard, CreateCardFuse, SearchCardsByName, FilterCards, EvaluateAdvancedQueryLanguage, SafeRegex } = require('../utilities/searchHelper');
const { SetDao } = require('./setDao');

const FUSE_REBUILD_DEBOUNCE_MS = 1500;

class CardDao {
    constructor() {}

    static CARDS = [];
    static INDEXED_CARDS = [];
    static CARD_MAP = new Map();
    static CARD_FUSE = null;
    static _rebuildTimer = null;

    static async RetrieveAllCards() {
        console.log(`Starting to load cards from the database...`);

        this.CARDS = await LoadCollectionEntities(CardEntity.COLLECTION, CardEntity);
        this.RebuildIndexes();

        console.log(` - Found ${this.CARDS.filter(x => x.Official).length} official cards in the database...`);
        console.log(` - Found ${this.CARDS.filter(x => !x.Official).length} unofficial cards in the database...`);
        console.log(`Loaded ${this.CARDS.length} total cards from the database!\n`);
    }

    static RebuildIndexes() {
        this.CARD_MAP = new Map();
        this.INDEXED_CARDS = [];

        for (const card of this.CARDS) {
            this.CARD_MAP.set(card.Id, card);
            this.INDEXED_CARDS.push(IndexCard(card));
        }

        this.CARD_FUSE = CreateCardFuse(this.INDEXED_CARDS);
    }

    static ScheduleFuseRebuild() {
        if (this._rebuildTimer) {
            clearTimeout(this._rebuildTimer);
        }

        this._rebuildTimer = setTimeout(() => {
            this._rebuildTimer = null;
            this.CARD_FUSE = CreateCardFuse(this.INDEXED_CARDS);
        }, FUSE_REBUILD_DEBOUNCE_MS);
        this._rebuildTimer.unref?.();
    }

    static HandleChange(change) {
        const changed = ApplyCollectionChange(this.CARDS, CardEntity, change);
        if (!changed) return false;

        const id = change.documentKey?._id;
        const idx = this.INDEXED_CARDS.findIndex(entry => entry.card.Id === id);

        if (change.operationType === 'delete' || !change.fullDocument || change.fullDocument.Deleted === true) {
            this.CARD_MAP.delete(id);
            if (idx !== -1) this.INDEXED_CARDS.splice(idx, 1);
        }
        else {
            const card = this.CARDS.find(c => c.Id === id);
            this.CARD_MAP.set(id, card);
            const indexed = IndexCard(card);
            if (idx !== -1) this.INDEXED_CARDS[idx] = indexed;
            else this.INDEXED_CARDS.push(indexed);
        }

        this.ScheduleFuseRebuild();
        return true;
    }

    static async EnsureLoaded() {
        if (this.CARDS.length === 0) {
            await this.RetrieveAllCards();
        }
    }

    static async AddQuery(card) {
        const collection = await GetMongoCollection(MONGO_DATABASE, CardEntity.COLLECTION);
        await collection.updateOne({ _id: card.Id }, { $inc: { Queries: 1 } });

        const cached = this.CARD_MAP.get(card.Id);
        if (cached) {
            cached.Queries = (cached.Queries ?? 0) + 1;
        }
    }

    static async FindFaces(card) {
        await this.EnsureLoaded();

        let baseId = GetBaseId(card);

        if (card.Id.length === baseId.length) return null;

        let results = this.CARDS
            .filter(x => x.Official === card.Official && (x.Id ?? '').includes(baseId))
            .sort((a, b) => (a.Id ?? '').localeCompare(b.Id ?? ''));

        return results.length > 1 ? results : null;
    }

    static async FindElements(card) {
        await this.EnsureLoaded();

        if (!card.GroupId) return null;

        let groupRegex = SafeRegex(card.GroupId, 'i');
        let results = this.CARDS
            .filter(x => x.Official === card.Official && x.GroupId && groupRegex.test(x.GroupId))
            .sort((a, b) => (a.Id ?? '').localeCompare(b.Id ?? ''));

        return results.length > 1 ? results : null;
    }

    static async FindFacesAndElements(card) {
        let collection = new NavigationCollection();

        if (card.GroupId) {
            let group = GroupDao.GROUPS.find(x => x.Id === card.GroupId);

            collection.tag = group?.Type === 'Composition' ? 'Component' : 'Stage';

            let elements = await this.FindElements(card);
            
            if (elements) {
                for (let element of elements) {
                    collection.cards.push(element);

                    let collectionEntry = {
                        cardId: element.Id,
                        faces: null
                    };

                    let baseId = GetBaseId(element);

                    if (element.Id.length != baseId.length) collectionEntry.faces = elements.filter(x => x.Id.includes(baseId)).map(x => x.Id);

                    collection.elements.push(collectionEntry);
                }
                
                let currentElement = collection.elements.find(x => x.cardId === card.Id);

                if (currentElement?.faces) collection.faces = currentElement.faces;

                return collection;
            }
            else {
                let faces = await this.FindFaces(card);

                if (faces) {
                    for (let face of faces) {
                        collection.cards.push(face);
                        collection.faces.push(face.Id);
                    }

                    return collection;
                }
            }
        }
        else {
            let faces = await this.FindFaces(card);

            if (faces) {
                for (let face of faces) {
                    collection.cards.push(face);
                    collection.faces.push(face.Id);
                }

                return collection;
            }
        }

        collection.cards.push(card);
        
        return collection;
    }

    static async RetrieveByName(terms, origin) {
        await this.EnsureLoaded();

        return SearchCardsByName(this.INDEXED_CARDS, this.CARD_FUSE, terms, origin);
    }

    static async RetrieveByCollection(collectionEntity, type) {
        await this.EnsureLoaded();

        let idField = `${type}Id`;
        let results = this.CARDS.filter(card =>
            card.Official === collectionEntity.Official &&
            (card.Printings ?? []).some(x => x[idField] === collectionEntity.Id)
        );

        if (results.length > 0) {
            results.sort((a, b) => {
                let artificialIdA = a.Printings.find(x => x[idField] === collectionEntity.Id).ArtificialId;
                let artificialIdB = b.Printings.find(x => x[idField] === collectionEntity.Id).ArtificialId;

                if (artificialIdA > artificialIdB) return 1;
                else if (artificialIdA < artificialIdB) return -1;
                else return 0;
            });

            return BuildCollectionFromBatch(results);
        }
        else {
            return null;
        }
    }

    static async RetrieveByIdList(ids) {
        await this.EnsureLoaded();

        let results = [];

        for (let id of ids) {
            let card = this.CARD_MAP.get(id);
            if (card) results.push(card);
        }

        return results.length > 0 ? results : null;
    }

    static async RetrieveRandomCard(encounter = false, classifications = null, omitIdentityLocking = false, omitLinked = false) {
        await this.EnsureLoaded();

        const campaignSets = new Set(SetDao.CAMPAIGN_SET_IDS);
        const identityLockRegex = /Play only if your identity has/i;
        const linkedRegex = /\bLinked\s*\(/i;

        const pool = this.CARDS.filter(card => {
            if (!card.Official || card.Incomplete) return false;
            if ((card.Printings ?? []).some(p => campaignSets.has(p.SetId))) return false;

            if (encounter) {
                if (card.Classification !== 'Encounter') return false;
            }
            else if (classifications) {
                if (!classifications.includes(card.Classification)) return false;
            }
            else {
                if (card.Classification === 'Encounter') return false;
            }

            if (omitIdentityLocking && identityLockRegex.test(card.Rules ?? '')) {
                return false;
            }

            if (omitLinked && linkedRegex.test(card.Rules ?? '')) {
                return false;
            }

            return true;
        });

        if (pool.length === 0) return null;

        return pool[Math.floor(Math.random() * pool.length)];
    }

    static async RetrieveWithFilters(filters = {}) {
        await this.EnsureLoaded();

        const {
            origin = ALL,
            author = null,
            boost = null,
            classification = null,
            cost = null,
            excludeCampaign = false,
            incomplete = null,
            name = null,
            pack = null,
            resource = null,
            set = null,
            text = null,
            traits = null,
            type = null,
        } = filters;

        let pool = this.INDEXED_CARDS;

        if (name) {
            if (!/[a-z0-9]/i.test(name)) return [];

            const nameMatches = SearchCardsByName(this.INDEXED_CARDS, this.CARD_FUSE, name, origin);
            const matchedIds = new Set(nameMatches.map(card => card.Id));
            pool = this.INDEXED_CARDS.filter(entry => matchedIds.has(entry.card.Id));
        }

        return FilterCards(
            pool,
            { origin, author, boost, classification, cost, excludeCampaign, incomplete, pack, resource, set, text, traits, type },
            SetDao.CAMPAIGN_SET_IDS
        );
    }

    static async RetrieveWithAdvancedQueryLanguage(input) {
        await this.EnsureLoaded();

        return EvaluateAdvancedQueryLanguage(this.INDEXED_CARDS, input);
    }
}

module.exports = { CardDao }
