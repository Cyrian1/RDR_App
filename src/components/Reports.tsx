"use client";
import { useState } from "react";
import { api, useAction } from "../lib/client";
import { Err, type Message } from "./ui";

export type Report = {
  id: string; reason: string; staffId: string | null; staffName: string; note: string; hasCopy: boolean;
  reply: string | null; createdAt: string; closedAt: string | null;
};
const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const late = (r: Report) => !r.closedAt && Date.now() - Date.parse(r.createdAt) > 24 * 3600_000;

export function Reports({ list, refresh, openAccount }: { list: Report[]; refresh: () => Promise<void>; openAccount: (id: string) => void }) {
  const [selected, setSelected] = useState("");
  const report = list.find((r) => r.id === selected);
  return (
    <main className={`desk${report ? " open" : ""}`}>
      <div className="list">
        <h1>Signalements</h1>
        {list.length === 0 && <p>Aucun signalement.</p>}
        {list.map((r) => (
          <button key={r.id} type="button" className="item" aria-pressed={r.id === selected} onClick={() => setSelected(r.id)}>
            <span>
              <strong>{r.reason}</strong>
              <span className="muted">{when(r.createdAt)}</span>
              <span className="tags">
                <span className={`tag${r.closedAt ? "" : " alert"}`}>{r.closedAt ? "Répondu" : "À traiter"}</span>
                {late(r) && <span className="tag alert">Plus de 24 h</span>}
              </span>
            </span>
          </button>
        ))}
      </div>
      <section className="detail" aria-label="Signalement">
        {report ? <Detail key={report.id} r={report} refresh={refresh} back={() => setSelected("")} openAccount={openAccount} />
          : <p className="empty">Choisissez un signalement.</p>}
      </section>
    </main>
  );
}

function Detail({ r, refresh, back, openAccount }: { r: Report; refresh: () => Promise<void>; back: () => void; openAccount: (id: string) => void }) {
  const [copy, setCopy] = useState<Message[] | null>(null);
  const [reply, setReply] = useState("");
  const { busy, error, run } = useAction();
  return (
    <div className="page">
      <button type="button" className="link back" onClick={back}>Retour à la liste</button>
      <h2 className="lead">{r.reason}</h2>
      <dl>
        <div><dt>Reçu</dt><dd>{when(r.createdAt)}</dd></div>
        <div><dt>Spécialiste</dt><dd>{r.staffName}</dd></div>
      </dl>
      {r.staffId && <button type="button" className="link" onClick={() => openAccount(r.staffId!)}>Voir son compte, pour le suspendre si besoin</button>}
      <div className="card"><strong>Ce que dit l’usager</strong><span className="wrap">{r.note || "Rien de plus."}</span></div>
      {r.closedAt ? <div className="card"><strong>Réponse envoyée</strong><span className="wrap">{r.reply}</span></div> : <>
        {!r.hasCopy && <p className="muted">L’usager n’a pas joint la discussion.</p>}
        {r.hasCopy && !copy && <>
          <button type="button" className="btn soft" disabled={busy} onClick={() => run(async () => setCopy(await api<Message[]>("admin/reports/read", { id: r.id })))}>Lire la discussion jointe</button>
          <p className="small muted">Chaque lecture est enregistrée.</p>
        </>}
        {copy && <div className="card">{copy.map((m) => <p key={m.id} className="wrap"><strong>{m.from === "visitor" ? "Usager" : m.from === "staff" ? "Spécialiste" : "Info"} :</strong> {m.text}</p>)}</div>}
        <div className="field">
          <label htmlFor="reply">Réponse à l’usager</label>
          <span className="small muted">La discussion jointe sera effacée après l’envoi.</span>
          <textarea id="reply" rows={4} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} />
        </div>
        <Err>{error}</Err>
        <button type="button" className="btn" disabled={busy || !reply.trim()}
          onClick={() => run(async () => { await api("admin/reports/reply", { id: r.id, reply }); await refresh(); })}>Répondre et clore</button>
      </>}
    </div>
  );
}
