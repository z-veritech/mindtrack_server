const dotenv = require("dotenv");
const mongoose = require("mongoose");
const { connectDB } = require("../config/db");
const User = require("../models/User");
const Task = require("../models/Task");
const MoodEntry = require("../models/MoodEntry");
const StressEntry = require("../models/StressEntry");
const SleepEntry = require("../models/SleepEntry");
const DailyPlan = require("../models/DailyPlan");
const Subject = require("../models/Subject");

dotenv.config();

const START_ISO = "2026-03-01";

const TASK_TITLES = [
  "Revise chapter notes",
  "Practice past paper set",
  "Create flashcards",
  "Solve coding exercise",
  "Group discussion prep",
  "Lab report write-up",
  "Mind map summary",
  "Vocabulary revision",
  "Presentation rehearsal",
  "Formula practice drill",
];

const MOOD_TAGS = ["motivated", "focused", "calm", "anxious", "tired", "stressed", "happy", "overwhelmed"];

const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const randPick = (arr) => arr[randInt(0, arr.length - 1)];
const toIsoDay = (d) => d.toISOString().slice(0, 10);

function startOfUtcDay(date) {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function daysInRange(startIso, endDate) {
  const days = [];
  const start = startOfUtcDay(new Date(`${startIso}T00:00:00.000Z`));
  const end = startOfUtcDay(endDate);
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(new Date(d));
  }
  return days;
}

function randomTimeWithinUtcDay(day) {
  const d = new Date(day);
  d.setUTCHours(randInt(7, 22), randInt(0, 59), randInt(0, 59), 0);
  return d;
}

function computeStressFromAnswers(answers) {
  const avg = answers.reduce((a, b) => a + b, 0) / answers.length;
  const score = Math.max(0, Math.min(100, Math.round(avg * 10)));
  const level = score <= 35 ? "low" : score <= 70 ? "moderate" : "high";
  return { score, level };
}

function randomMoodScore() {
  const roll = Math.random();
  if (roll < 0.08) return 1;
  if (roll < 0.24) return 2;
  if (roll < 0.56) return 3;
  if (roll < 0.86) return 4;
  return 5;
}

function moodEmoji(score) {
  if (score <= 1) return "😢";
  if (score <= 2) return "😟";
  if (score === 3) return "😐";
  if (score === 4) return "🙂";
  return "😀";
}

async function seedHistoricalData() {
  const end = new Date();
  const dayList = daysInRange(START_ISO, end);
  if (!dayList.length) {
    console.log("No days available for the requested range.");
    return;
  }

  const students = await User.find({ role: "student" }).select("_id name email");
  if (!students.length) {
    console.log("No student users found.");
    return;
  }

  const subjectDocs = await Subject.find({ active: true }).select("name");
  const subjects = subjectDocs.length
    ? subjectDocs.map((s) => s.name)
    : ["Mathematics", "Physics", "Chemistry", "Biology", "English"];

  const since = dayList[0];
  const until = new Date(dayList[dayList.length - 1]);
  until.setUTCHours(23, 59, 59, 999);

  let taskCreated = 0;
  let moodUpserts = 0;
  let stressUpserts = 0;
  let sleepUpserts = 0;
  let planCreated = 0;

  for (const student of students) {
    const [existingTasks, existingPlans] = await Promise.all([
      Task.find({ userId: student._id, createdAt: { $gte: since, $lte: until } }).select("createdAt"),
      DailyPlan.find({ userId: student._id, createdAt: { $gte: since, $lte: until } }).select("createdAt"),
    ]);
    const taskDaySet = new Set(existingTasks.map((t) => toIsoDay(new Date(t.createdAt))));
    const planDaySet = new Set(existingPlans.map((p) => toIsoDay(new Date(p.createdAt))));

    for (const day of dayList) {
      const dayIso = toIsoDay(day);
      const moodScore = randomMoodScore();
      const answers = Array.from({ length: 8 }, () => randInt(1, 10));
      const stress = computeStressFromAnswers(answers);
      const sleepHours = Number((4.5 + Math.random() * 5).toFixed(1));
      const sleepQuality = Math.max(1, Math.min(5, Math.round((sleepHours / 2) + (Math.random() * 1.5))));
      const moodTagCount = randInt(1, 3);
      const moodTagSet = new Set();
      while (moodTagSet.size < moodTagCount) moodTagSet.add(randPick(MOOD_TAGS));
      const dueDate = new Date(day);
      dueDate.setUTCDate(dueDate.getUTCDate() + randInt(0, 4));

      const moodUpdate = await MoodEntry.updateOne(
        { userId: student._id, entryDate: day },
        {
          $set: {
            score: moodScore,
            emoji: moodEmoji(moodScore),
            tags: [...moodTagSet],
            note: `Auto-generated historical mood log for ${dayIso}.`,
          },
          $setOnInsert: { createdAt: randomTimeWithinUtcDay(day) },
        },
        { upsert: true }
      );
      if (moodUpdate.upsertedCount || moodUpdate.modifiedCount) moodUpserts += 1;

      const stressUpdate = await StressEntry.updateOne(
        { userId: student._id, entryDate: day },
        {
          $set: {
            answers,
            score: stress.score,
            level: stress.level,
          },
          $setOnInsert: { createdAt: randomTimeWithinUtcDay(day) },
        },
        { upsert: true }
      );
      if (stressUpdate.upsertedCount || stressUpdate.modifiedCount) stressUpserts += 1;

      const sleepUpdate = await SleepEntry.updateOne(
        { userId: student._id, entryDate: day },
        {
          $set: {
            hours: sleepHours,
            quality: sleepQuality,
            note: `Auto-generated historical sleep log for ${dayIso}.`,
          },
          $setOnInsert: { createdAt: randomTimeWithinUtcDay(day) },
        },
        { upsert: true }
      );
      if (sleepUpdate.upsertedCount || sleepUpdate.modifiedCount) sleepUpserts += 1;

      if (!taskDaySet.has(dayIso)) {
        const taskCount = randInt(1, 3);
        for (let i = 0; i < taskCount; i += 1) {
          const createdAt = randomTimeWithinUtcDay(day);
          const isPast = dayIso < toIsoDay(new Date());
          const completed = isPast ? Math.random() < 0.62 : Math.random() < 0.18;
          const completedAt = completed ? new Date(createdAt.getTime() + randInt(30, 360) * 60000) : null;
          await Task.create({
            userId: student._id,
            title: `${randPick(TASK_TITLES)} (${randPick(subjects)})`,
            subject: randPick(subjects),
            difficulty: Math.random() < 0.4 ? "heavy" : "light",
            studyHours: Number((0.5 + Math.random() * 3.5).toFixed(1)),
            dueDate,
            completed,
            completedAt,
            stressAdjusted: completed ? Math.random() < 0.08 : false,
            createdAt,
            updatedAt: completedAt || createdAt,
          });
          taskCreated += 1;
        }
        taskDaySet.add(dayIso);
      }

      if (!planDaySet.has(dayIso)) {
        const selectedSubjects = [randPick(subjects), randPick(subjects), randPick(subjects)];
        const uniqueSubjects = [...new Set(selectedSubjects)];
        const availableHours = randInt(3, 8);
        const createdAt = randomTimeWithinUtcDay(day);
        await DailyPlan.create({
          userId: student._id,
          input: {
            subjects: uniqueSubjects,
            deadlines: uniqueSubjects.map((s) => `${s} target`),
            availableHours,
          },
          schedule: [
            { slot: "09:00 - 10:30", task: `Study ${uniqueSubjects[0] || "Core Subject"}`, intensity: "deep" },
            { slot: "10:30 - 10:45", task: "Break / Reset", intensity: "light" },
            { slot: "10:45 - 12:00", task: `Practice ${uniqueSubjects[1] || uniqueSubjects[0] || "Subject"}`, intensity: "light" },
            { slot: "16:00 - 17:00", task: `Revision ${uniqueSubjects[2] || uniqueSubjects[0] || "Subject"}`, intensity: "light" },
          ],
          createdAt,
          updatedAt: createdAt,
        });
        planCreated += 1;
        planDaySet.add(dayIso);
      }
    }
  }

  console.log("Historical seeding complete.");
  console.table({
    students: students.length,
    daysCovered: dayList.length,
    rangeStart: START_ISO,
    rangeEnd: toIsoDay(new Date()),
    taskCreated,
    moodUpserts,
    stressUpserts,
    sleepUpserts,
    planCreated,
  });
}

(async () => {
  try {
    await connectDB();
    await seedHistoricalData();
  } catch (error) {
    console.error("Failed to seed historical data:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
