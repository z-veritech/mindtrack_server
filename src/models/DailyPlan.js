const mongoose = require("mongoose");

const dailyPlanSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    input: {
      subjects: [{ type: String }],
      deadlines: [{ type: String }],
      availableHours: { type: Number, min: 1, max: 16 },
    },
    schedule: [
      {
        slot: String,
        task: String,
        intensity: { type: String, enum: ["light", "deep"] },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model("DailyPlan", dailyPlanSchema);
