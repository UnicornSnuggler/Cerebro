class BaseEntity {
    constructor (document) {
        this.Deleted = document.Deleted;
        this.Id = document._id;
    }
}

module.exports = { BaseEntity }