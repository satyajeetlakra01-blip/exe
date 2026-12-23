import { describe, expect, it } from "vitest";
import {
  calculateAngle,
  createRepTracker,
  evaluatePoseFrame,
  isInsideTargetZone
} from "../repEngine.js";
import {
  computeStreaks,
  dateKey,
  findProfileKeyCaseInsensitive,
  hashPassword,
  intensityLevel,
  mergeProfileData,
  normalizeName
} from "../storage.js";

function makeArmLandmarks(shoulder, elbow, wrist, extra = {}) {
  const arr = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  arr[11] = { ...shoulder, visibility: 0.95 };
  arr[13] = { ...elbow, visibility: 0.95 };
  arr[15] = { ...wrist, visibility: 0.95 };
  // Hide right arm so left arm is cleanly selected
  arr[12] = { x: 0.2, y: 0.2, visibility: 0.1 };
  arr[14] = { x: 0.2, y: 0.3, visibility: 0.1 };
  arr[16] = { x: 0.2, y: 0.4, visibility: 0.1 };
  Object.entries(extra).forEach(([idx, val]) => {
    arr[Number(idx)] = { ...val, visibility: 0.95 };
  });
  return arr;
}

describe("repEngine", () => {
  it("calculates joint angles accurately", () => {
    const angle = calculateAngle({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 });
    expect(Math.round(angle)).toBe(90);
  });

  it("counts a full bicep curl rep without double-counting", () => {
    const tracker = createRepTracker();
    // Extended arm (~180 deg): shoulder (0.5, 0.3), elbow (0.5, 0.5), wrist (0.5, 0.7)
    const extended = makeArmLandmarks({ x: 0.5, y: 0.3 }, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.7 });
    // Curled arm (~35 deg): wrist up near shoulder
    const curled = makeArmLandmarks({ x: 0.5, y: 0.3 }, { x: 0.5, y: 0.5 }, { x: 0.52, y: 0.32 });

    // Confirm extended stage (HOLD_FRAMES = 2)
    expect(evaluatePoseFrame(tracker, extended, "curl", 100).repCounted).toBe(false);
    expect(evaluatePoseFrame(tracker, extended, "curl", 150).repCounted).toBe(false);
    expect(tracker.stage).toBe("extended");

    // Move to curled stage: frame 1 smooths down, frame 2 starts hold, frame 3 confirms & counts 1 rep
    expect(evaluatePoseFrame(tracker, curled, "curl", 1000).repCounted).toBe(false);
    expect(evaluatePoseFrame(tracker, curled, "curl", 1050).repCounted).toBe(false);
    expect(evaluatePoseFrame(tracker, curled, "curl", 1100).repCounted).toBe(true);
    expect(tracker.stage).toBe("pulled");

    // Holding curled should NOT double-count
    expect(evaluatePoseFrame(tracker, curled, "curl", 1100).repCounted).toBe(false);
    expect(evaluatePoseFrame(tracker, curled, "curl", 2000).repCounted).toBe(false);
  });

  it("flags elbow swing form issues during curls", () => {
    const tracker = createRepTracker();
    const swinging = makeArmLandmarks({ x: 0.5, y: 0.3 }, { x: 0.7, y: 0.5 }, { x: 0.65, y: 0.35 });
    const out = evaluatePoseFrame(tracker, swinging, "curl", 500);
    expect(out.formState).toBe("bad");
    expect(out.formLabel).toBe("Fix Form");
  });

  it("detects when tracked joints are inside vs outside the target zone", () => {
    const insideLm = makeArmLandmarks(
      { x: 0.45, y: 0.3 },
      { x: 0.45, y: 0.5 },
      { x: 0.45, y: 0.7 },
      {
        12: { x: 0.55, y: 0.3 },
        14: { x: 0.55, y: 0.5 },
        16: { x: 0.55, y: 0.7 }
      }
    );
    expect(isInsideTargetZone(insideLm, "curl")).toBe(true);

    const outsideLm = makeArmLandmarks(
      { x: 0.05, y: 0.3 },
      { x: 0.05, y: 0.5 },
      { x: 0.05, y: 0.7 },
      {
        12: { x: 0.1, y: 0.3 },
        14: { x: 0.1, y: 0.5 },
        16: { x: 0.1, y: 0.7 }
      }
    );
    expect(isInsideTargetZone(outsideLm, "curl")).toBe(false);
  });
});

describe("storage & auth helpers", () => {
  it("normalizes and looks up names case-insensitively", () => {
    const profiles = { satyajeet: { history: { "2026-12-23": 70 } } };
    expect(normalizeName("  Satyajeet ")).toBe("satyajeet");
    expect(findProfileKeyCaseInsensitive(profiles, "Satyajeet")).toBe("satyajeet");
    expect(findProfileKeyCaseInsensitive(profiles, "unknown")).toBeNull();
  });

  it("merges local and cloud reps without losing history", () => {
    const merged = mergeProfileData(
      { history: { "2026-12-22": 2, "2026-12-23": 70 }, byExercise: { "2026-12-23": { curl: 70 } } },
      { history: { "2026-12-23": 72 }, by_exercise: { "2026-12-23": { curl: 70, squat: 2 } } }
    );
    expect(merged.history["2026-12-22"]).toBe(2);
    expect(merged.history["2026-12-23"]).toBe(72);
    expect(merged.byExercise["2026-12-23"].squat).toBe(2);
  });

  it("hashes and verifies salted SHA-256 passwords", async () => {
    const h1 = await hashPassword("salt123", "my-pass");
    const h2 = await hashPassword("salt123", "my-pass");
    const hWrong = await hashPassword("salt123", "wrong");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hWrong);
    expect(h1.length).toBe(64);
  });

  it("computes current and longest streaks accurately", () => {
    const ref = new Date(2026, 11, 23);
    const hist = {
      [dateKey(new Date(2026, 11, 21))]: 10,
      [dateKey(new Date(2026, 11, 22))]: 15,
      [dateKey(new Date(2026, 11, 23))]: 20
    };
    const res = computeStreaks(hist, ref);
    expect(res.current).toBe(3);
    expect(res.longest).toBe(3);
    expect(res.todayReps).toBe(20);
  });

  it("maps heatmap intensity levels across 0..4", () => {
    expect(intensityLevel(0, 100)).toBe(0);
    expect(intensityLevel(10, 100)).toBe(1);
    expect(intensityLevel(30, 100)).toBe(2);
    expect(intensityLevel(60, 100)).toBe(3);
    expect(intensityLevel(90, 100)).toBe(4);
  });
});
