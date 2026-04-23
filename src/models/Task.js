const mongoose = require("mongoose");

const taskSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true },
    subject: { type: String, trim: true, default: "General" },
    difficulty: { type: String, enum: ["light", "heavy"], default: "light" },
    studyHours: { type: Number, default: 1, min: 0 },
    dueDate: { type: Date },
    completed: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
    stressAdjusted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Task", taskSchema);
