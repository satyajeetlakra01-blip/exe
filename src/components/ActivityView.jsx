import { useMemo, useState } from "react";
import { EXERCISE_LIST, EXERCISES } from "../lib/exercises.js";
import { computeStreaks, dateKey, formatLongDate, intensityLevel } from "../lib/storage.js";

function getExerciseMeta(key) {
  return EXERCISES[key] || { label: "Logged Reps (Legacy)", color: "#64748b" };
}

export default function ActivityView({ profileName, profile, onExport, onImport }) {
  const [selectedExercise, setSelectedExercise] = useState("all");
  const [selectedDate, setSelectedDate] = useState(dateKey());

  function getRepsForDate(k, filterKey = selectedExercise) {
    if (!profile) return 0;
    if (filterKey === "all") {
      if ((profile.history?.[k] || 0) > 0) return profile.history[k];
      const map = profile.byExercise?.[k];
      if (!map) return 0;
      return Object.values(map).reduce((a, b) => a + b, 0);
    }
    return profile.byExercise?.[k]?.[filterKey] || 0;
  }

  function getBreakdownForDate(k) {
    const map = { ...(profile?.byExercise?.[k] || {}) };
    const sum = Object.values(map).reduce((a, b) => a + b, 0);
    const total = profile?.history?.[k] || 0;
    if (total > sum) {
      map.other = (map.other || 0) + (total - sum);
    }
    return map;
  }

  const heatmap = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endOfGrid = new Date(today);
    endOfGrid.setDate(today.getDate() + (6 - today.getDay()));
    const startOfGrid = new Date(endOfGrid);
    startOfGrid.setDate(endOfGrid.getDate() - (53 * 7 - 1));

    const dayCounts = {};
    let totalReps = 0;
    let activeDays = 0;
    let bestDayCount = 0;
    let bestDayKey = null;
    const allDates = [];

    const cursor = new Date(startOfGrid);
    for (let i = 0; i < 53 * 7; i++) {
      const k = dateKey(cursor);
      const isFuture = cursor > today;
      const count = isFuture ? 0 : getRepsForDate(k, selectedExercise);
      dayCounts[k] = count;
      if (!isFuture && count > 0) {
        totalReps += count;
        activeDays += 1;
        if (count > bestDayCount) {
          bestDayCount = count;
          bestDayKey = k;
        }
      }
      allDates.push({ key: k, date: new Date(cursor), count, isFuture });
      cursor.setDate(cursor.getDate() + 1);
    }

    const weeks = [];
    const months = [];
    let lastMonth = -1;
    for (let w = 0; w < 53; w++) {
      const col = allDates.slice(w * 7, w * 7 + 7);
      const first = col[0].date;
      if (first.getMonth() !== lastMonth && w < 52) {
        lastMonth = first.getMonth();
        months.push({
          left: w * 17,
          label: first.toLocaleDateString(undefined, { month: "short" })
        });
      }
      weeks.push(col);
    }

    const streaks = computeStreaks(dayCounts, today);
    return { weeks, months, totalReps, activeDays, bestDayCount, bestDayKey, streaks };
  }, [profile, selectedExercise]);

  const selectedBreakdown = useMemo(() => {
    const map = getBreakdownForDate(selectedDate);
    const entries = Object.entries(map)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((sum, [, c]) => sum + c, 0);
    return { entries, total };
  }, [profile, selectedDate]);

  const activityDates = useMemo(() => {
    const set = new Set([
      ...Object.keys(profile?.history || {}),
      ...Object.keys(profile?.byExercise || {})
    ]);
    return Array.from(set)
      .sort((a, b) => (a < b ? 1 : -1))
      .filter((k) => getRepsForDate(k, selectedExercise) > 0);
  }, [profile, selectedExercise]);

  return (
    <div className="activity-wrap">
      <div className="activity-header">
        <div>
          <h1>{profileName} — Rep Contributions</h1>
          <p>Click any square on the calendar to inspect the exercises logged on that day.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn-secondary" onClick={onExport}>
            Export JSON
          </button>
          <label className="btn-secondary" style={{ display: "inline-flex", alignItems: "center" }}>
            Import JSON
            <input
              type="file"
              accept="application/json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImport(file);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>

      <section className="stats-row">
        <div className="card">
          <div className="section-label">Total Reps (Year)</div>
          <div className="stat-num accent">{heatmap.totalReps.toLocaleString()}</div>
          <div className="tip-text">
            {selectedExercise === "all" ? "All exercises" : EXERCISES[selectedExercise].label}
          </div>
        </div>
        <div className="card">
          <div className="section-label">Active Days</div>
          <div className="stat-num">{heatmap.activeDays}</div>
          <div className="tip-text">Days with 1+ rep</div>
        </div>
        <div className="card">
          <div className="section-label">Current Streak</div>
          <div className="stat-num">{heatmap.streaks.current}d</div>
          <div className="tip-text">Longest: {heatmap.streaks.longest} days</div>
        </div>
        <div className="card">
          <div className="section-label">Best Single Day</div>
          <div className="stat-num">{heatmap.bestDayCount.toLocaleString()}</div>
          <div className="tip-text">
            {heatmap.bestDayKey ? formatLongDate(heatmap.bestDayKey) : "No reps yet"}
          </div>
        </div>
      </section>

      <div className="filter-row" role="group" aria-label="Filter by exercise">
        <button
          type="button"
          className={`filter-btn ${selectedExercise === "all" ? "active" : ""}`}
          onClick={() => setSelectedExercise("all")}
        >
          All Exercises
        </button>
        {EXERCISE_LIST.map((ex) => (
          <button
            key={ex.key}
            type="button"
            className={`filter-btn ${selectedExercise === ex.key ? "active" : ""}`}
            onClick={() => setSelectedExercise(ex.key)}
          >
            <span className="color-dot" style={{ background: ex.color }} />
            {ex.label}
          </button>
        ))}
      </div>

      <section className="card">
        <div className="section-head">
          <span style={{ fontWeight: 700, fontSize: "0.95rem" }}>
            {heatmap.totalReps.toLocaleString()} reps in the last year
          </span>
          <span className="tip-text">Click a square to inspect that day</span>
        </div>

        <div className="heatmap-scroll">
          <div className="heatmap-grid-wrap">
            <div className="months-track">
              {heatmap.months.map((m) => (
                <span key={`${m.label}-${m.left}`} className="month-item" style={{ left: m.left }}>
                  {m.label}
                </span>
              ))}
            </div>
            <div className="weekdays-col">
              <span />
              <span>Mon</span>
              <span />
              <span>Wed</span>
              <span />
              <span>Fri</span>
              <span />
            </div>
            <div className="weeks-track">
              {heatmap.weeks.map((col, wIdx) => (
                <div key={wIdx} className="week-col">
                  {col.map((cell) => {
                    const lvl = intensityLevel(cell.count, heatmap.bestDayCount);
                    return (
                      <button
                        key={cell.key}
                        type="button"
                        disabled={cell.isFuture}
                        title={`${formatLongDate(cell.key)}: ${cell.count} reps`}
                        aria-label={`${formatLongDate(cell.key)}: ${cell.count} reps`}
                        className={`day-sq ${lvl > 0 ? `lvl-${lvl}` : ""} ${cell.isFuture ? "future" : ""} ${cell.key === selectedDate ? "selected" : ""}`}
                        onClick={() => !cell.isFuture && setSelectedDate(cell.key)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="legend-row">
          <span>Synced with browser storage and Supabase cloud</span>
          <div className="legend-boxes">
            <span>Less</span>
            <span className="legend-sq" style={{ background: "var(--lvl-0)" }} />
            <span className="legend-sq" style={{ background: "var(--lvl-1)" }} />
            <span className="legend-sq" style={{ background: "var(--lvl-2)" }} />
            <span className="legend-sq" style={{ background: "var(--lvl-3)" }} />
            <span className="legend-sq" style={{ background: "var(--lvl-4)" }} />
            <span>More</span>
          </div>
        </div>
      </section>

      <section className="lower-split">
        <div className="card">
          <div className="section-head">
            <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>{formatLongDate(selectedDate)}</h2>
            <span className="meta-chip ok">{selectedBreakdown.total} reps</span>
          </div>

          {selectedBreakdown.entries.length === 0 ? (
            <div className="empty-box">
              No reps logged on {formatLongDate(selectedDate)}. Switch to Live Tracker to log reps.
            </div>
          ) : (
            <>
              <div className="stacked-bar">
                {selectedBreakdown.entries.map(([k, c]) => {
                  const meta = getExerciseMeta(k);
                  return (
                    <div
                      key={k}
                      style={{
                        width: `${(c / selectedBreakdown.total) * 100}%`,
                        background: meta.color
                      }}
                      title={`${meta.label}: ${c} reps`}
                    />
                  );
                })}
              </div>
              {selectedBreakdown.entries.map(([k, c]) => {
                const meta = getExerciseMeta(k);
                const pct = Math.round((c / selectedBreakdown.total) * 100);
                return (
                  <div key={k} className="breakdown-row">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
                      <span className="color-dot" style={{ background: meta.color }} />
                      {meta.label}
                    </span>
                    <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>
                      {c} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </>
          )}
        </div>

        <div className="card">
          <div className="section-head">
            <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Workout Activity</h2>
            <span className="tip-text">{activityDates.length} active days</span>
          </div>
          {activityDates.length === 0 ? (
            <div className="empty-box">
              No workout history yet. Completed reps appear here automatically.
            </div>
          ) : (
            <div className="feed-list">
              {activityDates.slice(0, 50).map((k) => {
                const dayTotal = getRepsForDate(k, selectedExercise);
                const bd = getBreakdownForDate(k);
                const parts = Object.entries(bd)
                  .filter(([, c]) => c > 0)
                  .filter(([ex]) => selectedExercise === "all" || ex === selectedExercise)
                  .sort((a, b) => b[1] - a[1]);
                return (
                  <button
                    key={k}
                    type="button"
                    className={`feed-row ${k === selectedDate ? "selected" : ""}`}
                    onClick={() => setSelectedDate(k)}
                  >
                    <div className="feed-top">
                      <span>{formatLongDate(k)}</span>
                      <span style={{ color: "var(--accent)" }}>{dayTotal} reps</span>
                    </div>
                    <div className="feed-chips">
                      {parts.map(([ex, c]) => (
                        <span key={ex}>
                          {getExerciseMeta(ex).label}: {c}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
