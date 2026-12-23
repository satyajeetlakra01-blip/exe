import { useEffect, useMemo, useRef, useState } from "react";
import { EXERCISE_LIST, EXERCISES, MODEL_URLS, getTargetZone } from "../lib/exercises.js";
import {
  createRepTracker,
  evaluatePoseFrame,
  isInsideTargetZone,
  isVisible,
  resetRepTracker,
  smoothLandmarks
} from "../lib/repEngine.js";
import { computeStreaks, dateKey } from "../lib/storage.js";

const VISION_CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
const WASM_CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";

export default function TrackerView({
  profileName,
  profile,
  onIncrementRep,
  onResetExercise,
  onFpsChange,
  onStatusChange
}) {
  const [exerciseKey, setExerciseKey] = useState("curl");
  const [modelKey, setModelKey] = useState("lite");
  const [soundOn, setSoundOn] = useState(true);
  const [cameraRunning, setCameraRunning] = useState(false);
  const [camRepToast, setCamRepToast] = useState(null);

  const [telemetry, setTelemetry] = useState({
    stage: "--",
    metricText: "--",
    progress: 0,
    formState: "idle",
    formLabel: "Ready",
    formCue: "Start camera for live pose guidance.",
    hudFeedback: "Position yourself inside the box",
    sideLabel: "AUTO",
    zoneInside: false
  });

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const runningRef = useRef(false);
  const landmarkerRef = useRef(null);
  const loadedModelRef = useRef(null);
  const visionRef = useRef(null);
  const drawingUtilsRef = useRef(null);
  const audioCtxRef = useRef(null);
  const trackerRef = useRef(createRepTracker());
  const exerciseRef = useRef(exerciseKey);
  const soundRef = useRef(soundOn);
  const onIncRef = useRef(onIncrementRep);
  const repFlashUntilRef = useRef(0);
  const toastTimerRef = useRef(null);

  const today = dateKey();
  const todayExerciseMap = profile?.byExercise?.[today] || {};
  const activeReps = todayExerciseMap[exerciseKey] || 0;
  const activeRepsRef = useRef(activeReps);

  exerciseRef.current = exerciseKey;
  soundRef.current = soundOn;
  onIncRef.current = onIncrementRep;
  activeRepsRef.current = activeReps;

  const totalToday = profile?.history?.[today] || 0;
  const streaks = useMemo(() => computeStreaks(profile?.history || {}), [profile?.history]);

  const weekDays = useMemo(() => {
    const labels = ["S", "M", "T", "W", "T", "F", "S"];
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const items = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const k = dateKey(d);
      const count = profile?.history?.[k] || 0;
      items.push({ key: k, label: labels[d.getDay()], done: count > 0, isToday: i === 0, count });
    }
    return items;
  }, [profile?.history]);

  function playBeep() {
    if (!soundRef.current) return;
    try {
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 720;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.13);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } catch (_) {}
  }

  async function ensureModel(desiredKey) {
    if (landmarkerRef.current && loadedModelRef.current === desiredKey) return;
    if (landmarkerRef.current) {
      landmarkerRef.current.close();
      landmarkerRef.current = null;
    }
    onStatusChange(`Loading ${desiredKey.toUpperCase()} model...`, "");
    const visionMod = await import(/* @vite-ignore */ VISION_CDN);
    if (!visionRef.current) {
      visionRef.current = await visionMod.FilesetResolver.forVisionTasks(WASM_CDN);
    }
    landmarkerRef.current = await visionMod.PoseLandmarker.createFromOptions(visionRef.current, {
      baseOptions: {
        modelAssetPath: MODEL_URLS[desiredKey],
        delegate: "GPU"
      },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: 0.55,
      minPosePresenceConfidence: 0.55,
      minTrackingConfidence: 0.55
    });
    loadedModelRef.current = desiredKey;
    drawingUtilsRef.current = {
      DrawingUtils: visionMod.DrawingUtils,
      POSE_CONNECTIONS: visionMod.PoseLandmarker.POSE_CONNECTIONS,
      instance: null
    };
  }

  function drawZone(ctx, w, h, exKey, inside) {
    const z = getTargetZone(exKey);
    const rx = z.x1 * w;
    const ry = z.y1 * h;
    const rw = (z.x2 - z.x1) * w;
    const rh = (z.y2 - z.y1) * h;
    const color = inside ? "#22c55e" : "#eab308";

    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.setLineDash([]);
    ctx.lineWidth = 4;
    const cLen = Math.min(28, rw * 0.1, rh * 0.12);
    const corners = [
      [rx, ry, 1, 1],
      [rx + rw, ry, -1, 1],
      [rx, ry + rh, 1, -1],
      [rx + rw, ry + rh, -1, -1]
    ];
    corners.forEach(([cx, cy, dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * cLen);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + dx * cLen, cy);
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawMuscleHighlight(ctx, w, h, lm, exKey, progress, now) {
    const cfg = EXERCISES[exKey];
    if (!cfg?.muscleSegments?.length) return;
    const flashRemaining = Math.max(0, repFlashUntilRef.current - now);
    const flashAlpha = flashRemaining > 0 ? flashRemaining / 950 : 0;
    const engagementAlpha = progress > 0.55 ? (progress - 0.55) * 0.6 : 0;
    const alpha = Math.max(flashAlpha, engagementAlpha);
    if (alpha <= 0.02) return;

    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = cfg.color || "#22c55e";
    ctx.globalAlpha = Math.min(0.85, alpha * 0.85);
    ctx.lineWidth = flashAlpha > 0 ? 16 : 11;

    cfg.muscleSegments.forEach(([aIdx, bIdx]) => {
      const a = lm[aIdx];
      const b = lm[bIdx];
      if (!isVisible(a) || !isVisible(b)) return;
      ctx.beginPath();
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
      ctx.stroke();
    });
    ctx.restore();
  }

  function startRenderLoop() {
    let lastVideoTime = -1;
    let frameTimes = [];
    let lastUiCommit = 0;

    const tick = () => {
      if (!runningRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }

        const now = performance.now();
        frameTimes.push(now);
        while (frameTimes.length > 0 && now - frameTimes[0] > 1000) frameTimes.shift();

        const ctx = canvas.getContext("2d");
        const result = landmarkerRef.current.detectForVideo(video, now);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const exKey = exerciseRef.current;
        if (result.landmarks && result.landmarks.length > 0) {
          const lm = smoothLandmarks(trackerRef.current, result.landmarks[0]);
          const inside = isInsideTargetZone(lm, exKey);
          drawZone(ctx, canvas.width, canvas.height, exKey, inside);

          const out = evaluatePoseFrame(trackerRef.current, lm, exKey, now);
          if (out.repCounted) {
            repFlashUntilRef.current = now + 950;
            const nextCount = activeRepsRef.current + 1;
            const cfg = EXERCISES[exKey];
            setCamRepToast({
              id: now,
              count: nextCount,
              label: cfg.label,
              muscle: cfg.muscle
            });
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => setCamRepToast(null), 1000);
            onIncRef.current(exKey);
            playBeep();
          }

          drawMuscleHighlight(ctx, canvas.width, canvas.height, lm, exKey, out.progress, now);

          const stroke =
            out.formState === "bad" ? "#ef4444" : out.formState === "warn" ? "#eab308" : "#22c55e";

          const du = drawingUtilsRef.current;
          if (du) {
            if (!du.instance) du.instance = new du.DrawingUtils(ctx);
            du.instance.drawConnectors(lm, du.POSE_CONNECTIONS, { color: stroke, lineWidth: 3 });
            du.instance.drawLandmarks(lm, { color: "#f1f3f5", lineWidth: 1, radius: 3 });
          }

          [15, 16].forEach((idx) => {
            const pt = lm[idx];
            if (!isVisible(pt)) return;
            ctx.beginPath();
            ctx.arc(pt.x * canvas.width, pt.y * canvas.height, 12, 0, Math.PI * 2);
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 2.5;
            ctx.stroke();
          });

          // Throttle React state updates to ~15 Hz (or immediately on rep/stage change) so React never bottlenecks FPS
          if (out.repCounted || now - lastUiCommit > 65) {
            lastUiCommit = now;
            onFpsChange(frameTimes.length);
            setTelemetry({ ...out, zoneInside: inside });
          }
        } else {
          drawZone(ctx, canvas.width, canvas.height, exKey, false);
          if (now - lastUiCommit > 120) {
            lastUiCommit = now;
            onFpsChange(frameTimes.length);
            setTelemetry({
              stage: "--",
              metricText: "--",
              progress: 0,
              formState: "warn",
              formLabel: "No Person",
              formCue: "Step into the camera view.",
              hudFeedback: "No person detected",
              sideLabel: "AUTO",
              zoneInside: false
            });
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }

  async function handleStartCamera() {
    try {
      onStatusChange("Starting...", "");
      await ensureModel(modelKey);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 60 }, facingMode: "user" },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      runningRef.current = true;
      setCameraRunning(true);
      onStatusChange("Tracking Live", "ok");
      startRenderLoop();
    } catch (err) {
      onStatusChange(err?.message || "Camera failed", "warn");
    }
  }

  function handleStopCamera() {
    runningRef.current = false;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setCameraRunning(false);
    onFpsChange(null);
    onStatusChange("Stopped", "");
  }

  useEffect(() => {
    return () => {
      runningRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function handleModelChange(nextKey) {
    setModelKey(nextKey);
    if (!runningRef.current) return;
    runningRef.current = false;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    await ensureModel(nextKey);
    runningRef.current = true;
    onStatusChange("Tracking Live", "ok");
    startRenderLoop();
  }

  function handleSelectExercise(nextKey) {
    setExerciseKey(nextKey);
    resetRepTracker(trackerRef.current);
    setTelemetry((prev) => ({
      ...prev,
      stage: "--",
      metricText: "--",
      progress: 0,
      formState: "idle",
      formLabel: "Ready",
      formCue: "Position yourself inside the box."
    }));
  }

  const activeCfg = EXERCISES[exerciseKey];
  const zoneInfo = getTargetZone(exerciseKey);

  return (
    <div className="tracker-grid">
      <div className="stage-col">
        <section className="viewport">
          <video ref={videoRef} playsInline muted />
          <canvas ref={canvasRef} />

          {cameraRunning ? (
            <>
              <div className="hud-top">
                <span className="ex-name">{activeCfg.fullLabel}</span>
                <span>{telemetry.hudFeedback}</span>
              </div>
              <div className="hud-side">{telemetry.sideLabel}</div>
              {camRepToast && (
                <div key={camRepToast.id} className="cam-rep-pop" aria-live="polite">
                  <span className="cam-rep-num">#{camRepToast.count}</span>
                  <div className="cam-rep-meta">
                    <span className="cam-rep-ex">{camRepToast.label}</span>
                    <span className="cam-rep-muscle">{camRepToast.muscle} lit</span>
                  </div>
                </div>
              )}
              <div className={`hud-zone ${telemetry.zoneInside ? "inside" : "outside"}`}>
                {telemetry.zoneInside ? zoneInfo.insideText : zoneInfo.outsideText}
              </div>
            </>
          ) : (
            <div className="viewport-idle">
              <h2>Private, on-device rep and form tracker</h2>
              <p>
                Video stays on your device. Select an exercise below, click Start Camera, and stay inside the target frame.
              </p>
            </div>
          )}
        </section>

        <section className="card">
          <div className="section-head">
            <span className="section-label">Choose Exercise</span>
            <span className="tip-text">{activeCfg.tip}</span>
          </div>
          <div className="exercise-grid">
            {EXERCISE_LIST.map((ex) => {
              const count = todayExerciseMap[ex.key] || 0;
              return (
                <button
                  key={ex.key}
                  type="button"
                  className={`ex-btn ${exerciseKey === ex.key ? "active" : ""}`}
                  onClick={() => handleSelectExercise(ex.key)}
                >
                  <span className="ex-cat">{ex.category}</span>
                  <span className="ex-title">{ex.label}</span>
                  {count > 0 && <span className="ex-count">{count}</span>}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <aside className="panel">
        <div className="rep-card">
          <div className="rep-card-head">
            <span className="section-label">
              {activeCfg.label} — {profileName}
            </span>
            <span className="section-label">Total: {totalToday}</span>
          </div>
          <div className="rep-number">{activeReps}</div>

          <div className="progress-row">
            <span>Rep Progress</span>
            <span>{Math.round(telemetry.progress * 100)}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${Math.round(telemetry.progress * 100)}%` }} />
          </div>

          <div className="form-box">
            <span className={`form-tag ${telemetry.formState === "idle" ? "" : telemetry.formState}`}>
              {telemetry.formLabel}
            </span>
            <span className="form-cue">{telemetry.formCue}</span>
          </div>
        </div>

        <div className="stat-pair">
          <div className="mini-box">
            <div className="section-label">Stage</div>
            <div className="mini-val">{telemetry.stage}</div>
          </div>
          <div className="mini-box">
            <div className="section-label">Angle / Span</div>
            <div className="mini-val">{telemetry.metricText}</div>
          </div>
        </div>

        <div className="card">
          <div className="rep-card-head">
            <span className="section-label">Workout Streak</span>
            <span className="section-label" style={{ color: "var(--warn)" }}>
              {streaks.current} {streaks.current === 1 ? "day" : "days"}
            </span>
          </div>
          <div className="week-grid">
            {weekDays.map((d) => (
              <div
                key={d.key}
                className={`week-day ${d.done ? "done" : ""} ${d.isToday ? "today" : ""}`}
                title={`${d.key}: ${d.count} reps`}
              >
                <div className="week-cell">{d.done ? "OK" : ""}</div>
                <span>{d.label}</span>
              </div>
            ))}
          </div>
          <div className="tip-text">
            Today: {streaks.todayReps} reps | Best: {streaks.longest} {streaks.longest === 1 ? "day" : "days"}
          </div>
        </div>

        <div className="card controls-row">
          <select
            className="select-input"
            aria-label="Pose model quality"
            value={modelKey}
            onChange={(e) => handleModelChange(e.target.value)}
          >
            <option value="lite">Ultra Fast (Lite — Best FPS)</option>
            <option value="full">Balanced (Full)</option>
            <option value="heavy">Max Accuracy (Heavy)</option>
          </select>
          <label className="check-label">
            <input
              type="checkbox"
              checked={soundOn}
              onChange={(e) => setSoundOn(e.target.checked)}
            />
            Beep
          </label>
        </div>

        <div className="btn-grid">
          <button
            type="button"
            className="btn-primary"
            disabled={cameraRunning}
            onClick={handleStartCamera}
          >
            Start Camera
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={!cameraRunning}
            onClick={handleStopCamera}
          >
            Stop
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              resetRepTracker(trackerRef.current);
              onResetExercise(exerciseKey);
            }}
          >
            Reset Exercise
          </button>
        </div>
      </aside>
    </div>
  );
}
