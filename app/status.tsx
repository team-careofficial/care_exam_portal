"use client";
import Link from "next/link";
import { Digits } from "./ui";
import { useEffect, useState } from "react";
type E = { opensAt: string | null; closesAt: string | null; lastStart: string | null; now: number; published: boolean };

export function Status({ exam }: { exam: E }) {
  const [now, setNow] = useState(exam.now);
  useEffect(() => {
    const p0 = performance.now(), id = setInterval(() => setNow(exam.now + performance.now() - p0), 500);
    const back = () => { if (document.visibilityState === "visible") setNow((n) => { if (performance.now() - p0 > 600_000) location.reload(); return n; }); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", back); };
  }, [exam.now]);
  const o = exam.opensAt ? +new Date(exam.opensAt) : null, c = exam.closesAt ? +new Date(exam.closesAt) : null;
  const st = !o || !c || now < o ? "Upcoming" : now < c ? "Live" : "Closed";
  const left = Math.max(0, Math.ceil(((st === "Upcoming" ? o ?? now : c!) - now) / 1000));
  const d = Math.floor(left / 86400), p = (n: number) => String(n).padStart(2, "0");
  const t = `${d ? d + "d " : ""}${p(Math.floor((left % 86400) / 3600))}:${p(Math.floor((left % 3600) / 60))}:${p(left % 60)}`;
  return <div className="panel navy stack">
    <div><span className={"tag " + (st === "Live" ? "ok" : st === "Upcoming" ? "brand" : "")}>{st}</span></div>
    {st === "Upcoming" && (o ? <div><p className="mute">Opens in</p><p className="count num" ><Digits t={t} /></p></div> : <p className="count">Date to be announced</p>)}
    {st === "Live" && <div><p className="mute">Closes in</p><p className="count num" ><Digits t={t} /></p></div>}
    {st === "Closed" && <p className="count">{exam.published ? "Results are out" : "Examination closed"}</p>}
    {st === "Closed" ? <Link className="btn pri wide" href="/result">See your result</Link> : <Link className="btn pri wide" href="/exam">Enter Examination</Link>}
  </div>;
}
