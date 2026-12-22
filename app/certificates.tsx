"use client";
import { useEffect, useState } from "react";
import { api } from "./ui";

const TITLE = { course: "Robotics Mastery 2026", olympiad: "Robotics Olympiad 2026" } as const;
type Kind = keyof typeof TITLE;

/** Shows nothing until the student has a certificate to download. */
export function Certificates() {
  const [kinds, setKinds] = useState<Kind[]>([]);
  useEffect(() => { api("/api/exam", { action: "certificates" }).then((r: { kinds: Kind[] }) => setKinds(r.kinds)).catch(() => {}); }, []);
  if (!kinds.length) return null;
  const url = (k: Kind, t: string) => `/api/certificate?kind=${k}&type=${t}`;
  return <section className="stack" style={{ gap: 20 }}>
    <div><h2>Your certificates</h2><p className="mute bn" lang="bn">PDF বা PNG চাপলে ফোনে save হবে। না হলে ছবির উপর চেপে ধরে save করুন।</p></div>
    {kinds.map((k) => <div className="card" key={k} style={{ gap: 14 }}>
      <b>{TITLE[k]}</b>
      <img src={url(k, "png") + "&view"} alt={`${TITLE[k]} certificate`} width={2000} height={1414} style={{ width: "100%", height: "auto", display: "block" }} />
      <div className="row"><a className="btn pri" href={url(k, "pdf")} download>Download PDF</a><a className="btn" href={url(k, "png")} download>Download PNG</a></div>
    </div>)}
  </section>;
}
