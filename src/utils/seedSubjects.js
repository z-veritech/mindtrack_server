const Subject = require("../models/Subject");

const DEFAULT_SUBJECTS = [
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "English",
  "Computer Science",
  "Data Structures",
  "Algorithms",
  "Database Systems",
  "Operating Systems",
  "Networks",
  "Software Engineering",
  "Web Development",
  "Artificial Intelligence",
  "Machine Learning",
  "Statistics",
  "Economics",
  "Accounting",
  "Business Studies",
  "Psychology",
  "Sociology",
  "History",
  "Geography",
  "Political Science",
  "Environmental Science",
];

async function seedDefaultSubjects() {
  const existingCount = await Subject.countDocuments();
  if (existingCount > 0) return;
  await Subject.insertMany(DEFAULT_SUBJECTS.map((name) => ({ name, active: true })));
  console.log(`Seeded ${DEFAULT_SUBJECTS.length} default subjects.`);
}

module.exports = { seedDefaultSubjects };
