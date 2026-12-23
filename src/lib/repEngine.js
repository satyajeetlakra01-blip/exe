import { EXERCISES, getTargetZone } from "./exercises.js";

export const SMOOTH_ALPHA = 0.52;
export const HOLD_FRAMES = 2;
export const MIN_REP_INTERVAL_MS = 550;
export const MIN_VISIBILITY = 0.45;

export function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

export function calculateAngle(a, b, c) {
  const radians = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs((radians * 180) / Math.PI);
  if (angle > 180) angle = 360 - angle;
  return angle;
}

export function isVisible(lm) {
  return Boolean(lm && (lm.visibility === undefined || lm.visibility > MIN_VISIBILITY));
}

export function isInsideTargetZone(landmarks, exerciseKey) {
  if (!landmarks) return false;
  const zone = getTargetZone(exerciseKey);
  const tracked = zone.points.map((i) => landmarks[i]).filter(isVisible);
  if (tracked.length < Math.min(4, zone.points.length)) return false;
  return tracked.every(
    (p) => p.x >= zone.x1 && p.x <= zone.x2 && p.y >= zone.y1 && p.y <= zone.y2
  );
}

export function createRepTracker() {
  return {
    stage: null,
    smoothedMetric: null,
    smoothedLandmarks: null,
    candidateStage: null,
    candidateFrames: 0,
    lastRepTime: 0,
    lockedSide: null
  };
}

export function resetRepTracker(tracker) {
  tracker.stage = null;
  tracker.smoothedMetric = null;
  tracker.smoothedLandmarks = null;
  tracker.candidateStage = null;
  tracker.candidateFrames = 0;
  tracker.lastRepTime = 0;
  tracker.lockedSide = null;
}

function smoothVal(tracker, raw) {
  if (tracker.smoothedMetric === null || !Number.isFinite(tracker.smoothedMetric)) {
    tracker.smoothedMetric = raw;
  } else {
    tracker.smoothedMetric = SMOOTH_ALPHA * raw + (1 - SMOOTH_ALPHA) * tracker.smoothedMetric;
  }
  return tracker.smoothedMetric;
}

export function smoothLandmarks(tracker, rawLm) {
  if (!tracker.smoothedLandmarks || tracker.smoothedLandmarks.length !== rawLm.length) {
    tracker.smoothedLandmarks = rawLm.map((p) => ({ ...p }));
    return tracker.smoothedLandmarks;
  }
  for (let i = 0; i < rawLm.length; i++) {
    const prev = tracker.smoothedLandmarks[i];
    const curr = rawLm[i];
    prev.x = 0.65 * curr.x + 0.35 * prev.x;
    prev.y = 0.65 * curr.y + 0.35 * prev.y;
    prev.z = 0.65 * (curr.z ?? 0) + 0.35 * (prev.z ?? 0);
    prev.visibility = curr.visibility;
  }
  return tracker.smoothedLandmarks;
}

function pickBestTriplet(tracker, landmarks, leftIdx, rightIdx) {
  const left = leftIdx.map((i) => landmarks[i]);
  const right = rightIdx.map((i) => landmarks[i]);
  const leftOk = left.every(isVisible);
  const rightOk = right.every(isVisible);
  if (!leftOk && !rightOk) return null;

  const leftScore = left.reduce((sum, p) => sum + (p?.visibility ?? 1), 0);
  const rightScore = right.reduce((sum, p) => sum + (p?.visibility ?? 1), 0);

  if (tracker.lockedSide === "left" && leftOk && rightScore < leftScore + 0.35) {
    return left;
  }
  if (tracker.lockedSide === "right" && rightOk && leftScore < rightScore + 0.35) {
    return right;
  }
  if (leftOk && (!rightOk || leftScore >= rightScore)) {
    tracker.lockedSide = "left";
    return left;
  }
  tracker.lockedSide = "right";
  return right;
}

function confirmStage(tracker, nextStage, countWhenFromStage, nowMs) {
  if (nextStage === tracker.stage) {
    tracker.candidateStage = null;
    tracker.candidateFrames = 0;
    return false;
  }
  if (tracker.candidateStage === nextStage) {
    tracker.candidateFrames += 1;
  } else {
    tracker.candidateStage = nextStage;
    tracker.candidateFrames = 1;
  }
  if (tracker.candidateFrames >= HOLD_FRAMES) {
    let repCounted = false;
    if (
      countWhenFromStage &&
      tracker.stage === countWhenFromStage &&
      nowMs - tracker.lastRepTime >= MIN_REP_INTERVAL_MS
    ) {
      repCounted = true;
      tracker.lastRepTime = nowMs;
    }
    tracker.stage = nextStage;
    tracker.candidateStage = null;
    tracker.candidateFrames = 0;
    return repCounted;
  }
  return false;
}

function clearPending(tracker) {
  tracker.candidateStage = null;
  tracker.candidateFrames = 0;
}

/**
 * Evaluates a single pose frame and returns telemetry + whether a rep completed.
 */
export function evaluatePoseFrame(tracker, landmarks, exerciseKey, nowMs = Date.now()) {
  const cfg = EXERCISES[exerciseKey];
  if (!landmarks || !cfg) {
    clearPending(tracker);
    return {
      repCounted: false,
      stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
      metricText: "--",
      progress: 0,
      formState: "warn",
      formLabel: "No Person",
      formCue: "Step into the camera view",
      hudFeedback: "No person detected",
      sideLabel: "AUTO"
    };
  }

  let repCounted = false;
  let metricText = "--";
  let progress = 0;
  let formState = "good";
  let formLabel = "Good Form";
  let formCue = "";
  let hudFeedback = "";
  let sideLabel = "AUTO";

  if (exerciseKey === "squat") {
    const triplet = pickBestTriplet(tracker, landmarks, [23, 25, 27], [24, 26, 28]);
    if (!triplet) {
      clearPending(tracker);
      return {
        repCounted: false,
        stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
        metricText: "--",
        progress: 0,
        formState: "warn",
        formLabel: "Adjust Framing",
        formCue: "Step back so hip, knee, and ankle are visible",
        hudFeedback: "Show hip, knee & ankle",
        sideLabel: "AUTO"
      };
    }
    sideLabel = tracker.lockedSide.toUpperCase();
    const angle = smoothVal(tracker, calculateAngle(...triplet));
    metricText = `${Math.round(angle)}°`;
    progress = clamp01((cfg.upAngle - angle) / (cfg.upAngle - cfg.downAngle));
    const shoulder = tracker.lockedSide === "left" ? landmarks[11] : landmarks[12];
    const lean = shoulder && isVisible(shoulder) ? Math.abs(shoulder.x - triplet[0].x) : 0;
    if (lean > 0.17) {
      formState = "bad";
      formLabel = "Fix Form";
      formCue = "Keep chest up — avoid leaning too far forward";
    } else if (angle < cfg.downAngle) {
      formCue = "Good depth — drive up smoothly";
    } else {
      formCue = "Controlled squat — keep back straight";
    }
    if (angle > cfg.upAngle) {
      repCounted = confirmStage(tracker, "up", "down", nowMs);
      hudFeedback = "Ready — squat down";
    } else if (angle < cfg.downAngle) {
      repCounted = confirmStage(tracker, "down", null, nowMs);
      hudFeedback = "Good depth — stand up";
    } else {
      clearPending(tracker);
      hudFeedback = "Keep moving";
    }
  } else if (exerciseKey === "pushup") {
    const triplet = pickBestTriplet(tracker, landmarks, [11, 13, 15], [12, 14, 16]);
    if (!triplet) {
      clearPending(tracker);
      return {
        repCounted: false,
        stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
        metricText: "--",
        progress: 0,
        formState: "warn",
        formLabel: "Adjust Framing",
        formCue: "Place camera sideways at floor level",
        hudFeedback: "Show shoulder, elbow & wrist",
        sideLabel: "AUTO"
      };
    }
    sideLabel = tracker.lockedSide.toUpperCase();
    const angle = smoothVal(tracker, calculateAngle(...triplet));
    metricText = `${Math.round(angle)}°`;
    progress = clamp01((cfg.upAngle - angle) / (cfg.upAngle - cfg.downAngle));
    const hip = tracker.lockedSide === "left" ? landmarks[23] : landmarks[24];
    const ankle = tracker.lockedSide === "left" ? landmarks[27] : landmarks[28];
    if (hip && ankle && isVisible(hip) && isVisible(ankle) && calculateAngle(triplet[0], hip, ankle) < 152) {
      formState = "bad";
      formLabel = "Fix Form";
      formCue = "Keep hips straight — avoid sagging";
    } else {
      formCue = "Solid plank line — core engaged";
    }
    if (angle > cfg.upAngle) {
      repCounted = confirmStage(tracker, "up", "down", nowMs);
      hudFeedback = "Lower chest";
    } else if (angle < cfg.downAngle) {
      repCounted = confirmStage(tracker, "down", null, nowMs);
      hudFeedback = "Push back up";
    } else {
      clearPending(tracker);
      hudFeedback = "Keep moving";
    }
  } else if (exerciseKey === "curl" || exerciseKey === "band_row") {
    const triplet = pickBestTriplet(tracker, landmarks, [11, 13, 15], [12, 14, 16]);
    if (!triplet) {
      clearPending(tracker);
      return {
        repCounted: false,
        stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
        metricText: "--",
        progress: 0,
        formState: "warn",
        formLabel: "Adjust Framing",
        formCue: "Keep shoulder, elbow, and wrist visible",
        hudFeedback: "Show shoulder, elbow & wrist",
        sideLabel: "AUTO"
      };
    }
    sideLabel = tracker.lockedSide.toUpperCase();
    const [shoulder, elbow] = triplet;
    const angle = smoothVal(tracker, calculateAngle(...triplet));
    metricText = `${Math.round(angle)}°`;
    progress = clamp01((cfg.upAngle - angle) / (cfg.upAngle - cfg.downAngle));
    if (exerciseKey === "curl" && Math.abs(elbow.x - shoulder.x) > 0.14) {
      formState = "bad";
      formLabel = "Fix Form";
      formCue = "Keep elbow pinned close to your side";
    } else if (angle < cfg.downAngle) {
      formCue = exerciseKey === "curl" ? "Full squeeze — lower slowly" : "Good squeeze — extend with control";
    } else {
      formCue = exerciseKey === "curl" ? "Stable arm — curl steadily" : "Keep shoulders down — pull elbows back";
    }
    if (angle > cfg.upAngle) {
      repCounted = confirmStage(tracker, "extended", null, nowMs);
      hudFeedback = exerciseKey === "curl" ? "Curl hands up" : "Pull elbows back";
    } else if (angle < cfg.downAngle) {
      repCounted = confirmStage(tracker, "pulled", "extended", nowMs);
      hudFeedback = exerciseKey === "curl" ? "Lower slowly" : "Extend forward";
    } else {
      clearPending(tracker);
      hudFeedback = "In motion";
    }
  } else if (exerciseKey === "band_press") {
    const lS = landmarks[11], rS = landmarks[12], lW = landmarks[15], rW = landmarks[16];
    if (![lS, rS, lW, rW].every(isVisible)) {
      clearPending(tracker);
      return {
        repCounted: false,
        stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
        metricText: "--",
        progress: 0,
        formState: "warn",
        formLabel: "Adjust Framing",
        formCue: "Keep both hands and shoulders visible",
        hudFeedback: "Show shoulders & hands",
        sideLabel: "BOTH"
      };
    }
    sideLabel = "BOTH ARMS";
    const diff = smoothVal(tracker, (lS.y + rS.y) / 2 - (lW.y + rW.y) / 2);
    metricText = `${Math.round(diff * 100)}%`;
    progress = clamp01((diff - 0.05) / (0.14 - 0.05));
    if (Math.abs(lW.y - rW.y) > 0.095) {
      formState = "bad";
      formLabel = "Fix Form";
      formCue = "Keep both hands level as you press";
    } else {
      formCue = "Even overhead press — control the return";
    }
    if (diff > 0.14) {
      repCounted = confirmStage(tracker, "up", "down", nowMs);
      hudFeedback = "Lower hands to shoulders";
    } else if (diff < 0.05) {
      repCounted = confirmStage(tracker, "down", null, nowMs);
      hudFeedback = "Press overhead";
    } else {
      clearPending(tracker);
      hudFeedback = "In motion";
    }
  } else if (exerciseKey === "band_lateral") {
    const lS = landmarks[11], rS = landmarks[12], lW = landmarks[15], rW = landmarks[16];
    if (![lS, rS, lW, rW].every(isVisible)) {
      clearPending(tracker);
      return {
        repCounted: false,
        stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
        metricText: "--",
        progress: 0,
        formState: "warn",
        formLabel: "Adjust Framing",
        formCue: "Keep both hands and shoulders visible",
        hudFeedback: "Show shoulders & hands",
        sideLabel: "BOTH"
      };
    }
    sideLabel = "BOTH ARMS";
    const shoulderWidth = Math.abs(lS.x - rS.x) || 0.15;
    const handSpread = smoothVal(tracker, Math.abs(lW.x - rW.x) / shoulderWidth);
    const handsNearShoulder = Math.abs(lW.y - lS.y) < 0.19 && Math.abs(rW.y - rS.y) < 0.19;
    metricText = `${handSpread.toFixed(1)}x`;
    progress = clamp01((handSpread - 1.35) / (1.95 - 1.35));
    if (Math.abs(lW.y - rW.y) > 0.1) {
      formState = "bad";
      formLabel = "Fix Form";
      formCue = "Raise both arms evenly";
    } else if (lW.y < lS.y - 0.15 || rW.y < rS.y - 0.15) {
      formState = "warn";
      formLabel = "Adjust";
      formCue = "Stop at shoulder height — avoid shrugging";
    } else {
      formCue = "Smooth lateral raise — steady tempo";
    }
    if (handSpread > 1.95 && handsNearShoulder) {
      repCounted = confirmStage(tracker, "up", "down", nowMs);
      hudFeedback = "Lower arms slowly";
    } else if (handSpread < 1.35) {
      repCounted = confirmStage(tracker, "down", null, nowMs);
      hudFeedback = "Raise hands out to sides";
    } else {
      clearPending(tracker);
      hudFeedback = "In motion";
    }
  } else if (exerciseKey === "band_chest") {
    const lS = landmarks[11], rS = landmarks[12], lW = landmarks[15], rW = landmarks[16];
    if (![lS, rS, lW, rW].every(isVisible)) {
      clearPending(tracker);
      return {
        repCounted: false,
        stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
        metricText: "--",
        progress: 0,
        formState: "warn",
        formLabel: "Adjust Framing",
        formCue: "Keep both hands and shoulders visible",
        hudFeedback: "Show shoulders & hands",
        sideLabel: "BOTH"
      };
    }
    sideLabel = "BOTH ARMS";
    const shoulderWidth = Math.abs(lS.x - rS.x) || 0.15;
    const handSpread = smoothVal(tracker, Math.abs(lW.x - rW.x) / shoulderWidth);
    metricText = `${handSpread.toFixed(1)}x`;
    progress = clamp01((handSpread - 1.1) / (1.95 - 1.1));
    if (Math.abs(lW.y - rW.y) > 0.1) {
      formState = "bad";
      formLabel = "Fix Form";
      formCue = "Keep both hands level at chest height";
    } else {
      formCue = "Squeeze shoulder blades together";
    }
    if (handSpread > 1.95) {
      repCounted = confirmStage(tracker, "open", "closed", nowMs);
      hudFeedback = "Bring hands together";
    } else if (handSpread < 1.1) {
      repCounted = confirmStage(tracker, "closed", null, nowMs);
      hudFeedback = "Pull the band apart";
    } else {
      clearPending(tracker);
      hudFeedback = "In motion";
    }
  } else if (exerciseKey === "jumping_jack") {
    const lS = landmarks[11], rS = landmarks[12], lW = landmarks[15], rW = landmarks[16];
    const lA = landmarks[27], rA = landmarks[28];
    if (![lS, rS, lW, rW, lA, rA].every(isVisible)) {
      clearPending(tracker);
      return {
        repCounted: false,
        stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
        metricText: "--",
        progress: 0,
        formState: "warn",
        formLabel: "Adjust Framing",
        formCue: "Fit head to ankles inside the box",
        hudFeedback: "Show full body",
        sideLabel: "FULL"
      };
    }
    sideLabel = "FULL BODY";
    const shoulderWidth = Math.abs(lS.x - rS.x) || 0.1;
    const ankleSpread = smoothVal(tracker, Math.abs(lA.x - rA.x) / shoulderWidth);
    const handsUp = lW.y < lS.y && rW.y < rS.y;
    const handsDown = lW.y > lS.y + 0.06 && rW.y > rS.y + 0.06;
    metricText = `${ankleSpread.toFixed(1)}x`;
    progress = clamp01((ankleSpread - 0.9) / (1.2 - 0.9));
    if (Math.abs(lW.y - rW.y) > 0.12) {
      formState = "warn";
      formLabel = "Adjust";
      formCue = "Bring both arms overhead together";
    } else {
      formCue = "Smooth rhythm — land softly";
    }
    if (handsUp && ankleSpread > 1.2) {
      repCounted = confirmStage(tracker, "open", null, nowMs);
      hudFeedback = "Jump back in";
    } else if (handsDown && ankleSpread < 0.9) {
      repCounted = confirmStage(tracker, "closed", "open", nowMs);
      hudFeedback = "Jump out & hands up";
    } else {
      clearPending(tracker);
      hudFeedback = "In motion";
    }
  }

  return {
    repCounted,
    stage: tracker.stage ? tracker.stage.toUpperCase() : "--",
    metricText,
    progress,
    formState,
    formLabel,
    formCue,
    hudFeedback,
    sideLabel
  };
}
