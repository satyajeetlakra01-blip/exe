export const EXERCISES = {
  curl: {
    key: "curl",
    category: "Band",
    label: "Bicep Curls",
    fullLabel: "Band Bicep Curls",
    muscle: "Biceps",
    muscleSegments: [[11, 13], [12, 14]],
    tip: "Face camera with hands, elbows, and shoulders visible.",
    downAngle: 75,
    upAngle: 135,
    color: "#22c55e"
  },
  band_row: {
    key: "band_row",
    category: "Band",
    label: "Rows (Pull)",
    fullLabel: "Band Rows (Pull)",
    muscle: "Lats & Upper Back",
    muscleSegments: [[11, 12], [11, 23], [12, 24], [11, 13], [12, 14]],
    tip: "Stand sideways so wrist, elbow, and shoulder stay clear.",
    downAngle: 95,
    upAngle: 138,
    color: "#38bdf8"
  },
  band_press: {
    key: "band_press",
    category: "Band",
    label: "Overhead Press",
    fullLabel: "Band Overhead Press",
    muscle: "Shoulders & Triceps",
    muscleSegments: [[11, 12], [11, 13], [12, 14], [13, 15], [14, 16]],
    tip: "Face camera. Press both hands overhead, then lower to shoulders.",
    downAngle: null,
    upAngle: null,
    color: "#a78bfa"
  },
  band_lateral: {
    key: "band_lateral",
    category: "Band",
    label: "Lateral Raises",
    fullLabel: "Band Lateral Raises",
    muscle: "Side Deltoids",
    muscleSegments: [[11, 12], [11, 13], [12, 14]],
    tip: "Face camera. Raise both arms out to shoulder height.",
    downAngle: null,
    upAngle: null,
    color: "#eab308"
  },
  band_chest: {
    key: "band_chest",
    category: "Band",
    label: "Pull-Apart",
    fullLabel: "Band Pull-Apart",
    muscle: "Chest & Rear Delts",
    muscleSegments: [[11, 12], [11, 23], [12, 24]],
    tip: "Hold band at chest height. Pull hands wide apart, then return.",
    downAngle: null,
    upAngle: null,
    color: "#fb7185"
  },
  squat: {
    key: "squat",
    category: "Bodyweight",
    label: "Squats",
    fullLabel: "Bodyweight Squats",
    muscle: "Quads & Glutes",
    muscleSegments: [[23, 25], [24, 26], [25, 27], [26, 28]],
    tip: "Stand angled so hip, knee, and ankle stay inside the box.",
    downAngle: 105,
    upAngle: 155,
    color: "#10b981"
  },
  pushup: {
    key: "pushup",
    category: "Bodyweight",
    label: "Push-ups",
    fullLabel: "Bodyweight Push-ups",
    muscle: "Chest & Triceps",
    muscleSegments: [[11, 12], [11, 13], [12, 14], [13, 15], [14, 16]],
    tip: "Place camera sideways at floor level inside the box.",
    downAngle: 105,
    upAngle: 148,
    color: "#60a5fa"
  },
  jumping_jack: {
    key: "jumping_jack",
    category: "Cardio",
    label: "Jumping Jacks",
    fullLabel: "Jumping Jacks",
    muscle: "Full Body",
    muscleSegments: [[11, 13], [12, 14], [23, 25], [24, 26]],
    tip: "Step back so your full body fits head to ankles.",
    downAngle: null,
    upAngle: null,
    color: "#f472b6"
  }
};

export const EXERCISE_LIST = Object.values(EXERCISES);

export const MODEL_URLS = {
  lite: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
  full: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
  heavy: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task"
};

export function getTargetZone(key) {
  if (key === "band_press") {
    return {
      x1: 0.16, y1: 0.06, x2: 0.84, y2: 0.86,
      points: [11, 12, 15, 16],
      insideText: "In zone — Overhead Press ready",
      outsideText: "Move into box — show shoulders and overhead hands"
    };
  }
  if (key === "band_lateral" || key === "band_chest") {
    return {
      x1: 0.08, y1: 0.14, x2: 0.92, y2: 0.86,
      points: [11, 12, 15, 16],
      insideText: "In zone — Full arm span ready",
      outsideText: "Step back — keep both hands inside the box"
    };
  }
  if (key === "squat" || key === "jumping_jack") {
    return {
      x1: 0.2, y1: 0.06, x2: 0.8, y2: 0.95,
      points: [11, 12, 23, 24, 27, 28],
      insideText: "In zone — Full body framed",
      outsideText: "Step back — fit head to ankles inside the box"
    };
  }
  if (key === "pushup") {
    return {
      x1: 0.07, y1: 0.22, x2: 0.93, y2: 0.94,
      points: [11, 12, 13, 14, 15, 16, 23, 24],
      insideText: "In zone — Push-up ready",
      outsideText: "Fit your body sideways inside the box"
    };
  }
  return {
    x1: 0.18, y1: 0.12, x2: 0.82, y2: 0.88,
    points: [11, 12, 13, 14, 15, 16],
    insideText: "In zone — Hands and arms ready",
    outsideText: "Move into box — keep shoulders, elbows, and hands inside"
  };
}
