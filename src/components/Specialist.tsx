"use client";
import { useEffect, useRef, useState } from "react";
import { api, useAction, useLive } from "../lib/client";
import { OUTCOMES, READY_REPLIES, RESCUE_MESSAGE, STATES, type VisitorState } from "../lib/texts";
import { Brand, Choice, Composer, Err, Log, type Message } from "./ui";

type Person = { id: string; pseudo: string; subject: string; state: VisitorState; minor: boolean; waited: number; present: boolean };
type State = {
  me: { name: string; available: boolean };
  queue: (Person & { firstWord: string })[];
  current: (Person & { messages: Message[] }) | null;
};

export function Specialist({ siteName, onLost }: { siteName: string; onLost: () => void }) {
  const { data, offline, typing, refresh, sendTyping } = useLive<State>("staff/state", "staff", true, onLost);
  const [selected, setSelected] = useState("");
  const [closing, setClosing] = useState<{ pseudo: string; left: boolean } | null>(null);
  const [closed, setClosed] = useState(false);
  const { error, run } = useAction();

  const waiting = data?.queue.length ?? 0;
  useEffect(() => { document.title = waiting ? `(${waiting}) Accueil` : "Accueil"; }, [waiting]);

  // L'usager est parti le premier : on demande quand même l'issue de la séance.
  const before = useRef<State["current"]>(null);
  const endedHere = useRef("");
  const current = data?.current ?? null;
  useEffect(() => {
    const last = before.current;
    if (last && !current && last.id !== endedHere.current) setClosing({ pseudo: last.pseudo, left: true });
    before.current = current;
  }, [current]);

  async function end(outcome: string) {
    endedHere.current = current?.id ?? "";
    try { await api("staff/end", { outcome }); } catch (e) { endedHere.current = ""; throw e; }
    await refresh();
    setClosing(null);
    setClosed(true);
    setSelected("");
  }

  const available = data?.me.available ?? true;
  const setAvailable = (on: boolean) => run(async () => { await api("staff/available", { on }); await refresh(); });

  let view = null;
  if (closed && !current) view = (
    <main className="scroll"><div className="page">
      <h1>Séance clôturée</h1>
      <p role="status">{waiting === 0 ? "Personne n’attend." : waiting === 1 ? "Une personne attend encore." : `${waiting} personnes attendent encore.`}</p>
      <button type="button" className="btn" onClick={() => setClosed(false)}>Voir les demandes</button>
      <button type="button" className="btn soft" onClick={() => { setClosed(false); void setAvailable(false); }}>Faire une pause</button>
    </div></main>
  );
  else if (closing) view = <Closing {...closing} onBack={() => setClosing(null)} onDone={end} />;
  else if (current) view = <Session key={current.id} person={current} typing={typing} sendTyping={sendTyping} refresh={refresh}
    onClose={() => setClosing({ pseudo: current.pseudo, left: false })} />;
  else if (data) view = <Desk state={data} selected={selected} select={setSelected} refresh={refresh} />;

  return (
    <div className="app">
      <header className="header">
        <Brand name={siteName} sub="Spécialistes" />
        {data && <button type="button" className={`btn sm ${available ? "mint" : "yellow"}`} aria-pressed={available} onClick={() => setAvailable(!available)}>
          <span aria-hidden="true" className="dot" />{available ? "Disponible" : "En pause"}</button>}
        {/* Pendant une séance, partir couperait l'échange : il faut d'abord la clôturer. */}
        {!current && <button type="button" className="btn soft sm" onClick={() => run(async () => { await api("staff/logout", null); onLost(); })}>Quitter</button>}
      </header>
      {offline && <p role="status" className="offline">Connexion perdue. On réessaie…</p>}
      <Err>{error}</Err>
      {view}
    </div>
  );
}

const wait = (min: number) => (min < 1 ? "à l’instant" : `${min} min`);

function Desk({ state, selected, select, refresh }: {
  state: State; selected: string; select: (id: string) => void; refresh: () => Promise<void>;
}) {
  const { busy, error, run, setError } = useAction();
  const person = state.queue.find((p) => p.id === selected);
  const { available } = state.me;
  return (
    <main className={`desk${person ? " open" : ""}`}>
      <div className="list">
        <h1>Demandes en attente</h1>
        {!available && <p role="status" className="notice">Vous êtes en pause.</p>}
        {state.queue.length === 0 && <p>Personne n’attend.</p>}
        {state.queue.map((p) => (
          <button key={p.id} type="button" className="item" aria-pressed={p.id === selected} onClick={() => { setError(""); select(p.id); }}>
            <span aria-hidden="true" className={`avatar${p.state === "ok" ? "" : " alert"}`}>{p.pseudo[0]}</span>
            <span>
              <span className="top"><strong>{p.pseudo}</strong><small>{wait(p.waited)}</small></span>
              <span className="muted">{p.subject}</span>
              <span className="tags">
                <span className={`tag${p.state === "ok" ? "" : " alert"}`}>{STATES[p.state].staff}</span>
                {!p.present && <span className="tag grey">Page fermée</span>}
              </span>
            </span>
          </button>
        ))}
      </div>
      <section className="detail" aria-label="Détail de la demande">
        {!person ? <p className="empty">Choisissez une demande pour la lire.</p> : (
          <div className="page">
            <button type="button" className="link back" onClick={() => select("")}>Retour aux demandes</button>
            <h2 className="lead">{person.pseudo}</h2>
            <dl>
              <div><dt>Sujet</dt><dd>{person.subject}</dd></div>
              <div><dt>État déclaré</dt><dd>{STATES[person.state].staff}</dd></div>
              <div><dt>Attente</dt><dd>{wait(person.waited)}</dd></div>
            </dl>
            {person.firstWord && <div className="card"><strong>Premier message</strong><span className="wrap">{person.firstWord}</span></div>}
            <Err>{error}</Err>
            <button type="button" className="btn" disabled={!available || busy}
              onClick={() => run(async () => { await api("staff/take", { id: person.id }); await refresh(); })}>{available ? "Prendre en charge" : "En pause"}</button>
          </div>
        )}
      </section>
    </main>
  );
}

function Session({ person, typing, sendTyping, refresh, onClose }: {
  person: NonNullable<State["current"]>; typing: boolean; sendTyping: () => void; refresh: () => Promise<void>; onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const { busy, error, run } = useAction();
  const send = (text: string, done?: () => void) => { if (text.trim()) void run(async () => { await api("staff/message", { text }); done?.(); await refresh(); }); };
  return (
    <main className="session">
      <aside className="side">
        <div className="row">
          <h1>{person.pseudo}</h1>
          <button type="button" className="btn white sm" onClick={onClose}>Clôturer</button>
        </div>
        <p className="small">{person.subject}. État déclaré : {STATES[person.state].staff}</p>
        {!person.present && <p role="status" className="notice small">La personne n’est plus connectée. Elle peut encore revenir.</p>}
        <button type="button" className="btn redsoft sm" disabled={busy} onClick={() => send(RESCUE_MESSAGE)}>Envoyer les numéros de secours</button>
        <div className="guide">
          <h2>Repères</h2>
          <p>D’abord : en sécurité ? Avec quelqu’un ?</p>
          <p>Ni nom, ni photo. L’adresse seulement pour les secours.</p>
          <p>Moins de 18 ans : orienter, sans couper le chat en cas de danger.</p>
        </div>
      </aside>
      <div className="chat">
        <Log messages={person.messages} mine="staff" other={person.pseudo} typing={typing} />
        <Composer label="Votre réponse" value={draft} busy={busy} error={error}
          onChange={(v) => { setDraft(v); if (v) sendTyping(); }} onSend={() => send(draft, () => setDraft(""))}>
          <div role="group" aria-label="Réponses prêtes" className="ready">
            {READY_REPLIES.map(([name, text]) => <button key={name} type="button" className="chip" onClick={() => setDraft(text)}>{name}</button>)}
          </div>
        </Composer>
      </div>
    </main>
  );
}

function Closing({ pseudo, left, onBack, onDone }: { pseudo: string; left: boolean; onBack: () => void; onDone: (outcome: string) => Promise<void> }) {
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number] | "">("");
  const { busy, error, run, setError } = useAction();
  return (
    <main className="scroll"><div className="page">
      {!left && <button type="button" className="link" onClick={onBack}>Retour à la discussion</button>}
      <h1>{left ? `La séance avec ${pseudo} est terminée` : `Clôturer la séance avec ${pseudo}`}</h1>
      <h2>Issue</h2>
      <Choice label="Issue de la séance" column options={OUTCOMES.map((o) => [o, o] as const)} value={outcome} onChange={(o) => { setOutcome(o); setError(""); }} />
      <Err>{error}</Err>
      <button type="button" className="btn" disabled={busy}
        onClick={() => { if (!outcome) setError("Choisissez comment la séance s’est terminée."); else void run(() => onDone(outcome)); }}>{left ? "Valider" : "Clôturer la séance"}</button>
    </div></main>
  );
}
