const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const path = require("path");
const { connectDB } = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const plannerRoutes = require("./routes/plannerRoutes");
const { requireAuth } = require("./middleware/auth");
const { seedDefaultSubjects } = require("./utils/seedSubjects");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const API_URL = process.env.API_URL || `http://localhost:${PORT}/api`;

const corsOrigins = () => {
  const raw = process.env.CLIENT_ORIGINS || process.env.CLIENT_ORIGIN;
  if (!raw || !String(raw).trim()) return true;
  return String(raw)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
};

app.use(
  cors({
    origin: corsOrigins(),
    credentials: false,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    optionsSuccessStatus: 204,
  }),
);
app.use(express.json());
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));

app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "mental-wellness-planner-api", apiUrl: API_URL });
});

app.use("/api/auth", authRoutes);
app.use("/api/planner", requireAuth, plannerRoutes);

connectDB()
  .then(() => {
    seedDefaultSubjects().catch((error) => {
      console.error("Subject seed failed:", error.message);
    });
    app.listen(PORT, () => {
      console.log(`Server running. API available at ${API_URL}`);
    });
  })
  .catch((error) => {
    console.error("MongoDB connection failed:", error.message);
    process.exit(1);
  });
