const mongoose = require("mongoose");

const BoardSettingsSchema = new mongoose.Schema({
    _id: String,
    size: { type: Number, required: true }
});

module.exports = mongoose.model("BoardSettings", BoardSettingsSchema);
