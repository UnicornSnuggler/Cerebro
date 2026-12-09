const { ArtistEntity } = require('../models/artistEntity');
const { LoadCollectionEntities, ApplyCollectionChange } = require('../utilities/mongoHelper');
const { SafeRegex } = require('../utilities/searchHelper');

class ArtistDao {
    constructor() { }

    static ARTISTS = [];

    static async UpdateArtistList() {
        console.log(`Starting to load artists from the database...`);

        this.ARTISTS = await LoadCollectionEntities(ArtistEntity.COLLECTION, ArtistEntity);

        console.log(`Loaded ${this.ARTISTS.length} total artists from the database!\n`);
    }

    static HandleChange(change) {
        return ApplyCollectionChange(this.ARTISTS, ArtistEntity, change);
    }

    static async RetrieveWithFilters(id = null, name = null) {
        if (this.ARTISTS.length === 0) {
            await this.UpdateArtistList();
        }

        const idRegex = id ? SafeRegex(id, 'i') : null;
        const nameRegex = name ? SafeRegex(name, 'i') : null;

        return this.ARTISTS.filter(artist => {
            if (idRegex && !idRegex.test(artist.Id ?? '')) return false;
            if (nameRegex && !nameRegex.test(artist.Name ?? '')) return false;
            return true;
        });
    }
}

module.exports = { ArtistDao }
