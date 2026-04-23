const mongoose = require("mongoose");

const moodEntrySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    entryDate: { type: Date, required: true },
    score: { type: Number, required: true, min: 1, max: 5 },
    emoji: { type: String, default: "🙂" },
    tags: [{ type: String }],
    note: { type: String, trim: true },
  },
  { timestamps: true }
);

moodEntrySchema.index(
  { userId: 1, entryDate: 1 },
  { unique: true, partialFilterExpression: { entryDate: { $type: "date" } } }
);

module.exports = mongoose.model("MoodEntry", moodEntrySchema);
