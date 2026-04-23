const mongoose = require("mongoose");

const stressEntrySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    entryDate: { type: Date, required: true },
    answers: [{ type: Number, min: 1, max: 10 }],
    score: { type: Number, min: 0, max: 100, required: true },
    level: { type: String, enum: ["low", "moderate", "high"], required: true },
  },
  { timestamps: true }
);

stressEntrySchema.index(
  { userId: 1, entryDate: 1 },
  { unique: true, partialFilterExpression: { entryDate: { $type: "date" } } }
);

module.exports = mongoose.model("StressEntry", stressEntrySchema);
