const mongoose = require("mongoose");

const connectDB = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    throw new Error("MONGO_URI is missing in environment.");
  }

  await mongoose.connect(uri, {
    dbName: process.env.DB_NAME || "mental-wellness-planner",
  });
  console.log("MongoDB connected.");
};

module.exports = { connectDB };
