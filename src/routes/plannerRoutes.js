const express = require("express");
const { z } = require("zod");
const Task = require("../models/Task");
const MoodEntry = require("../models/MoodEntry");
const StressEntry = require("../models/StressEntry");
const SleepEntry = require("../models/SleepEntry");
const DailyPlan = require("../models/DailyPlan");
const Subject = require("../models/Subject");
const User = require("../models/User");
const { calculateStressFromAnswers, getStressSuggestion } = require("../utils/stress");

const router = express.Router();

const taskSchema = z.object({
  title: z.string().min(2),
  subject: z.string().optional(),
  difficulty: z.enum(["light", "heavy"]).default("light"),
  studyHours: z.number().min(0).max(16).default(1),
  dueDate: z.string().optional(),
});

const moodSchema = z.object({
  entryDate: z.string().optional(),
  score: z.number().min(1).max(5),
  emoji: z.string().optional(),
  tags: z.array(z.string()).optional(),
  note: z.string().optional(),
});

const stressSchema = z.object({
  entryDate: z.string().optional(),
  answers: z.array(z.number().min(1).max(10)).min(5).max(10),
});

const sleepSchema = z.object({
  entryDate: z.string().optional(),
  hours: z.number().min(0).max(16),
  quality: z.number().min(1).max(5).default(3),
  note: z.string().optional(),
});

function parseAndValidateEntryDate(rawEntryDate) {
  const isoDate = rawEntryDate || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    throw new Error("Entry date must be a valid date in YYYY-MM-DD format.");
  }
  const entryDate = new Date(`${isoDate}T00:00:00.000Z`);
  const todayIso = new Date().toISOString().slice(0, 10);
  const today = new Date(`${todayIso}T00:00:00.000Z`);
  if (entryDate > today) {
    throw new Error("Future date is not allowed. Maximum date is today.");
  }
  return entryDate;
}

const planSchema = z.object({
  subjects: z.array(z.string()).min(1),
  days: z.array(z.string()).optional(),
  deadlines: z.array(z.string()).optional(),
  availableHours: z.number().min(1).max(16),
});

const subjectSchema = z.object({
  name: z.string().min(2).max(80),
});

const requireAdmin = (req, res, next) => {
  if (!["admin", "super_admin"].includes(req.user.role)) {
    return res.status(403).json({ message: "Admin access required." });
  }
  return next();
};

const parsePagination = (query) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
};

const dayIso = (value) => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};

const startOfWeekIso = (dateLike) => {
  const d = new Date(dateLike);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
};

function evaluateMentalCondition({ avgMood, avgStress, avgSleep, completionRate }) {
  const moodPct = Math.max(0, Math.min(100, (avgMood / 5) * 100));
  const stressPct = Math.max(0, Math.min(100, 100 - avgStress));
  const sleepPct = Math.max(0, Math.min(100, (avgSleep / 8) * 100));
  const taskPct = Math.max(0, Math.min(100, completionRate));
  const score = Math.round((moodPct * 0.3) + (stressPct * 0.3) + (sleepPct * 0.2) + (taskPct * 0.2));

  if (score >= 80) {
    return {
      score,
      level: "thriving",
      icon: "sparkles",
      headline: "You are mentally thriving this week.",
      message: "High mood, good rest, and steady execution. Keep your current rhythm.",
    };
  }
  if (score >= 62) {
    return {
      score,
      level: "stable",
      icon: "shield-check",
      headline: "You are stable with manageable stress.",
      message: "Good baseline. Small improvements in sleep consistency can lift your performance.",
    };
  }
  if (score >= 45) {
    return {
      score,
      level: "strained",
      icon: "battery-medium",
      headline: "You are under noticeable cognitive load.",
      message: "Reduce heavy tasks and add recovery blocks to prevent burnout.",
    };
  }
  return {
    score,
    level: "critical",
    icon: "siren",
    headline: "You are at high mental strain right now.",
    message: "Prioritize rest, simplify today's plan, and seek support where possible.",
  };
}

function buildWeeklyReflections({ tasks, moods, stressEntries, sleepEntries, plans }) {
  const allDates = [
    ...tasks.map((x) => x.createdAt),
    ...moods.map((x) => x.entryDate || x.createdAt),
    ...stressEntries.map((x) => x.entryDate || x.createdAt),
    ...sleepEntries.map((x) => x.entryDate || x.createdAt),
    ...plans.map((x) => x.createdAt),
  ]
    .map((d) => new Date(d))
    .filter((d) => !Number.isNaN(d.getTime()));

  const anchor = allDates.length ? allDates.reduce((a, b) => (a > b ? a : b)) : new Date();
  const thisWeekStart = new Date(`${startOfWeekIso(anchor)}T00:00:00.000Z`);
  const weekly = [];

  for (let w = 7; w >= 0; w -= 1) {
    const weekStart = new Date(thisWeekStart);
    weekStart.setDate(weekStart.getDate() - (w * 7));
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    weekEnd.setHours(23, 59, 59, 999);

    const inWindow = (dateLike) => {
      const d = new Date(dateLike);
      if (Number.isNaN(d.getTime())) return false;
      return d >= weekStart && d <= weekEnd;
    };

    const weekTasks = tasks.filter((t) => inWindow(t.createdAt));
    const weekCompleted = tasks.filter((t) => t.completedAt && inWindow(t.completedAt));
    const weekMood = moods.filter((m) => inWindow(m.entryDate || m.createdAt));
    const weekStress = stressEntries.filter((s) => inWindow(s.entryDate || s.createdAt));
    const weekSleep = sleepEntries.filter((s) => inWindow(s.entryDate || s.createdAt));
    const weekPlans = plans.filter((p) => inWindow(p.createdAt));

    const completionRate = weekTasks.length ? Math.round((weekCompleted.length / weekTasks.length) * 100) : 0;
    const avgMood = weekMood.length ? Number((weekMood.reduce((a, b) => a + (b.score || 0), 0) / weekMood.length).toFixed(2)) : 3;
    const avgStress = weekStress.length ? Number((weekStress.reduce((a, b) => a + (b.score || 0), 0) / weekStress.length).toFixed(2)) : 40;
    const avgSleep = weekSleep.length ? Number((weekSleep.reduce((a, b) => a + (b.hours || 0), 0) / weekSleep.length).toFixed(2)) : 6.8;
    const mental = evaluateMentalCondition({ avgMood, avgStress, avgSleep, completionRate });

    const wins = [];
    if (completionRate >= 65) wins.push("Strong task follow-through");
    if (avgMood >= 3.8) wins.push("Healthy positive mood trend");
    if (avgSleep >= 7) wins.push("Solid sleep consistency");
    if (weekPlans.length >= 3) wins.push("Proactive planning habits");
    if (!wins.length) wins.push("You kept tracking data consistently");

    const concerns = [];
    if (avgStress >= 70) concerns.push("High stress pressure");
    if (avgSleep < 6) concerns.push("Insufficient sleep recovery");
    if (completionRate < 45) concerns.push("Execution dropped this week");
    if (avgMood <= 2.5) concerns.push("Low mood signals detected");
    if (!concerns.length) concerns.push("No major warning signals");

    const suggestion =
      avgStress >= 70 || avgMood <= 2.5
        ? "Use recovery mode: schedule 30-40% lighter tasks and add short reset breaks."
        : completionRate < 50
          ? "Shrink goals into smaller actionable tasks and focus on one priority block at a time."
          : avgSleep < 6.5
            ? "Improve sleep hygiene: fixed bedtime, reduced late caffeine, and screen-off wind-down."
            : "Maintain your rhythm and increase one deep-work block for growth.";

    weekly.push({
      weekLabel: `${dayIso(weekStart)} to ${dayIso(weekEnd)}`,
      weekStart: dayIso(weekStart),
      weekEnd: dayIso(weekEnd),
      counts: {
        taskCreated: weekTasks.length,
        taskCompleted: weekCompleted.length,
        moodEntries: weekMood.length,
        stressEntries: weekStress.length,
        sleepEntries: weekSleep.length,
        plansGenerated: weekPlans.length,
      },
      metrics: { completionRate, avgMood, avgStress, avgSleep },
      mentalCondition: mental,
      wins,
      concerns,
      suggestion,
    });
  }

  return weekly;
}

router.get("/tasks", async (req, res) => {
  const tasks = await Task.find({ userId: req.user.id }).sort({ createdAt: -1 });
  res.json(tasks);
});

router.post("/tasks", async (req, res) => {
  try {
    const payload = taskSchema.parse(req.body);
    const task = await Task.create({
      userId: req.user.id,
      title: payload.title,
      subject: payload.subject || "General",
      difficulty: payload.difficulty,
      studyHours: payload.studyHours,
      dueDate: payload.dueDate ? new Date(payload.dueDate) : undefined,
    });
    res.status(201).json(task);
  } catch (error) {
    res.status(400).json({ message: error.message || "Invalid task payload." });
  }
});

router.patch("/tasks/:taskId/toggle", async (req, res) => {
  const task = await Task.findOne({ _id: req.params.taskId, userId: req.user.id });
  if (!task) return res.status(404).json({ message: "Task not found." });
  task.completed = !task.completed;
  task.completedAt = task.completed ? new Date() : null;
  await task.save();
  return res.json(task);
});

router.patch("/tasks/:taskId/complete", async (req, res) => {
  const task = await Task.findOne({ _id: req.params.taskId, userId: req.user.id });
  if (!task) return res.status(404).json({ message: "Task not found." });
  if (!task.completed) {
    task.completed = true;
    task.completedAt = new Date();
    await task.save();
  }
  return res.json(task);
});

router.patch("/tasks/:taskId/uncomplete", async (req, res) => {
  const task = await Task.findOne({ _id: req.params.taskId, userId: req.user.id });
  if (!task) return res.status(404).json({ message: "Task not found." });
  if (!task.completed) return res.status(400).json({ message: "Task is not completed." });
  if (!task.completedAt) {
    task.completed = false;
    task.completedAt = null;
    await task.save();
    return res.json(task);
  }
  const completed = new Date(task.completedAt);
  if (Number.isNaN(completed.getTime())) {
    task.completed = false;
    task.completedAt = null;
    await task.save();
    return res.json(task);
  }
  const now = new Date();
  if (completed.getFullYear() !== now.getFullYear() || completed.getMonth() !== now.getMonth()) {
    return res.status(403).json({ message: "Undo is only available for tasks completed in the current calendar month." });
  }
  task.completed = false;
  task.completedAt = null;
  await task.save();
  return res.json(task);
});

router.post("/tasks/reschedule-missed", async (req, res) => {
  const now = new Date();
  const missed = await Task.find({
    userId: req.user.id,
    completed: false,
    dueDate: { $lt: now },
  });
  for (const task of missed) {
    const base = task.dueDate || now;
    const next = new Date(base);
    next.setDate(next.getDate() + 1);
    task.dueDate = next;
    task.stressAdjusted = true;
    await task.save();
  }
  res.json({ moved: missed.length });
});

router.post("/mood", async (req, res) => {
  try {
    const payload = moodSchema.parse(req.body);
    const entryDate = parseAndValidateEntryDate(payload.entryDate);
    const exists = await MoodEntry.findOne({ userId: req.user.id, entryDate });
    if (exists) return res.status(400).json({ message: "Mood entry already exists for this date." });
    const entry = await MoodEntry.create({ ...payload, entryDate, userId: req.user.id });
    res.status(201).json(entry);
  } catch (error) {
    res.status(400).json({ message: error.message || "Invalid mood payload." });
  }
});

router.get("/mood", async (req, res) => {
  const entries = await MoodEntry.find({ userId: req.user.id }).sort({ createdAt: -1 });
  res.json(entries);
});

router.post("/stress", async (req, res) => {
  try {
    const payload = stressSchema.parse(req.body);
    const entryDate = parseAndValidateEntryDate(payload.entryDate);
    const exists = await StressEntry.findOne({ userId: req.user.id, entryDate });
    if (exists) return res.status(400).json({ message: "Stress entry already exists for this date." });
    const result = calculateStressFromAnswers(payload.answers);
    const entry = await StressEntry.create({
      userId: req.user.id,
      entryDate,
      answers: payload.answers,
      score: result.score,
      level: result.level,
    });

    const suggestion = getStressSuggestion(result.level);
    const pendingTasks = await Task.find({ userId: req.user.id, completed: false });
    const adjustedCount = result.level === "high" ? Math.ceil(pendingTasks.length * 0.3) : 0;

    for (let index = 0; index < pendingTasks.length; index += 1) {
      const task = pendingTasks[index];
      const shouldAdjust = index < adjustedCount;
      task.stressAdjusted = shouldAdjust;
      if (shouldAdjust) {
        task.studyHours = Math.max(0.5, Number((task.studyHours * suggestion.loadFactor).toFixed(1)));
      }
      await task.save();
    }

    res.status(201).json({ entry, suggestion, adjustedTasks: adjustedCount });
  } catch (error) {
    res.status(400).json({ message: error.message || "Invalid stress payload." });
  }
});

router.get("/stress", async (req, res) => {
  const entries = await StressEntry.find({ userId: req.user.id }).sort({ createdAt: -1 });
  res.json(entries);
});

router.post("/sleep", async (req, res) => {
  try {
    const payload = sleepSchema.parse(req.body);
    const entryDate = parseAndValidateEntryDate(payload.entryDate);
    const exists = await SleepEntry.findOne({ userId: req.user.id, entryDate });
    if (exists) return res.status(400).json({ message: "Sleep entry already exists for this date." });
    const entry = await SleepEntry.create({ ...payload, entryDate, userId: req.user.id });
    res.status(201).json(entry);
  } catch (error) {
    res.status(400).json({ message: error.message || "Invalid sleep payload." });
  }
});

router.get("/sleep", async (req, res) => {
  const entries = await SleepEntry.find({ userId: req.user.id }).sort({ createdAt: -1 });
  res.json(entries);
});

router.post("/daily-plan/generate", async (req, res) => {
  try {
    const payload = planSchema.parse(req.body);
    const selectedDays = payload.days?.length ? payload.days : payload.deadlines || [];
    const latestMood = await MoodEntry.findOne({ userId: req.user.id }).sort({ createdAt: -1 });
    const latestStress = await StressEntry.findOne({ userId: req.user.id }).sort({ createdAt: -1 });
    const stressHigh = latestStress?.level === "high";
    const moodLow = (latestMood?.score || 3) <= 2;
    const defaultIntensity = stressHigh || moodLow ? "light" : "deep";
    const subjects = payload.subjects;
    const schedule = [];
    const slotHours = Math.max(1, Math.floor(payload.availableHours / Math.max(1, subjects.length)));
    for (let i = 0; i < subjects.length; i += 1) {
      schedule.push({
        slot: `${9 + i * slotHours}:00 - ${9 + (i + 1) * slotHours}:00`,
        task: `Study ${subjects[i]}${selectedDays[i] ? ` (${selectedDays[i]})` : ""}`,
        intensity: i % 2 === 0 ? defaultIntensity : "light",
      });
      schedule.push({
        slot: `${9 + (i + 1) * slotHours}:00 - ${9 + (i + 1) * slotHours}:15`,
        task: "Break / Reset",
        intensity: "light",
      });
    }

    const plan = await DailyPlan.create({
      userId: req.user.id,
      input: payload,
      schedule,
    });
    res.status(201).json(plan);
  } catch (error) {
    res.status(400).json({ message: error.message || "Unable to generate plan." });
  }
});

router.get("/daily-plan", async (req, res) => {
  const plans = await DailyPlan.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(10);
  res.json(plans);
});

router.get("/subjects", async (req, res) => {
  const items = await Subject.find({ active: true }).sort({ name: 1 });
  return res.json({ items });
});

router.post("/subjects", requireAdmin, async (req, res) => {
  try {
    const payload = subjectSchema.parse(req.body);
    const normalizedName = payload.name.trim();
    const existing = await Subject.findOne({ name: new RegExp(`^${normalizedName}$`, "i") });
    if (existing && existing.active) {
      return res.status(409).json({ message: "Subject already exists." });
    }
    if (existing && !existing.active) {
      existing.active = true;
      existing.name = normalizedName;
      existing.createdBy = req.user.id;
      await existing.save();
      return res.status(200).json(existing);
    }
    const item = await Subject.create({ name: normalizedName, createdBy: req.user.id, active: true });
    return res.status(201).json(item);
  } catch (error) {
    return res.status(400).json({ message: error.message || "Invalid subject payload." });
  }
});

router.delete("/subjects/:subjectId", requireAdmin, async (req, res) => {
  const subject = await Subject.findById(req.params.subjectId);
  if (!subject) return res.status(404).json({ message: "Subject not found." });
  subject.active = false;
  await subject.save();
  return res.json({ message: "Subject removed." });
});

router.get("/admin/students", requireAdmin, async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const search = (req.query.search || "").trim();
  const filter = { role: "student" };
  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
    ];
  }
  const [total, students] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).select("name email createdAt"),
  ]);

  const items = await Promise.all(students.map(async (student) => {
    const [taskCount, moodCount, stressCount, sleepCount, planCount, latestTask, latestMood, latestStress, latestSleep, latestPlan] = await Promise.all([
      Task.countDocuments({ userId: student._id }),
      MoodEntry.countDocuments({ userId: student._id }),
      StressEntry.countDocuments({ userId: student._id }),
      SleepEntry.countDocuments({ userId: student._id }),
      DailyPlan.countDocuments({ userId: student._id }),
      Task.findOne({ userId: student._id }).sort({ createdAt: -1 }).select("createdAt"),
      MoodEntry.findOne({ userId: student._id }).sort({ createdAt: -1 }).select("createdAt"),
      StressEntry.findOne({ userId: student._id }).sort({ createdAt: -1 }).select("createdAt"),
      SleepEntry.findOne({ userId: student._id }).sort({ createdAt: -1 }).select("createdAt"),
      DailyPlan.findOne({ userId: student._id }).sort({ createdAt: -1 }).select("createdAt"),
    ]);
    const recentAt = [latestTask, latestMood, latestStress, latestSleep, latestPlan]
      .map((v) => v?.createdAt)
      .filter(Boolean)
      .sort((a, b) => new Date(b) - new Date(a))[0] || null;
    return {
      _id: student._id,
      name: student.name,
      email: student.email,
      joinedAt: student.createdAt,
      recentAt,
      taskCount,
      moodCount,
      stressCount,
      sleepCount,
      planCount,
    };
  }));

  return res.json({ items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

router.get("/admin/activities", requireAdmin, async (req, res) => {
  const { page, limit } = parsePagination(req.query);
  const students = await User.find({ role: "student" }).select("_id name email");
  const studentIds = students.map((s) => s._id);
  const studentMap = new Map(students.map((s) => [s._id.toString(), { name: s.name, email: s.email }]));
  const [tasks, moods, stress, sleep, plans] = await Promise.all([
    Task.find({ userId: { $in: studentIds } }).sort({ createdAt: -1 }).limit(120).select("userId title createdAt"),
    MoodEntry.find({ userId: { $in: studentIds } }).sort({ createdAt: -1 }).limit(120).select("userId score createdAt"),
    StressEntry.find({ userId: { $in: studentIds } }).sort({ createdAt: -1 }).limit(120).select("userId score level createdAt"),
    SleepEntry.find({ userId: { $in: studentIds } }).sort({ createdAt: -1 }).limit(120).select("userId hours quality createdAt"),
    DailyPlan.find({ userId: { $in: studentIds } }).sort({ createdAt: -1 }).limit(120).select("userId createdAt"),
  ]);

  const all = [
    ...tasks.map((t) => ({ type: "task", userId: t.userId, createdAt: t.createdAt, summary: `Task created: ${t.title}` })),
    ...moods.map((m) => ({ type: "mood", userId: m.userId, createdAt: m.createdAt, summary: `Mood logged: ${m.score}/5` })),
    ...stress.map((s) => ({ type: "stress", userId: s.userId, createdAt: s.createdAt, summary: `Stress logged: ${s.score}/100 (${s.level})` })),
    ...sleep.map((s) => ({ type: "sleep", userId: s.userId, createdAt: s.createdAt, summary: `Sleep logged: ${s.hours}h` })),
    ...plans.map((p) => ({ type: "plan", userId: p.userId, createdAt: p.createdAt, summary: "Daily plan generated" })),
  ]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const total = all.length;
  const start = (page - 1) * limit;
  const items = all.slice(start, start + limit).map((item) => ({
    ...item,
    studentName: studentMap.get(item.userId.toString())?.name || "Unknown",
    studentEmail: studentMap.get(item.userId.toString())?.email || "",
  }));

  return res.json({ items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

router.get("/dashboard", async (req, res) => {
  if (["admin", "super_admin"].includes(req.user.role)) {
    const [students, tasks, moods, stressEntries, sleepEntries, plans] = await Promise.all([
      User.find({ role: "student" }).select("_id name createdAt"),
      Task.find({}).sort({ createdAt: 1 }),
      MoodEntry.find({}).sort({ createdAt: 1 }),
      StressEntry.find({}).sort({ createdAt: 1 }),
      SleepEntry.find({}).sort({ createdAt: 1 }),
      DailyPlan.find({}).sort({ createdAt: 1 }),
    ]);
    const last7Days = [...Array(7)].map((_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      return d.toISOString().slice(0, 10);
    });
    const dayStamp = (doc) => {
      const raw = doc?.createdAt;
      if (!raw) return null;
      const d = raw instanceof Date ? raw : new Date(raw);
      if (Number.isNaN(d.getTime())) return null;
      return d.toISOString().slice(0, 10);
    };
    const allActivity = [...tasks, ...moods, ...stressEntries, ...sleepEntries, ...plans];
    const activityByDay = last7Days.map((day) => ({
      name: day.slice(5),
      activities: allActivity.filter((x) => dayStamp(x) === day).length,
    }));
    return res.json({
      stats: {
        totalStudents: students.length,
        totalTasks: tasks.length,
        totalMoodEntries: moods.length,
        totalStressEntries: stressEntries.length,
        totalSleepEntries: sleepEntries.length,
        totalPlans: plans.length,
      },
      charts: { activityByDay },
      insights: {
        topActiveStudents: students.slice(0, 5).map((s) => s.name),
      },
    });
  }
  const [tasks, moods, stressEntries, sleepEntries, plans] = await Promise.all([
    Task.find({ userId: req.user.id }).sort({ createdAt: 1 }),
    MoodEntry.find({ userId: req.user.id }).sort({ createdAt: 1 }),
    StressEntry.find({ userId: req.user.id }).sort({ createdAt: 1 }),
    SleepEntry.find({ userId: req.user.id }).sort({ createdAt: 1 }),
    DailyPlan.find({ userId: req.user.id }).sort({ createdAt: 1 }),
  ]);

  const completedTasks = tasks.filter((task) => task.completed).length;
  const pendingTasks = tasks.filter((task) => !task.completed).length;
  const completionRate = tasks.length ? Math.round((completedTasks / tasks.length) * 100) : 0;
  const currentStress = stressEntries.at(-1) || null;
  const currentMood = moods.at(-1) || null;
  const suggestion = getStressSuggestion(currentStress?.level || "low");

  const weeklyStudyHours = tasks.slice(-7).map((task, idx) => ({
    name: `D${idx + 1}`,
    hours: task.studyHours,
  }));

  const moodTrend = moods.slice(-7).map((entry, idx) => ({
    name: `D${idx + 1}`,
    mood: entry.score,
  }));

  const stressTrend = stressEntries.slice(-7).map((entry, idx) => ({
    name: `D${idx + 1}`,
    stress: entry.score,
  }));

  const stressVsStudy = tasks.slice(-7).map((task, idx) => ({
    name: `D${idx + 1}`,
    study: task.studyHours,
    stress: stressEntries[idx]?.score || 0,
  }));

  const burnoutRisk =
    (currentStress?.level === "high" && (currentMood?.score || 5) <= 2 && completionRate < 40) || false;

  const avgMood = moods.length ? moods.reduce((a, b) => a + b.score, 0) / moods.length : 3;
  const avgStress = stressEntries.length ? stressEntries.reduce((a, b) => a + b.score, 0) / stressEntries.length : 30;
  const avgStudy = tasks.length ? tasks.reduce((a, b) => a + b.studyHours, 0) / tasks.length : 2;
  const avgSleep = sleepEntries.length ? sleepEntries.reduce((a, b) => a + b.hours, 0) / sleepEntries.length : 7;
  const moodComponent = (avgMood / 5) * 30;
  const stressComponent = ((100 - avgStress) / 100) * 30;
  const studyComponent = Math.min(avgStudy / 8, 1) * 20;
  const sleepComponent = Math.min(avgSleep / 8, 1) * 20;
  const lifeBalanceScore = Math.round(moodComponent + stressComponent + studyComponent + sleepComponent);

  const heavyPending = tasks.filter((t) => !t.completed && t.difficulty === "heavy").length;
  const moodStressAdjustment =
    (currentMood?.score || 3) <= 2 && currentStress?.level === "high"
      ? {
          mode: "recovery",
          message: "Mood low + stress high detected. Reduce workload and focus on light tasks.",
          recommendedLightTasks: heavyPending,
        }
      : (currentMood?.score || 3) >= 4
        ? {
            mode: "deep-focus",
            message: "Mood is positive. Increase deep work blocks on priority subjects.",
            recommendedLightTasks: 0,
          }
        : {
            mode: "balanced",
            message: "Maintain balanced plan with periodic breaks.",
            recommendedLightTasks: Math.ceil(heavyPending * 0.3),
          };

  const burnoutScoreRaw = Math.round((avgStress * 0.45) + ((5 - avgMood) * 15) + ((100 - completionRate) * 0.25));
  const burnoutScore = Math.max(0, Math.min(100, burnoutScoreRaw));
  const burnoutAlert = burnoutScore >= 65;
  const overstudyAlert = avgStudy >= 8;

  const patternInsights = [];
  if (overstudyAlert) patternInsights.push("You are averaging high study hours; consider recovery blocks.");
  if (currentStress?.level === "high") patternInsights.push("Stress spikes are affecting productivity.");
  if ((currentMood?.score || 0) <= 2) patternInsights.push("Low mood trend detected. Use 1-minute reset and light plan.");
  if (!patternInsights.length) patternInsights.push("Your current pattern is stable. Keep consistency.");

  const weeklyReflection = {
    wins: completionRate >= 60 ? "Good task consistency this week." : "You started building consistency.",
    struggles: burnoutAlert ? "High stress with low mood/productivity signs." : "Minor stress fluctuations.",
    improvement: moodStressAdjustment.message,
  };
  const weeklyReflections = buildWeeklyReflections({ tasks, moods, stressEntries, sleepEntries, plans });
  const latestWeekly = weeklyReflections.at(-1) || null;
  const mentalCondition = latestWeekly?.mentalCondition || evaluateMentalCondition({ avgMood, avgStress, avgSleep, completionRate });

  res.json({
    stats: {
      taskCount: tasks.length,
      pendingTaskCount: pendingTasks,
      completionRate,
      currentStress,
      currentMood,
      burnoutRisk,
      burnoutScore,
      burnoutAlert,
      lifeBalanceScore,
      overstudyAlert,
      moodStressAdjustment,
    },
    charts: {
      weeklyStudyHours,
      moodTrend,
      stressTrend,
      stressVsStudy,
    },
    suggestion,
    insights: {
      patternInsights,
      weeklyReflection,
      weeklyReflections,
      currentWeekReflection: latestWeekly,
      mentalCondition,
    },
  });
});

module.exports = router;
