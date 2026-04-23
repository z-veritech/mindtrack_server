const dotenv = require("dotenv");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { connectDB } = require("../config/db");
const User = require("../models/User");

dotenv.config();

const demoUsers = [
  {
    name: "Super Admin",
    email: "superadmin@demo.com",
    password: "SuperAdmin@123",
    role: "super_admin",
  },
  {
    name: "Ava Johnson",
    email: "student1@demo.com",
    password: "Student@123",
    role: "student",
  },
  {
    name: "Liam Brown",
    email: "student2@demo.com",
    password: "Student@123",
    role: "student",
  },
  {
    name: "Sophia Davis",
    email: "student3@demo.com",
    password: "Student@123",
    role: "student",
  },
  {
    name: "Noah Miller",
    email: "student4@demo.com",
    password: "Student@123",
    role: "student",
  },
  {
    name: "Mia Wilson",
    email: "student5@demo.com",
    password: "Student@123",
    role: "student",
  },
];

const seedUsers = async () => {
  try {
    await connectDB();

    for (const user of demoUsers) {
      const hashedPassword = await bcrypt.hash(user.password, 10);

      await User.findOneAndUpdate(
        { email: user.email.toLowerCase() },
        {
          name: user.name,
          email: user.email.toLowerCase(),
          password: hashedPassword,
          role: user.role,
        },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
    }

    console.log("Demo users seeded successfully.");
    console.table(
      demoUsers.map((user) => ({
        name: user.name,
        email: user.email,
        role: user.role,
        password: user.password,
      }))
    );
  } catch (error) {
    console.error("Failed to seed users:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

seedUsers();
