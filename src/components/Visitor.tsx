"use client";
import { useEffect, useRef, useState } from "react";
import { api, useAction, useLive } from "../lib/client";
import { RATINGS, REPORT_REASONS, STATES, SUBJECTS, type VisitorState } from "../lib/texts";
import { SiteHeader, useQuit } from "./SiteHeader";
import { ArrowIcon, Choice, Composer, Emergency, Err, Field, Log, Modal, type Message } from "./ui";

type Chat = {
  status: "waiting" | "active" | "closed"; minor: boolean; urgent: boolean; pseudo: string; kept: boolean;
  ahead: number; staffPresent: boolean; staffName: string; messages: Message[];
};
type State = {
  open: boolean; hours: { from: number; to: number };
  user: { pseudo: string; keepHistory: boolean } | null; chat: Chat | null;
};
type Screen = "home" | "entry" | "minor" | "request" | "signup" | "login" | "history" | "erased" | "follow";

const ANIMALS = ["Loutre", "Comète", "Tilleul", "Galet", "Mésange", "Renard", "Bruyère", "Écume", "Hibou", "Érable"];
const randomPseudo = () => `${ANIMALS[Math.floor(Math.random() * ANIMALS.length)]} ${Math.floor(Math.random() * 990) + 10}`;

export function Visitor({ siteName, exitUrl, initial }: { siteName: string; exitUrl: string; initial: State }) {
  const [hasChat, setHasChat] = useState(false);
  const { data, offline, typing, refresh, sendTyping } = useLive<State>("visitor/state", "visitor", hasChat);
  const state = data ?? initial;
  const chat = state.chat;
  const [screen, setScreen] = useState<Screen>("home");
  const [emergency, setEmergency] = useState(false);
  const [pseudo, setPseudo] = useState("");

  // Le chat a disparu sans action ici (effacé après un délai, ou séance d'un mineur terminée).
  const before = useRef<Chat | null>(null);
  useEffect(() => {
    const last = before.current;
    if (last && !chat) setScreen((s) => (last.minor ? "minor" : s === "home" ? "erased" : s));
    before.current = chat;
    setHasChat(chat !== null);
  }, [chat]);

  // Une page ressortie du cache du navigateur montrerait l'ancien échange.
  useEffect(() => {
    const f = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); };
    addEventListener("pageshow", f);
    return () => removeEventListener("pageshow", f);
  }, []);

  const quit = useQuit(exitUrl);
  const go = (s: Screen) => setScreen(s);
  const goHome = () => { if (state.user) go("history"); else go("home"); };

  let view;
  if (chat && chat.status === "waiting") view = <Waiting chat={chat} state={state} refresh={refresh} onEmergency={() => setEmergency(true)} onCancel={() => go("home")} />;
  else if (chat && chat.status === "active") view = <ActiveChat chat={chat} typing={typing} sendTyping={sendTyping} refresh={refresh} />;
  else if (screen === "signup" || screen === "login") view = <Account key={screen} mode={screen} canKeep={chat !== null && !chat.kept} pseudo={chat?.pseudo ?? pseudo} refresh={refresh} go={go} back={() => go("home")} />;
  else if (screen === "history" && state.user) view = <History user={state.user} refresh={refresh} go={go} />;
  else if (chat) view = <Ended chat={chat} user={state.user !== null} refresh={refresh} go={go} />;
  else if (screen === "entry") view = <Entry pseudo={pseudo || randomPseudo} setPseudo={setPseudo} go={go} goHome={goHome} />;
  else if (screen === "minor") view = <Minor pseudo={pseudo} open={state.open} refresh={refresh} go={go} onEmergency={() => setEmergency(true)} />;
  else if (screen === "request") view = <Request pseudo={state.user?.pseudo ?? pseudo} refresh={refresh} go={go} goHome={goHome} user={state.user !== null} onEmergency={() => setEmergency(true)} />;
  else if (screen === "follow") view = <Follow back={() => go("home")} />;
  else if (screen === "erased") view = (
    <main className="scroll"><div className="page">
      <h1>Discussion supprimée</h1>
      <p>Appareil partagé ? Fermez aussi l’onglet.</p>
      <button type="button" className="btn" onClick={() => go("home")}>Revenir à l’accueil</button>
      <button type="button" className="btn soft" onClick={quit}>Quitter le site</button>
    </div></main>
  );
  else view = <Home state={state} go={go} />;

  return (
    <div className="app">
      <SiteHeader siteName={siteName} exitUrl={exitUrl} onEmergency={() => setEmergency(true)} />
      {offline && <p role="status" className="offline">Connexion perdue. On réessaie…</p>}
      {view}
      {emergency && <Emergency onClose={() => setEmergency(false)} />}
    </div>
  );
}

type Go = (s: Screen) => void;
type Refresh = () => Promise<void>;

function Home({ state, go }: { state: State; go: Go }) {
  const { from, to } = state.hours;
  const always = from === 0 && to === 24;
  return (
    <main className="scroll"><div className="home">
      <section className="hero">
        <div>
          <h1>Parlez de votre consommation, <em>sans être jugé</em></h1>
          <p className="lead">Réduire, arrêter ou simplement poser une question : un ou une spécialiste de la réduction des risques vous répond par écrit.</p>
          {state.open ? (
            <div className="stack">
              <button type="button" className="btn mint big" onClick={() => go(state.user ? "request" : "entry")}>Commencer une discussion<ArrowIcon /></button>
              <p className="muted small">Sans compte.{!always && ` De ${from} h à ${to} h.`}</p>
            </div>
          ) : (
            <div className="closed">
              <strong className="lead">Le chat rouvre à {from} h</strong>
              <span>D’ici là, Drogues Info Service : <a className="nowrap" href="tel:0800231313">0 800 23 13 13</a>, de 8 h à 2 h, anonyme et gratuit.</span>
            </div>
          )}
          <button type="button" className="link" onClick={() => go(state.user ? "history" : "login")}>{state.user ? "Mes discussions" : "J’ai déjà un compte"}</button>
        </div>
        <section className="example" aria-label="Exemple de discussion inventée">
          <p className="bubble me">Je sors samedi. J’ai peur de faire un mauvais mélange.</p>
          <p className="bubble them">Merci d’en parler avant. Qu’est-ce que vous pensez prendre, et est-ce que quelqu’un sera avec vous ?</p>
          <p className="bubble me">Oui, deux amis. Je vous explique.</p>
          <p className="muted small">Exemple inventé</p>
        </section>
      </section>
      <section className="stack">
        <h2>Comment ça se passe</h2>
        <ol className="steps">
          <li><span aria-hidden="true">1</span>Choisissez un pseudo et un sujet</li>
          <li><span aria-hidden="true">2</span>Patientez un peu</li>
          <li><span aria-hidden="true">3</span>Discutez à votre rythme</li>
        </ol>
      </section>
      <section className="what">
        <h2>La réduction des risques, c’est quoi ?</h2>
        <p>Limiter les dangers liés aux drogues, en partant de là où vous en êtes.</p>
      </section>
      <footer className="foot">
        <a href="/confidentialite">Vie privée</a>
        <a href="/conditions">Règles du chat</a>
        <a href="/mentions-legales">Mentions légales</a>
        <button type="button" className="link" onClick={() => go("follow")}>Suivre un signalement</button>
      </footer>
    </div></main>
  );
}

function Entry({ pseudo, setPseudo, go, goHome }: { pseudo: string | (() => string); setPseudo: (p: string) => void; go: Go; goHome: () => void }) {
  const [name, setName] = useState(pseudo);
  const [age, setAge] = useState<"adult" | "minor" | "">("");
  const [missing, setMissing] = useState(false);
  function next() {
    if (!age) { setMissing(true); return; }
    setPseudo(name.trim() || randomPseudo());
    go(age === "adult" ? "request" : "minor");
  }
  return (
    <main className="scroll"><div className="page">
      <button type="button" className="link" onClick={goHome}>Retour</button>
      <h1>Avant de commencer</h1>
      <div className="card">
        <p>Un ou une spécialiste au compte vérifié vous répond.</p>
        <p>Évitez d’écrire votre nom ou votre adresse.</p>
        <p>Sans compte, la discussion ne se retrouve pas ensuite.</p>
        <p>Vos messages restent entre vous et notre équipe, sauf si une vie est en danger, si un mineur ou une personne fragile subit des violences, ou si la justice l’exige.</p>
        <p>Ce chat ne remplace ni les secours, ni un médecin.</p>
      </div>
      <div className="stack tight">
        <Field label="Votre pseudo" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="row">
          <span className="small muted">Modifiable.</span>
          <button type="button" className="link" onClick={() => setName(randomPseudo())}>En proposer un autre</button>
        </div>
      </div>
      <div className="stack">
        <h2>Quel âge avez-vous ?</h2>
        <Choice label="Votre âge" options={[["adult", "18 ans ou plus"], ["minor", "Moins de 18 ans"]]} value={age} onChange={(a) => { setAge(a); setMissing(false); }} />
        <span className="small muted">Sans justificatif.</span>
        <Err>{missing && "Indiquez votre âge pour continuer."}</Err>
      </div>
      <p className="small">En continuant, vous acceptez les <a href="/conditions">règles du chat</a>. Lisez aussi <a href="/confidentialite">ce que deviennent vos messages</a>.</p>
      <button type="button" className="btn" onClick={next}>Continuer</button>
    </div></main>
  );
}

function Minor({ pseudo, open, refresh, go, onEmergency }: { pseudo: string; open: boolean; refresh: Refresh; go: Go; onEmergency: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <main className="scroll"><div className="page">
      <button type="button" className="link" onClick={() => go("entry")}>Retour</button>
      <h1>Ce chat est fait pour les adultes</h1>
      <p className="lead">D’autres services sont là pour vous.</p>
      <div className="card">
        <p><strong className="lead">Fil Santé Jeunes : <a className="nowrap" href="tel:0800235236">0 800 235 236</a></strong><br />De 12 à 25 ans. Anonyme et gratuit, tous les jours de 9 h à 23 h.</p>
        <p><strong className="lead">Consultations jeunes consommateurs</strong><br />Près de chez vous. Gratuit et confidentiel.</p>
        <p><strong className="lead"><a href="tel:119">119</a></strong><br />Si quelqu’un vous fait du mal. Gratuit, jour et nuit.</p>
      </div>
      <div className="stack">
        <h2>Vous êtes en danger maintenant ?</h2>
        <button type="button" className="btn red" onClick={onEmergency}>Voir les numéros d’urgence</button>
        {open && <button type="button" className="btn soft" disabled={busy}
          onClick={() => run(async () => { await api("visitor/start", { pseudo: pseudo || randomPseudo(), minor: true }); go("home"); await refresh(); })}>
          Je suis en danger, je veux écrire à quelqu’un</button>}
        <Err>{error}</Err>
      </div>
    </div></main>
  );
}

function Request({ pseudo, user, refresh, go, goHome, onEmergency }: {
  pseudo: string; user: boolean; refresh: Refresh; go: Go; goHome: () => void; onEmergency: () => void;
}) {
  const [subject, setSubject] = useState<(typeof SUBJECTS)[number] | "">("");
  const [mood, setMood] = useState<VisitorState | "">("");
  const [firstWord, setFirstWord] = useState("");
  const { busy, error, run, setError } = useAction();
  function send() {
    if (!subject || !mood) { setError("Choisissez un sujet et dites-nous comment vous vous sentez."); return; }
    void run(async () => {
      await api("visitor/start", { pseudo, subject, state: mood, firstWord });
      go("home");
      await refresh();
    });
  }
  return (
    <main className="scroll"><div className="page">
      <button type="button" className="link" onClick={user ? goHome : () => go("entry")}>Retour</button>
      <h1>Choisissez un sujet</h1>
      <Choice label="Sujet" options={SUBJECTS.map((s) => [s, s] as const)} value={subject} onChange={(s) => { setSubject(s); setError(""); }} />
      <h2>Comment ça va, là ?</h2>
      <Choice label="État actuel" column options={(Object.keys(STATES) as VisitorState[]).map((k) => [k, STATES[k].label] as const)} value={mood}
        onChange={(m) => { setMood(m); setError(""); if (m === "urgent") onEmergency(); }} />
      <div className="field">
        <label htmlFor="first">Un premier mot, si vous voulez</label>
        <textarea id="first" rows={3} maxLength={2000} autoComplete="off" value={firstWord} onChange={(e) => setFirstWord(e.target.value)} />
      </div>
      <Err>{error}</Err>
      <button type="button" className="btn" disabled={busy} onClick={send}>Demander une discussion</button>
    </div></main>
  );
}

function Waiting({ chat, state, refresh, onEmergency, onCancel }: { chat: Chat; state: State; refresh: Refresh; onEmergency: () => void; onCancel: () => void }) {
  const { busy, error, run } = useAction();
  const title = chat.ahead === 0 ? "C’est bientôt à vous" : chat.ahead === 1 ? "Une personne avant vous" : `${chat.ahead} personnes avant vous`;
  return (
    <main className="scroll"><div className="page">
      <h1>Votre demande est envoyée</h1>
      {chat.urgent && <button type="button" className="btn red" onClick={onEmergency}>Voir les numéros d’urgence</button>}
      <div role="status" className="wait">
        <span aria-hidden="true" className="count">{chat.ahead}</span>
        <span><strong>{title}</strong>Gardez cette page ouverte.</span>
      </div>
      {!chat.staffPresent && (
        <p className="notice">{state.open ? "Aucun spécialiste n’est disponible pour l’instant." : "Le chat vient de fermer."} Vous pouvez aussi appeler Drogues Info Service : <a className="nowrap" href="tel:0800231313">0 800 23 13 13</a>, de 8 h à 2 h.</p>
      )}
      <div className="stack">
        <h2>En attendant</h2>
        <p>Si vous avez pris quelque chose, évitez de rester sans personne autour de vous et n’en reprenez pas tout de suite.</p>
        <p>Si vous respirez mal, ou si quelqu’un ne répond plus, n’attendez pas ce chat.</p>
        {!chat.urgent && <button type="button" className="link danger" onClick={onEmergency}>Voir les numéros d’urgence</button>}
      </div>
      <Err>{error}</Err>
      <button type="button" className="btn soft" disabled={busy}
        onClick={() => run(async () => { await api("visitor/end", null); await refresh(); onCancel(); })}>Annuler ma demande</button>
    </div></main>
  );
}

function ActiveChat({ chat, typing, sendTyping, refresh }: { chat: Chat; typing: boolean; sendTyping: () => void; refresh: Refresh }) {
  const [draft, setDraft] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [report, setReport] = useState(false);
  const send = useAction();
  const end = useAction();
  return (
    <main className="chat solo">
      <div className="chat-head">
        <span aria-hidden="true" className="avatar">{chat.staffName[0]}</span>
        <div>
          <h1>{chat.staffName}</h1>
          <p className="small muted">{chat.staffPresent ? "Spécialiste RDR vérifié" : "Connexion interrompue. Restez ici."}</p>
        </div>
        <button type="button" className="link" onClick={() => setReport(true)}>Signaler</button>
        <button type="button" className="btn soft sm" onClick={() => setConfirm(true)}>Terminer</button>
      </div>
      <Log messages={chat.messages} mine="visitor" other={chat.staffName} typing={typing} />
      <Composer label="Votre message" value={draft} busy={send.busy} error={send.error}
        onChange={(v) => { setDraft(v); if (v) sendTyping(); }}
        onSend={() => { if (draft.trim()) void send.run(async () => { await api("visitor/message", { text: draft }); setDraft(""); await refresh(); }); }} />
      {report && <Report staffName={chat.staffName} onClose={() => setReport(false)} />}
      {confirm && (
        <Modal small label="Terminer la discussion" onClose={() => setConfirm(false)}>
          <h2>Terminer la discussion ?</h2>
          <p>{chat.minor ? "Elle sera effacée." : "Vous pourrez ensuite la garder ou non."}</p>
          <Err>{end.error}</Err>
          <button type="button" className="btn" disabled={end.busy}
            onClick={() => end.run(async () => { await api("visitor/end", null); await refresh(); })}>Terminer</button>
          <button type="button" className="btn soft" onClick={() => setConfirm(false)}>Continuer à discuter</button>
        </Modal>
      )}
    </main>
  );
}

function Ended({ chat, user, refresh, go }: { chat: Chat; user: boolean; refresh: Refresh; go: Go }) {
  const [rating, setRating] = useState<(typeof RATINGS)[number] | "">("");
  const [report, setReport] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <main className="scroll"><div className="page">
      <h1>La discussion est terminée</h1>
      <p className="lead">Revenez quand vous voulez.</p>
      <div className="card">
        {chat.kept ? <>
          <h2>Discussion gardée</h2>
          <p>Vous la retrouverez dans vos discussions.</p>
          <button type="button" className="btn" disabled={busy}
            onClick={() => run(async () => { await api("visitor/leave", null); go("history"); await refresh(); })}>Voir mes discussions</button>
        </> : <>
          <h2>Garder cette discussion ?</h2>
          {!user && <p>Il faut un compte pour la retrouver.</p>}
          <p className="muted">Sans réponse, elle s’efface dans 15 minutes.</p>
          {user
            ? <button type="button" className="btn" disabled={busy} onClick={() => run(async () => { await api("visitor/keep", null); await refresh(); })}>La garder</button>
            : <button type="button" className="btn" onClick={() => go("signup")}>Créer un compte</button>}
        </>}
        <button type="button" className="btn soft" disabled={busy}
          onClick={() => run(async () => { await api("visitor/discard", null); go("erased"); await refresh(); })}>{chat.kept ? "Supprimer" : "Ne pas la garder"}</button>
        <Err>{error}</Err>
      </div>
      <div className="stack">
        <h2>Cet échange vous a-t-il aidé ?</h2>
        {rating ? <p role="status">Merci, c’est noté.</p>
          : <Choice label="Votre avis" options={RATINGS.map((r) => [r, r] as const)} value={rating}
              onChange={(r) => { setRating(r); void api("visitor/rating", { value: r }).catch(() => {}); }} />}
      </div>
      <button type="button" className="link" onClick={() => setReport(true)}>Signaler un problème</button>
      {report && <Report staffName={chat.staffName} onClose={() => setReport(false)} />}
    </div></main>
  );
}

function Report({ staffName, onClose }: { staffName: string; onClose: () => void }) {
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number] | "">("");
  const [note, setNote] = useState("");
  const [share, setShare] = useState(false);
  const [code, setCode] = useState("");
  const { busy, error, run, setError } = useAction();
  if (code) return (
    <Modal small label="Signalement envoyé" onClose={onClose}>
      <h2>Signalement envoyé</h2>
      <p>Notez ce numéro pour lire la réponse. Il ne sera plus affiché.</p>
      <p className="code">{code}</p>
      <p className="small muted">Sur l’accueil, choisissez « Suivre un signalement ».</p>
      <button type="button" className="btn" onClick={onClose}>C’est noté</button>
    </Modal>
  );
  return (
    <Modal label="Signaler un problème" onClose={onClose}>
      <h2>Signaler un problème</h2>
      <p>Une autre personne que {staffName} le lira.</p>
      <Choice label="Motif" options={REPORT_REASONS.map((r) => [r, r] as const)} value={reason} onChange={(r) => { setReason(r); setError(""); }} />
      <div className="field">
        <label htmlFor="report">Que s’est-il passé ? (facultatif)</label>
        <textarea id="report" rows={3} maxLength={2000} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <label className="check">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
        <span>Joindre la discussion<br /><span className="small muted plain">Gardée jusqu’à la réponse, 90 jours au plus.</span></span>
      </label>
      <Err>{error}</Err>
      <button type="button" className="btn" disabled={busy} onClick={() => {
        if (!reason) setError("Choisissez un motif.");
        else void run(async () => setCode((await api<{ code: string }>("visitor/report", { reason, note, share })).code));
      }}>Envoyer</button>
      <button type="button" className="btn soft" onClick={onClose}>Annuler</button>
    </Modal>
  );
}

function Follow({ back }: { back: () => void }) {
  const [code, setCode] = useState("");
  const [found, setFound] = useState<{ reason: string; date: string; reply: string | null } | null>(null);
  const { busy, error, run } = useAction();
  return (
    <main className="scroll"><form className="page" onSubmit={(e) => {
      e.preventDefault();
      setFound(null);
      void run(async () => setFound(await api("visitor/report/follow", { code })));
    }}>
      <button type="button" className="link" onClick={back}>Retour</button>
      <h1>Suivre un signalement</h1>
      <Field label="Votre numéro" maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} />
      <Err>{error}</Err>
      <button type="submit" className="btn" disabled={busy}>Voir la réponse</button>
      {found && <div className="card" role="status">
        <strong>{found.reason}, signalé le {new Date(found.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}</strong>
        <p className="wrap">{found.reply ?? "Pas encore de réponse. Revenez plus tard."}</p>
      </div>}
    </form></main>
  );
}

function Account({ mode, canKeep, pseudo, refresh, go, back }: {
  mode: "signup" | "login"; canKeep: boolean; pseudo: string; refresh: Refresh; go: Go; back: () => void;
}) {
  const [name, setName] = useState(mode === "signup" ? pseudo : "");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  const signup = mode === "signup";
  return (
    <main className="scroll"><form className="page" onSubmit={(e) => {
      e.preventDefault();
      void run(async () => {
        await api(`visitor/${mode}`, { pseudo: name, password, keep: canKeep });
        if (canKeep) await api("visitor/leave", null);
        go("history");
        await refresh();
      });
    }}>
      <button type="button" className="link" onClick={back}>Retour</button>
      <h1>{signup ? "Garder mes discussions" : "Me connecter"}</h1>
      {signup && <p>Vous pourrez tout supprimer à tout moment.</p>}
      {!signup && canKeep && <p>La discussion que vous venez de terminer sera gardée.</p>}
      <Field label="Pseudo" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
      <Field label="Mot de passe" type="password" hint={signup ? "10 caractères au moins." : undefined} minLength={signup ? 10 : undefined}
        value={password} onChange={(e) => setPassword(e.target.value)} />
      {signup && <p className="notice">Sans e-mail, un mot de passe oublié ne se récupère pas.</p>}
      <Err>{error}</Err>
      <button type="submit" className="btn" disabled={busy}>{signup ? "Créer mon compte" : "Me connecter"}</button>
      <button type="button" className="link" onClick={() => go(signup ? "login" : "signup")}>{signup ? "J’ai déjà un compte" : "Créer un compte"}</button>
    </form></main>
  );
}

type Item = { id: string; subject: string; staffName: string; date: string };

function History({ user, refresh, go }: { user: NonNullable<State["user"]>; refresh: Refresh; go: Go }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [read, setRead] = useState<{ id: string; messages: Message[] } | null>(null);
  const [removing, setRemoving] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => { void run(async () => setItems(await api<Item[]>("visitor/history"))); }, [run]);
  return (
    <main className="scroll"><div className="page">
      <h1>Mes discussions</h1>
      <p>Bonjour {user.pseudo}.</p>
      <Err>{error}</Err>
      {items?.length === 0 && <p className="muted">Aucune discussion gardée.</p>}
      {items?.map((it) => (
        <div className="card" key={it.id}>
          <h2>{it.subject}</h2>
          <p className="muted">{new Date(it.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}, avec {it.staffName}</p>
          {read?.id === it.id && <div className="stack">
            {read.messages.map((m) => <p key={m.id} className="wrap"><strong>{m.from === "visitor" ? "Vous" : m.from === "staff" ? it.staffName : "Info"} :</strong> {m.text}</p>)}
          </div>}
          <div className="row">
            <button type="button" className="btn soft" aria-expanded={read?.id === it.id} disabled={busy}
              onClick={() => read?.id === it.id ? setRead(null) : run(async () => setRead({ id: it.id, messages: await api<Message[]>("visitor/history/read", { id: it.id }) }))}>
              {read?.id === it.id ? "Masquer" : "Relire"}</button>
            <button type="button" className="btn redsoft" disabled={busy}
              onClick={() => run(async () => { await api("visitor/history/delete", { id: it.id }); setItems((l) => l!.filter((x) => x.id !== it.id)); })}>Supprimer</button>
          </div>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => go("request")}>Nouvelle discussion</button>
      <label className="check">
        <input type="checkbox" checked={user.keepHistory} disabled={busy}
          onChange={(e) => { const on = e.target.checked; void run(async () => { await api("visitor/settings", { keepHistory: on }); await refresh(); }); }} />
        Garder mes prochaines discussions
      </label>
      <div className="row">
        <button type="button" className="link" onClick={() => run(async () => { await api("visitor/quit", null); go("home"); await refresh(); })}>Me déconnecter</button>
        <button type="button" className="link danger" onClick={() => setRemoving(true)}>Supprimer mon compte</button>
      </div>
      {removing && (
        <Modal small label="Supprimer mon compte" onClose={() => setRemoving(false)}>
          <h2>Supprimer votre compte ?</h2>
          <p>Toutes vos discussions seront effacées. C’est définitif.</p>
          <Err>{error}</Err>
          <button type="button" className="btn red" disabled={busy}
            onClick={() => run(async () => { await api("visitor/account/delete", null); go("home"); await refresh(); })}>Tout supprimer</button>
          <button type="button" className="btn soft" onClick={() => setRemoving(false)}>Annuler</button>
        </Modal>
      )}
    </div></main>
  );
}
