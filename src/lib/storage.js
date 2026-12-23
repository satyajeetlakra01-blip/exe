export const SUPABASE_URL = "https://mhxzvnlwdcbckdjptsks.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_K7H4XngqNmNxwtYHxKQPRw_-SVwxyuo";
export const MEMBERS_TABLE = "pulserep_members";
export const STORAGE_KEY = "repcounter_ai_history_v1";
export const PROFILES_KEY = "repcounter_ai_profiles_v1";

export function normalizeName(raw) {
  return String(raw || "").trim().toLowerCase();
}

export function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseDateKey(k) {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function formatLongDate(k) {
  return parseDateKey(k).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

export function randomSalt() {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashPassword(salt, password) {
  const enc = new TextEncoder().encode(`${salt}:${password}`);
  const buf = await globalThis.crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function computeStreaks(dayCountMap, refDate = new Date()) {
  const today = new Date(refDate);
  today.setHours(0, 0, 0, 0);

  let current = 0;
  const cursor = new Date(today);
  if (!dayCountMap[dateKey(cursor)]) cursor.setDate(cursor.getDate() - 1);
  while (dayCountMap[dateKey(cursor)] > 0) {
    current += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const active = Object.keys(dayCountMap)
    .filter((k) => dayCountMap[k] > 0)
    .sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const k of active) {
    const dt = parseDateKey(k);
    run = prev && Math.round((dt - prev) / 86400000) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = dt;
  }

  return { current, longest, todayReps: dayCountMap[dateKey(today)] || 0 };
}

export function intensityLevel(count, maxCount) {
  if (count <= 0) return 0;
  if (maxCount <= 1) return 4;
  const ratio = count / maxCount;
  if (ratio < 0.25) return 1;
  if (ratio < 0.5) return 2;
  if (ratio < 0.75) return 3;
  return 4;
}

export function findProfileKeyCaseInsensitive(profiles, rawName) {
  const target = normalizeName(rawName);
  if (!target || !profiles) return null;
  if (Object.prototype.hasOwnProperty.call(profiles, target)) return target;
  return Object.keys(profiles).find((k) => normalizeName(k) === target) || null;
}

export function mergeProfileData(localProf, cloudProf) {
  const mergedHist = { ...(localProf?.history || {}) };
  Object.entries(cloudProf?.history || {}).forEach(([d, v]) => {
    mergedHist[d] = Math.max(mergedHist[d] || 0, v || 0);
  });
  const mergedEx = { ...(localProf?.byExercise || {}) };
  Object.entries(cloudProf?.by_exercise || cloudProf?.byExercise || {}).forEach(([d, map]) => {
    mergedEx[d] = { ...(mergedEx[d] || {}) };
    Object.entries(map || {}).forEach(([ex, v]) => {
      mergedEx[d][ex] = Math.max(mergedEx[d][ex] || 0, v || 0);
    });
  });
  return {
    pwSalt: cloudProf?.pw_salt || localProf?.pwSalt || "",
    pwHash: cloudProf?.pw_hash || localProf?.pwHash || "",
    history: mergedHist,
    byExercise: mergedEx
  };
}

export function loadStore() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROFILES_KEY));
    if (parsed && parsed.profiles && Object.keys(parsed.profiles).length > 0) {
      if (parsed.profiles.Me && !parsed.profiles.satyajeet) {
        parsed.profiles.satyajeet = parsed.profiles.Me;
        delete parsed.profiles.Me;
        if (parsed.activeProfile === "Me") parsed.activeProfile = "satyajeet";
        saveStore(parsed);
      }
      if (!parsed.activeProfile || !parsed.profiles[parsed.activeProfile]) {
        parsed.activeProfile = Object.keys(parsed.profiles)[0];
      }
      return parsed;
    }
  } catch (_) {}

  let legacy = {};
  try {
    legacy = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch (_) {}

  const store = {
    activeProfile: "satyajeet",
    sessionJoined: false,
    profiles: {
      satyajeet: {
        history: { ...legacy },
        byExercise: {}
      }
    }
  };
  const today = dateKey();
  if (legacy[today] > 0) {
    store.profiles.satyajeet.byExercise[today] = { curl: legacy[today] };
  }
  saveStore(store);
  return store;
}

export function saveStore(store) {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(store));
    const owner = store.profiles.satyajeet || store.profiles.Me;
    if (owner && owner.history) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(owner.history));
    }
  } catch (_) {}
}

export async function fetchCloudMember(rawName) {
  const canonical = normalizeName(rawName);
  if (!canonical) return { status: "ok", data: null };
  try {
    const url = `${SUPABASE_URL}/rest/v1/${MEMBERS_TABLE}?select=name,pw_salt,pw_hash,history,by_exercise&name=ilike.${encodeURIComponent(canonical)}&limit=5`;
    const res = await fetch(url, {
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Accept: "application/json"
      }
    });
    if (!res.ok) return { status: "error", data: null };
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return { status: "ok", data: null };
    // Prefer exact lowercase match if multiple case-variant rows exist, else merge them cleanly
    const exactLower = rows.find((r) => r.name === canonical);
    if (rows.length === 1) return { status: "ok", data: rows[0] };
    let combined = exactLower || rows[0];
    for (const r of rows) {
      if (r === combined) continue;
      const merged = mergeProfileData(
        { pwSalt: combined.pw_salt, pwHash: combined.pw_hash, history: combined.history, byExercise: combined.by_exercise },
        r
      );
      combined = {
        name: combined.name,
        pw_salt: combined.pw_salt || r.pw_salt,
        pw_hash: combined.pw_hash || r.pw_hash,
        history: merged.history,
        by_exercise: merged.byExercise
      };
    }
    return { status: "ok", data: combined };
  } catch (_) {
    return { status: "offline", data: null };
  }
}

export async function pushCloudMember(name, profile) {
  if (!name || !profile) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${MEMBERS_TABLE}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal"
      },
      body: JSON.stringify({
        name,
        pw_salt: profile.pwSalt || "",
        pw_hash: profile.pwHash || "",
        history: profile.history || {},
        by_exercise: profile.byExercise || {},
        updated_at: new Date().toISOString()
      })
    });
    return res.ok;
  } catch (_) {
    return false;
  }
}
