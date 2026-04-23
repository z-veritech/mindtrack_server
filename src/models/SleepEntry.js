const mongoose = require("mongoose");

const sleepEntrySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    entryDate: { type: Date, required: true },
    hours: { type: Number, required: true, min: 0, max: 16 },
    quality: { type: Number, min: 1, max: 5, default: 3 },
    note: { type: String, trim: true },
  },
  { timestamps: true }
);

sleepEntrySchema.index(
  { userId: 1, entryDate: 1 },
  { unique: true, partialFilterExpression: { entryDate: { $type: "date" } } }
);

module.exports = mongoose.model("SleepEntry", sleepEntrySchema);
