"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "./ui";
type N = { id: number; name: string };
const initials = (n: string) => n.replace(/^(md|mst|s\.?m|h\.?m)\.?\s+/i, "").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

export function StudentLogin({ note, onDone }: { note?: string; onDone: () => void }) {
  const [names, setNames] = useState<N[] | null>(null), [who, setWho] = useState<N | null>(null), [q, setQ] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const load = () => { setErr(""); api("/api/names", { test: new URLSearchParams(location.search).has("test") }).then((r) => setNames(r.names)).catch((e) => setErr(e.message || "Cannot reach the server.")); };
  useEffect(load, []);
  useEffect(() => { if (who) { window.scrollTo(0, 0); input.current?.focus(); } }, [who]);

  if (who) return <form className="stack" onSubmit={async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { await api("/api/login", { participant: who.id, code: new FormData(e.currentTarget).get("code") }); onDone(); } catch (x: any) { setErr(x.message || "Cannot reach the server. Try again."); setBusy(false); }
  }}>
    <div><p className="mute">Signing in as</p><h1 style={{ fontSize: "1.9rem", marginTop: 4 }}>{who.name}</h1></div>
    <label className="f">Your Unique ID<input ref={input} className="uid" name="code" required autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="26RC…-XXXX" maxLength={30} aria-describedby="uid-help" /></label>
    <p id="uid-help" className="small mute">Your instructor sent it to you. Capital letters and the dash do not matter.</p>
    {err && <p className="msg bad" role="alert">{err}</p>}
    <button className="btn pri wide" disabled={busy}>{busy ? "Checking…" : "Continue"}</button>
    <button type="button" className="btn wide" onClick={() => { setWho(null); setErr(""); }}>← This is not me</button>
  </form>;
  const list = names?.filter((n) => n.name.toLowerCase().includes(q.trim().toLowerCase()));
  return <div className="stack">
    <div><h1 style={{ fontSize: "2rem" }}>Find your name</h1><p className="mute" style={{ marginTop: 6 }}>Tap your name. Then type your Unique ID.</p></div>
    {note && <p className="msg warn">{note}</p>}
    {err && <div className="stack"><p className="msg bad" role="alert">{err}</p><button className="btn" onClick={load}>Try again</button></div>}
    {!names && !err && <p className="mute">Loading names…</p>}
    {names && <><input type="search" aria-label="Search names" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="names">{list!.map((n) => <button key={n.id} onClick={() => setWho(n)}><i aria-hidden>{initials(n.name)}</i>{n.name}</button>)}</div>
      {!list!.length && <p className="mute">No name matches. If yours is missing, contact your instructor.</p>}</>}
  </div>;
}
