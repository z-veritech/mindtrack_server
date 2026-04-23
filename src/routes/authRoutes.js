const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const sharp = require("sharp");
const { z, ZodError } = require("zod");
const User = require("../models/User");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files are allowed."));
  },
});
const uploadsDir = path.join(__dirname, "..", "..", "uploads", "profile");
fs.mkdirSync(uploadsDir, { recursive: true });

const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(6),
  portal: z.enum(["student", "admin"]).optional(),
});

const registerSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters."),
  email: z.email(),
  password: z.string().min(6, "Password must be at least 6 characters."),
  dob: z.string().min(1, "DOB is required."),
  gender: z.enum(["male", "female", "other", "prefer_not_to_say"]),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required."),
  newPassword: z.string().min(6, "New password must be at least 6 characters."),
});
const changeNameSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters."),
});
const changeEmailSchema = z.object({
  email: z.email(),
});
const profileSchema = z.object({
  name: z.string().min(2),
  email: z.email(),
  profilePicture: z.string().optional(),
  dob: z.string().optional(),
  gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional(),
});

const formatValidationError = (error) => {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    if (!issue) return "Invalid input. Please check your details.";
    const field = issue.path?.length ? `${issue.path.join(".")}: ` : "";
    return `${field}${issue.message}`;
  }
  return error.message || "Request failed.";
};

const createToken = (user) =>
  jwt.sign(
    { id: user._id.toString(), role: user.role, email: user.email, name: user.name },
    process.env.JWT_SECRET || "dev-secret",
    { expiresIn: "7d" }
  );

router.post("/register", async (req, res) => {
  try {
    const payload = registerSchema.parse(req.body);
    const exists = await User.findOne({ email: payload.email.toLowerCase() });
    if (exists) return res.status(409).json({ message: "Email already registered." });

    const hashedPassword = await bcrypt.hash(payload.password, 10);
    const user = await User.create({
      name: payload.name,
      email: payload.email,
      password: hashedPassword,
      dob: payload.dob ? new Date(payload.dob) : undefined,
      gender: payload.gender,
    });
    return res.status(201).json({
      token: createToken(user),
      user: {
        name: user.name,
        email: user.email,
        role: user.role,
        profilePicture: user.profilePicture || "",
        dob: user.dob,
        gender: user.gender,
      },
    });
  } catch (error) {
    return res.status(400).json({ message: formatValidationError(error) });
  }
});

router.post("/change-password", requireAuth, async (req, res) => {
  try {
    const payload = changePasswordSchema.parse(req.body);
    if (payload.newPassword === payload.currentPassword) {
      return res.status(400).json({ message: "New password must be different from your current password." });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });

    const match = await bcrypt.compare(payload.currentPassword, user.password);
    if (!match) return res.status(401).json({ message: "Current password is incorrect." });

    user.password = await bcrypt.hash(payload.newPassword, 10);
    await user.save();

    return res.status(200).json({ message: "Password updated successfully." });
  } catch (error) {
    return res.status(400).json({ message: formatValidationError(error) });
  }
});

router.post("/change-name", requireAuth, async (req, res) => {
  try {
    const payload = changeNameSchema.parse(req.body);
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    user.name = payload.name.trim();
    await user.save();
    return res.status(200).json({ message: "Name updated successfully.", user: { name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    return res.status(400).json({ message: formatValidationError(error) });
  }
});

router.post("/change-email", requireAuth, async (req, res) => {
  try {
    const payload = changeEmailSchema.parse(req.body);
    const email = payload.email.toLowerCase();
    const taken = await User.findOne({ email, _id: { $ne: req.user.id } });
    if (taken) return res.status(409).json({ message: "Email already in use." });
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    user.email = email;
    await user.save();
    return res.status(200).json({ message: "Email updated successfully.", user: { name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    return res.status(400).json({ message: formatValidationError(error) });
  }
});

router.get("/profile", requireAuth, async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).json({ message: "User not found." });
  return res.json({
    name: user.name,
    email: user.email,
    profilePicture: user.profilePicture || "",
    dob: user.dob,
    gender: user.gender || "prefer_not_to_say",
    role: user.role,
  });
});

router.put("/profile", requireAuth, async (req, res) => {
  try {
    const payload = profileSchema.parse(req.body);
    const email = payload.email.toLowerCase();
    const taken = await User.findOne({ email, _id: { $ne: req.user.id } });
    if (taken) return res.status(409).json({ message: "Email already in use." });
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    user.name = payload.name.trim();
    user.email = email;
    user.profilePicture = payload.profilePicture || "";
    user.dob = payload.dob ? new Date(payload.dob) : undefined;
    if (payload.gender) user.gender = payload.gender;
    await user.save();
    return res.json({
      message: "Profile updated successfully.",
      user: {
        name: user.name,
        email: user.email,
        role: user.role,
        profilePicture: user.profilePicture || "",
        dob: user.dob,
        gender: user.gender,
      },
    });
  } catch (error) {
    return res.status(400).json({ message: formatValidationError(error) });
  }
});

router.post("/upload-profile-picture", requireAuth, upload.single("profilePicture"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: "Profile picture file is required." });
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });

    const prev = user.profilePicture || "";
    if (prev.startsWith("/uploads/profile/")) {
      const prevBase = path.basename(prev);
      if (prevBase && !prevBase.includes("..")) {
        try {
          await fs.promises.unlink(path.join(uploadsDir, prevBase));
        } catch (e) {
          if (e.code !== "ENOENT") console.error("Old profile picture delete:", e.message);
        }
      }
    }

    const filename = `${user._id}-${Date.now()}.webp`;
    const outputPath = path.join(uploadsDir, filename);

    await sharp(req.file.buffer)
      .resize(320, 320, { fit: "cover", position: "centre" })
      .webp({ quality: 88 })
      .toFile(outputPath);

    user.profilePicture = `/uploads/profile/${filename}`;
    await user.save();

    return res.json({
      message: "Profile picture uploaded successfully.",
      user: {
        name: user.name,
        email: user.email,
        role: user.role,
        profilePicture: user.profilePicture,
        dob: user.dob,
        gender: user.gender,
      },
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Unable to upload profile picture." });
  }
});

router.delete("/profile-picture", requireAuth, async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).json({ message: "User not found." });

  const pic = user.profilePicture || "";
  if (pic.startsWith("/uploads/profile/")) {
    const basename = path.basename(pic);
    if (basename && !basename.includes("..")) {
      try {
        await fs.promises.unlink(path.join(uploadsDir, basename));
      } catch (e) {
        if (e.code !== "ENOENT") console.error("Profile picture delete:", e.message);
      }
    }
  }

  user.profilePicture = "";
  await user.save();

  return res.json({
    message: "Profile picture removed.",
    user: {
      name: user.name,
      email: user.email,
      role: user.role,
      profilePicture: "",
      dob: user.dob,
      gender: user.gender,
    },
  });
});

router.post("/login", async (req, res) => {
  try {
    const payload = loginSchema.parse(req.body);
    const user = await User.findOne({ email: payload.email.toLowerCase() });
    if (!user) return res.status(401).json({ message: "Invalid credentials." });

    const isValid = await bcrypt.compare(payload.password, user.password);
    if (!isValid) return res.status(401).json({ message: "Invalid credentials." });

    if (payload.portal === "admin" && !["admin", "super_admin"].includes(user.role)) {
      return res.status(403).json({ message: "Admin access required for this login." });
    }
    if (payload.portal === "student" && user.role !== "student") {
      return res.status(403).json({ message: "Student access required for this login." });
    }

    return res.status(200).json({
      token: createToken(user),
      user: {
        name: user.name,
        email: user.email,
        role: user.role,
        profilePicture: user.profilePicture || "",
        dob: user.dob,
        gender: user.gender || "prefer_not_to_say",
      },
    });
  } catch (error) {
    return res.status(400).json({ message: formatValidationError(error) });
  }
});

module.exports = router;
