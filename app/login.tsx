"use client";
import { useState } from "react";
import { api } from "./ui";
export function StudentLogin({ note, onDone }: { note?: string; onDone: () => void }) {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return <form className="stack" onSubmit={async (e) => {
    e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setErr("");
    try { await api("/api/login", { studentId: f.get("id"), code: f.get("code") }); onDone(); } catch (x: any) { setErr(x.message); setBusy(false); }
  }}>
    <h1 style={{ fontSize: "2rem" }}>Sign in</h1>
    {note && <p className="msg warn">{note}</p>}
    <label className="f">Student ID<input name="id" required autoCapitalize="characters" autoComplete="username" autoCorrect="off" spellCheck={false} placeholder="26RC…" maxLength={40} /></label>
    <label className="f">Access code<input name="code" required autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="XXXX-XXXX" maxLength={20} /></label>
    {err && <p className="msg bad" role="alert">{err}</p>}
    <button className="btn pri wide" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
  </form>;
}
