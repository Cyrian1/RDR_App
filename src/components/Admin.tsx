"use client";
import { useState } from "react";
import { api, useAction, useLive } from "../lib/client";
import { CHECK_KEYS, CHECKS, type Check } from "../lib/texts";
import { Reports, type Report } from "./Reports";
import { Brand, Choice, Err, Modal } from "./ui";

type Status = "pending" | "approved" | "suspended" | "refused";
type Account = {
  id: string; status: Status; email: string; fullName: string; displayName: string; structure: string; job: string;
  createdAt: string; checks: Check[]; note: string | null; decidedAt: string | null; decidedBy: string | null;
};

const TABS: [Status, string][] = [["pending", "À vérifier"], ["approved", "Approuvés"], ["suspended", "Suspendus"], ["refused", "Refusés"]];
const EMPTY: Record<Status, string> = {
  pending: "Aucune demande à vérifier.", approved: "Aucun spécialiste approuvé.", suspended: "Aucun compte suspendu.", refused: "Aucune demande refusée.",
};
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function Admin({ siteName, onLost }: { siteName: string; onLost: () => void }) {
  const { data, offline, refresh } = useLive<Account[]>("admin/staff", "staff", true, onLost);
  const reports = useLive<Report[]>("admin/reports", "staff", true, onLost);
  const [section, setSection] = useState<"staff" | "reports">("staff");
  const open = reports.data?.filter((r) => !r.closedAt).length ?? 0;
  const [tab, setTab] = useState<Status>("pending");
  const [selected, setSelected] = useState("");
  const { error, run } = useAction();
  const list = data?.filter((a) => a.status === tab) ?? [];
  const account = list.find((a) => a.id === selected);
  return (
    <div className="app">
      <header className="header">
        <Brand name={siteName} sub="Administration" />
        <button type="button" className="btn soft sm" onClick={() => run(async () => { await api("staff/logout", null); onLost(); })}>Quitter</button>
      </header>
      {offline && <p role="status" className="offline">Connexion perdue. On réessaie…</p>}
      <Err>{error}</Err>
      <nav className="sections" aria-label="Rubriques">
        <Choice label="Rubrique" value={section} onChange={setSection} options={[["staff", "Spécialistes"], ["reports", `Signalements (${open})`]]} />
      </nav>
      {section === "reports" ? <Reports list={reports.data ?? []} refresh={reports.refresh} openAccount={(id) => {
        const a = data?.find((x) => x.id === id);
        if (a) { setTab(a.status); setSelected(a.id); setSection("staff"); }
      }} /> :
      <main className={`desk${account ? " open" : ""}`}>
        <div className="list">
          <h1>Spécialistes</h1>
          <Choice label="Statut" value={tab} onChange={(t) => { setTab(t); setSelected(""); }}
            options={TABS.map(([k, name]) => [k, `${name} (${data?.filter((a) => a.status === k).length ?? 0})`] as const)} />
          {data && list.length === 0 && <p>{EMPTY[tab]}</p>}
          {list.map((a) => (
            <button key={a.id} type="button" className="item" aria-pressed={a.id === selected} onClick={() => setSelected(a.id)}>
              <span aria-hidden="true" className="avatar">{a.fullName[0]}</span>
              <span>
                <span className="top"><strong>{a.fullName}</strong><small>{day(a.createdAt)}</small></span>
                <span className="muted">{a.job}, {a.structure}</span>
              </span>
            </button>
          ))}
        </div>
        <section className="detail" aria-label="Dossier">
          {account ? <File key={account.id + account.status} a={account} refresh={refresh} back={() => setSelected("")} />
            : <p className="empty">Choisissez un dossier.</p>}
        </section>
      </main>}
    </div>
  );
}

type Reasoned = "refuse" | "suspend" | "restore";
const REASONED: Record<Reasoned, { title: string; button: string; effect: string }> = {
  refuse: { title: "Refuser cette demande ?", button: "Refuser", effect: "La personne n’aura pas accès au chat." },
  suspend: { title: "Suspendre ce compte ?", button: "Suspendre", effect: "L’accès est coupé tout de suite. Sa séance en cours repart dans la file." },
  restore: { title: "Rétablir ce compte ?", button: "Rétablir", effect: "La personne pourra de nouveau répondre aux usagers." },
};

function File({ a, refresh, back }: { a: Account; refresh: () => Promise<void>; back: () => void }) {
  const [checks, setChecks] = useState<Check[]>([]);
  const [asking, setAsking] = useState<Reasoned | null>(null);
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();
  const decide = (decision: object) => run(async () => { await api("admin/decide", { id: a.id, decision }); setAsking(null); await refresh(); });
  return (
    <div className="page">
      <button type="button" className="link back" onClick={back}>Retour à la liste</button>
      <h2 className="lead">{a.fullName}</h2>
      <dl>
        <div><dt>Fonction</dt><dd>{a.job}</dd></div>
        <div><dt>Structure</dt><dd>{a.structure}</dd></div>
        <div><dt>E-mail</dt><dd>{a.email}</dd></div>
        <div><dt>Nom affiché aux usagers</dt><dd>{a.displayName}</dd></div>
        <div><dt>Demande reçue</dt><dd>{day(a.createdAt)}</dd></div>
        {a.decidedAt && <div><dt>Dernière décision</dt><dd>{day(a.decidedAt)}, par {a.decidedBy}</dd></div>}
        {a.note && <div><dt>Raison</dt><dd>{a.note}</dd></div>}
      </dl>
      {a.status === "pending" && <>
        <fieldset className="card">
          <legend className="sr">Contrôles</legend>
          <strong>Contrôles à faire</strong>
          {CHECK_KEYS.map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={checks.includes(k)} onChange={(e) => setChecks(e.target.checked ? [...checks, k] : checks.filter((c) => c !== k))} />
              {CHECKS[k]}
            </label>
          ))}
        </fieldset>
        {!asking && <Err>{error}</Err>}
        <button type="button" className="btn" disabled={busy || checks.length < CHECK_KEYS.length} onClick={() => decide({ action: "approve", checks })}>Approuver</button>
        <button type="button" className="btn redsoft" onClick={() => setAsking("refuse")}>Refuser</button>
      </>}
      {a.status !== "pending" && a.checks.length > 0 && <div className="card"><strong>Contrôles faits</strong>{a.checks.map((k) => <span key={k}>✓ {CHECKS[k]}</span>)}</div>}
      {a.status === "approved" && <button type="button" className="btn redsoft" onClick={() => setAsking("suspend")}>Suspendre</button>}
      {a.status === "suspended" && <button type="button" className="btn" onClick={() => setAsking("restore")}>Rétablir</button>}
      {asking && (
        <Modal small label={REASONED[asking].title} onClose={() => setAsking(null)}>
          <h2>{REASONED[asking].title}</h2>
          <p>{REASONED[asking].effect}</p>
          <div className="field">
            <label htmlFor="note">Raison</label>
            <textarea id="note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Err>{error}</Err>
          <button type="button" className={`btn${asking === "restore" ? "" : " red"}`} disabled={busy || !note.trim()} onClick={() => decide({ action: asking, note })}>{REASONED[asking].button}</button>
          <button type="button" className="btn soft" onClick={() => setAsking(null)}>Annuler</button>
        </Modal>
      )}
    </div>
  );
}
