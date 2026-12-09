const { RuleEntity } = require('../models/ruleEntity');
const { GetMongoCollection, LoadCollectionEntities, ApplyCollectionChange, MONGO_DATABASE } = require('../utilities/mongoHelper');
const { IndexRule, CreateRuleFuse, SearchRulesByTerm } = require('../utilities/searchHelper');

const FUSE_REBUILD_DEBOUNCE_MS = 1500;

class RuleDao {
    constructor() { }

    static RULES = [];
    static INDEXED_RULES = [];
    static RULE_MAP = new Map();
    static KEYWORDS_AND_ICONS = [];
    static RULE_FUSE = null;
    static _rebuildTimer = null;

    static RefreshDerivedLists() {
        this.KEYWORDS_AND_ICONS = this.RULES
            .filter(rule => rule.Type === 'Keyword' || rule.Type === 'Scheme Icon')
            .sort((a, b) => (a.Id ?? '').localeCompare(b.Id ?? ''));
    }

    static RebuildIndexes() {
        this.RULE_MAP = new Map();
        this.INDEXED_RULES = [];

        for (const rule of this.RULES) {
            this.RULE_MAP.set(rule.Id, rule);
            this.INDEXED_RULES.push(IndexRule(rule));
        }

        this.RULE_FUSE = CreateRuleFuse(this.INDEXED_RULES);
        this.RefreshDerivedLists();
    }

    static ScheduleFuseRebuild() {
        if (this._rebuildTimer) {
            clearTimeout(this._rebuildTimer);
        }

        this._rebuildTimer = setTimeout(() => {
            this._rebuildTimer = null;
            this.RULE_FUSE = CreateRuleFuse(this.INDEXED_RULES);
        }, FUSE_REBUILD_DEBOUNCE_MS);
        this._rebuildTimer.unref?.();
    }

    static async RetrieveAllRules() {
        console.log(`Starting to load rules from the database...`);

        this.RULES = await LoadCollectionEntities(RuleEntity.COLLECTION, RuleEntity);
        this.RebuildIndexes();

        console.log(` - Found ${this.RULES.filter(x => x.Official).length} official rules in the database...`);
        console.log(` - Found ${this.RULES.filter(x => !x.Official).length} unofficial rules in the database...`);
        console.log(` - Extracted ${this.KEYWORDS_AND_ICONS.length} keywords and scheme icons...`);
        console.log(`Loaded ${this.RULES.length} total rules from the database!\n`);
    }

    static async RetrieveKeywordsAndSchemeIcons() {
        await this.RetrieveAllRules();
    }

    static HandleChange(change) {
        const changed = ApplyCollectionChange(this.RULES, RuleEntity, change);
        if (!changed) return false;

        const id = change.documentKey?._id;
        const idx = this.INDEXED_RULES.findIndex(entry => entry.rule.Id === id);

        if (change.operationType === 'delete' || !change.fullDocument || change.fullDocument.Deleted === true) {
            this.RULE_MAP.delete(id);
            if (idx !== -1) this.INDEXED_RULES.splice(idx, 1);
        }
        else {
            const rule = this.RULES.find(r => r.Id === id);
            this.RULE_MAP.set(id, rule);
            const indexed = IndexRule(rule);
            if (idx !== -1) this.INDEXED_RULES[idx] = indexed;
            else this.INDEXED_RULES.push(indexed);
        }

        this.RefreshDerivedLists();
        this.ScheduleFuseRebuild();
        return true;
    }

    static async EnsureLoaded() {
        if (this.RULES.length === 0) {
            await this.RetrieveAllRules();
        }
    }

    static async AddQuery(rule) {
        const collection = await GetMongoCollection(MONGO_DATABASE, RuleEntity.COLLECTION);
        await collection.updateOne({ _id: rule.Id }, { $inc: { Queries: 1 } });

        const cached = this.RULE_MAP.get(rule.Id);
        if (cached) {
            cached.Queries = (cached.Queries ?? 0) + 1;
        }
    }

    static async RetrieveByTerm(terms, origin) {
        await this.EnsureLoaded();

        return SearchRulesByTerm(this.INDEXED_RULES, this.RULE_FUSE, terms, origin);
    }
}

module.exports = { RuleDao }
