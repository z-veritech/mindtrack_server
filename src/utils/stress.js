const calculateStressFromAnswers = (answers) => {
  const normalized = answers.map((value) => {
    const n = Number(value) || 1;
    return Math.max(1, Math.min(10, n));
  });
  const total = normalized.reduce((sum, value) => sum + value, 0);
  const maxScore = normalized.length * 10;
  const score = Math.round((total / maxScore) * 100);

  let level = "low";
  if (score >= 67) level = "high";
  else if (score >= 34) level = "moderate";

  return { score, level };
};

const getStressSuggestion = (level) => {
  if (level === "high") {
    return {
      mode: "recovery",
      suggestion: "Take a break, do breathing exercise, and keep light study only.",
      loadFactor: 0.6,
    };
  }
  if (level === "moderate") {
    return {
      mode: "balanced",
      suggestion: "Keep a balanced plan with short breaks every 45-60 minutes.",
      loadFactor: 0.85,
    };
  }
  return {
    mode: "focus",
    suggestion: "Great zone. Schedule deep focus sessions and complete priority tasks.",
    loadFactor: 1.1,
  };
};

module.exports = { calculateStressFromAnswers, getStressSuggestion };
