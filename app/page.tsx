import Link from "next/link";
import { connection } from "next/server";
import { publicExam } from "@/lib/exam";
import { Credit, Logo, Organizer } from "./ui";
import { Status } from "./status";

const f = (t: string | null, o: Intl.DateTimeFormatOptions) => (t ? new Date(t).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", hour12: true, ...o }) : null);

export default async function Home() {
  await connection();
  const e = await publicExam();
  const t: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
  return <div className="wrap">
    <header className="top"><Logo /><div className="row"><Organizer name={e.organizer} /></div></header>
    <main>
      <section className="hero">
        <div><h1>{e.title}</h1><p className="lead">One attempt, {e.duration} minutes. Your timer starts when you press Start and does not pause.</p></div>
        <Status exam={e} />
      </section>
      <dl className="facts">
        <div><dt>Date</dt><dd>{f(e.opensAt, { day: "numeric", month: "long", year: "numeric" }) ?? "To be announced"}</dd></div>
        <div><dt>Open (Dhaka time)</dt><dd>{e.opensAt ? `${f(e.opensAt, t)} – ${f(e.closesAt, t)}` : "To be announced"}</dd></div>
        <div><dt>Last starting time</dt><dd>{f(e.lastStart, t) ?? "To be announced"}</dd></div>
        {e.resultsAt && <div><dt>Results</dt><dd>{f(e.resultsAt, { day: "numeric", month: "long", ...t })}</dd></div>}
        <div><dt>Paper</dt><dd>{e.questions} questions, {e.marks} marks</dd></div>
      </dl>
      <section className="cols">
        <div><h2>Before you start</h2><ul>
          <li>Sign in early. All instructions appear before you start.</li>
          <li>Use a charged phone or computer and a steady connection.</li>
          <li>Keep your Unique ID ready. You choose your name, then type it.</li>
          <li>Close other apps and turn on Do Not Disturb, so calls do not interrupt you.</li>
          <li>Everyone gets a different set of questions with the same topics and difficulty.</li>
          <li>Written answers can be in English or Bangla.</li>
          <li>Answers save automatically. If your connection drops, keep writing. The timer keeps running.</li>
        </ul></div>
        <div><h2>Fair examination policy</h2><ul>
          <li>Work alone. Do not use AI tools, notes, websites or help from others.</li>
          <li>The portal records when you leave the examination page, for how long, and any copy or paste attempts.</li>
          <li>It does not use your camera or microphone, and cannot see your other apps.</li>
          {e.cancelAt > 0 ? <li><b>Leaving the examination page {e.cancelAt} times cancels your examination.</b> Another app or tab, a phone call and a locked screen all count.</li>
            : <li>Leaving the page does not reduce your marks automatically. A person reviews every flagged case.</li>}
        </ul></div>
      </section>
    </main>
    <footer className="foot row between small mute"><span>{e.support ? `Need help? ${e.support}` : "Need help? Contact your course instructor."}</span><span className="row"><Link href="/result">Results</Link><Link href="/admin">Administrator</Link></span></footer>
    <div style={{ paddingBottom: 32 }}><Credit /></div>
  </div>;
}
