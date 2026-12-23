import { useEffect, useRef, useState } from "react";
import { findProfileKeyCaseInsensitive } from "../lib/storage.js";

export default function JoinGate({ store, onJoin }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState({ type: "", text: "Enter your name and password to continue." });
  const nameRef = useRef(null);
  const pwRef = useRef(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = name.trim();
    if (!trimmed) {
      setHint({ type: "", text: "Enter your name and password to continue." });
      return;
    }
    const matchedKey = findProfileKeyCaseInsensitive(store.profiles, trimmed);
    if (matchedKey) {
      const prof = store.profiles[matchedKey];
      if (prof.pwHash) {
        setHint({ type: "ok", text: "Existing member — enter your password to unlock." });
      } else {
        setHint({ type: "ok", text: "Existing member — set a password to lock your saved reps." });
      }
    } else {
      setHint({ type: "", text: "New member or cloud account — enter password to join." });
    }
  }, [name, store.profiles]);

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setHint({ type: "err", text: "Please enter your name." });
      nameRef.current?.focus();
      return;
    }
    if (password.length < 4) {
      setHint({ type: "err", text: "Password must be at least 4 characters." });
      pwRef.current?.focus();
      return;
    }
    setBusy(true);
    setHint({ type: "", text: "Verifying..." });
    try {
      const res = await onJoin(trimmed, password);
      if (!res.ok) {
        setHint({ type: "err", text: res.error || "Incorrect password." });
        setPassword("");
        pwRef.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gate-backdrop" role="dialog" aria-modal="true" aria-labelledby="join-heading">
      <form className="gate-card" onSubmit={handleSubmit}>
        <div>
          <span className="section-label">PulseRep Member Check-In</span>
          <h1 id="join-heading" style={{ marginTop: 6 }}>Sign in or join</h1>
          <p style={{ marginTop: 4 }}>
            Your reps, streaks, and activity graph load under your name and password.
          </p>
        </div>

        <input
          ref={nameRef}
          className="text-input"
          type="text"
          maxLength={32}
          placeholder="Your name"
          autoComplete="username"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <div className="pw-wrap">
          <input
            ref={pwRef}
            className="text-input"
            type={showPw ? "text" : "password"}
            maxLength={64}
            placeholder="Password (min 4 characters)"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="pw-toggle"
            onClick={() => setShowPw((v) => !v)}
          >
            {showPw ? "Hide" : "Show"}
          </button>
        </div>

        <div className={`gate-hint ${hint.type}`}>{hint.text}</div>

        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Verifying..." : "Verify & Open"}
        </button>
      </form>
    </div>
  );
}
