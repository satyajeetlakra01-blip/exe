import { useCallback, useEffect, useRef, useState } from "react";
import ActivityView from "./components/ActivityView.jsx";
import JoinGate from "./components/JoinGate.jsx";
import TrackerView from "./components/TrackerView.jsx";
import {
  dateKey,
  fetchCloudMember,
  findProfileKeyCaseInsensitive,
  hashPassword,
  loadStore,
  mergeProfileData,
  normalizeName,
  pushCloudMember,
  randomSalt,
  saveStore
} from "./lib/storage.js";

export default function App() {
  const [store, setStore] = useState(() => loadStore());
  const [tab, setTab] = useState(() => (window.location.hash === "#activity" ? "activity" : "tracker"));
  const [fps, setFps] = useState(null);
  const [status, setStatus] = useState({ text: "Idle", tone: "" });
  const [cloudStatus, setCloudStatus] = useState({ text: "Local", tone: "" });

  const syncTimerRef = useRef(null);
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    const onHash = () => setTab(window.location.hash === "#activity" ? "activity" : "tracker");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function switchTab(next) {
    setTab(next);
    window.location.hash = next === "activity" ? "#activity" : "";
  }

  const scheduleCloudSync = useCallback((profileKey) => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(async () => {
      const currentStore = storeRef.current;
      const prof = currentStore.profiles[profileKey];
      if (!prof) return;
      const ok = await pushCloudMember(profileKey, prof);
      setCloudStatus(ok ? { text: "Cloud Synced", tone: "ok" } : { text: "Local Only", tone: "warn" });
    }, 650);
  }, []);

  const handleJoin = useCallback(async (rawName, password) => {
    const canonical = normalizeName(rawName).slice(0, 32);
    const localKey = findProfileKeyCaseInsensitive(storeRef.current.profiles, canonical);
    const localProf = localKey ? storeRef.current.profiles[localKey] : null;
    const cloud = await fetchCloudMember(canonical);
    const cloudProf = cloud.data;

    let finalProfile;
    let targetKey = cloudProf?.name ? normalizeName(cloudProf.name) : canonical;

    if (cloudProf && cloudProf.pw_hash) {
      const check = await hashPassword(cloudProf.pw_salt || "", password);
      if (check !== cloudProf.pw_hash) {
        return { ok: false, error: "Incorrect password for this member." };
      }
      finalProfile = mergeProfileData(localProf, cloudProf);
      setCloudStatus({ text: "Cloud Synced", tone: "ok" });
    } else if (localProf && localProf.pwHash) {
      const check = await hashPassword(localProf.pwSalt || "", password);
      if (check !== localProf.pwHash) {
        return { ok: false, error: "Incorrect password for this member." };
      }
      finalProfile = localProf;
    } else if (localProf) {
      const salt = randomSalt();
      finalProfile = {
        ...localProf,
        pwSalt: salt,
        pwHash: await hashPassword(salt, password)
      };
    } else {
      const salt = randomSalt();
      finalProfile = {
        pwSalt: salt,
        pwHash: await hashPassword(salt, password),
        history: {},
        byExercise: {}
      };
    }

    const nextProfiles = { ...storeRef.current.profiles };
    if (localKey && localKey !== targetKey) {
      delete nextProfiles[localKey];
    }
    nextProfiles[targetKey] = finalProfile;

    const nextStore = {
      ...storeRef.current,
      activeProfile: targetKey,
      sessionJoined: true,
      profiles: nextProfiles
    };
    saveStore(nextStore);
    setStore(nextStore);

    const synced = await pushCloudMember(targetKey, finalProfile);
    setCloudStatus(synced ? { text: "Cloud Synced", tone: "ok" } : { text: "Local Only", tone: "warn" });
    setStatus({ text: `Signed in as ${targetKey}`, tone: "" });
    return { ok: true };
  }, []);

  const handleSwitchMember = useCallback(() => {
    const nextStore = { ...storeRef.current, sessionJoined: false };
    saveStore(nextStore);
    setStore(nextStore);
    setFps(null);
    setStatus({ text: "Idle", tone: "" });
  }, []);

  const handleIncrementRep = useCallback(
    (exerciseKey) => {
      const today = dateKey();
      setStore((prev) => {
        const key = prev.activeProfile;
        const prof = prev.profiles[key] || { history: {}, byExercise: {} };
        const dayMap = { ...(prof.byExercise?.[today] || {}) };
        dayMap[exerciseKey] = (dayMap[exerciseKey] || 0) + 1;

        const nextProf = {
          ...prof,
          history: {
            ...(prof.history || {}),
            [today]: (prof.history?.[today] || 0) + 1
          },
          byExercise: {
            ...(prof.byExercise || {}),
            [today]: dayMap
          }
        };
        const nextStore = {
          ...prev,
          profiles: { ...prev.profiles, [key]: nextProf }
        };
        saveStore(nextStore);
        return nextStore;
      });
      scheduleCloudSync(storeRef.current.activeProfile);
    },
    [scheduleCloudSync]
  );

  const handleResetExercise = useCallback(
    (exerciseKey) => {
      const today = dateKey();
      setStore((prev) => {
        const key = prev.activeProfile;
        const prof = prev.profiles[key];
        if (!prof) return prev;
        const dayMap = { ...(prof.byExercise?.[today] || {}) };
        const exCount = dayMap[exerciseKey] || 0;
        delete dayMap[exerciseKey];

        const nextHist = { ...(prof.history || {}) };
        const remaining = Math.max(0, (nextHist[today] || 0) - exCount);
        if (remaining > 0) nextHist[today] = remaining;
        else delete nextHist[today];

        const nextProf = {
          ...prof,
          history: nextHist,
          byExercise: { ...(prof.byExercise || {}), [today]: dayMap }
        };
        const nextStore = {
          ...prev,
          profiles: { ...prev.profiles, [key]: nextProf }
        };
        saveStore(nextStore);
        return nextStore;
      });
      scheduleCloudSync(storeRef.current.activeProfile);
    },
    [scheduleCloudSync]
  );

  const handleExport = useCallback(() => {
    const blob = new Blob([JSON.stringify(storeRef.current, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pulserep-backup-${dateKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleImport = useCallback((file) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const incoming = JSON.parse(String(reader.result));
        if (!incoming || !incoming.profiles) throw new Error("Invalid backup file");
        setStore((prev) => {
          const nextProfiles = { ...prev.profiles };
          Object.entries(incoming.profiles).forEach(([k, v]) => {
            const norm = normalizeName(k);
            nextProfiles[norm] = mergeProfileData(nextProfiles[norm], v);
          });
          const nextStore = { ...prev, profiles: nextProfiles };
          saveStore(nextStore);
          return nextStore;
        });
      } catch (err) {
        alert("Could not import backup: " + err.message);
      }
    };
    reader.readAsText(file);
  }, []);

  const isJoined = Boolean(
    store.sessionJoined && store.activeProfile && store.profiles[store.activeProfile]
  );
  const activeProfile = isJoined ? store.profiles[store.activeProfile] : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12h4l3-7 4 14 3-7h4" />
            </svg>
          </div>
          <span className="brand-name">PulseRep</span>
        </div>

        <nav className="nav-tabs" aria-label="Primary views">
          <button
            type="button"
            className={`nav-tab ${tab === "tracker" ? "active" : ""}`}
            onClick={() => switchTab("tracker")}
          >
            Live Tracker
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "activity" ? "active" : ""}`}
            onClick={() => switchTab("activity")}
          >
            Activity Graph
          </button>
        </nav>

        <div className="topbar-right">
          <div className="member-bar">
            <span className="member-name">{isJoined ? store.activeProfile : "Guest"}</span>
            <button type="button" className="btn-ghost" onClick={handleSwitchMember}>
              Switch
            </button>
          </div>
          <span className={`meta-chip ${cloudStatus.tone}`}>{cloudStatus.text}</span>
          {fps !== null && <span className="meta-chip">{fps} FPS</span>}
          <span className={`meta-chip ${status.tone}`}>{status.text}</span>
        </div>
      </header>

      <main className="main-wrap">
        {tab === "tracker" ? (
          <TrackerView
            profileName={store.activeProfile}
            profile={activeProfile}
            onIncrementRep={handleIncrementRep}
            onResetExercise={handleResetExercise}
            onFpsChange={setFps}
            onStatusChange={(text, tone) => setStatus({ text, tone })}
          />
        ) : (
          <ActivityView
            profileName={store.activeProfile}
            profile={activeProfile}
            onExport={handleExport}
            onImport={handleImport}
          />
        )}
      </main>

      {!isJoined && <JoinGate store={store} onJoin={handleJoin} />}
    </div>
  );
}
