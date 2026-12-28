"use client";
import { useCallback, useEffect, useState } from "react";
import { api, useAction } from "../lib/client";
import { Admin } from "./Admin";
import { Specialist } from "./Specialist";
import { Brand, Err, Field } from "./ui";

type Me = { role: "specialist" | "admin"; name: string };
type Step =
  | { step: "login" | "apply" | "pending" | "refused" | "suspended" | "code" }
  | { step: "enroll"; secret: string; qr: string };

export function StaffApp({ siteName }: { siteName: string }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const load = useCallback(async () => { setMe(await api<Me | null>("staff/me").catch(() => null)); }, []);
  useEffect(() => { void load(); }, [load]);
  if (me === undefined) return <div className="app"><header className="header"><Brand name={siteName} sub="Spécialistes" /></header></div>;
  if (me?.role === "specialist") return <Specialist siteName={siteName} onLost={load} />;
  if (me?.role === "admin") return <Admin siteName={siteName} onLost={load} />;
  return <SignIn siteName={siteName} onDone={load} />;
}

const NOTICE = {
  pending: ["Demande en cours de vérification", "Vous aurez accès aux demandes après l’accord d’un administrateur. Reconnectez-vous ici pour voir où elle en est."],
  refused: ["Demande refusée", "Contactez l’administrateur pour en connaître la raison ou demander un nouvel examen."],
  suspended: ["Compte suspendu", "Contactez l’administrateur."],
} as const;

function SignIn({ siteName, onDone }: { siteName: string; onDone: () => Promise<void> }) {
  const [at, setAt] = useState<Step>({ step: "login" });
  const { busy, error, run, setError } = useAction();
  const go = (s: Step) => { setError(""); setAt(s); };
  const submit = (fn: (f: Record<string, string>) => Promise<void>) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    void run(() => fn(data));
  };

  let view;
  if (at.step === "login") view = (
    <form key="login" className="page narrow" onSubmit={submit(async (f) => { go(await api<Step>("staff/login", f)); })}>
      <h1>Connexion des spécialistes</h1>
      <p>Comptes approuvés par un administrateur.</p>
      <Field label="E-mail professionnel" name="email" type="email" autoComplete="username" />
      <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" />
      <Err>{error}</Err>
      <button type="submit" className="btn" disabled={busy}>Se connecter</button>
      <button type="button" className="btn soft" onClick={() => go({ step: "apply" })}>Demander un compte</button>
    </form>
  );
  else if (at.step === "apply") view = (
    <form key="apply" className="page narrow" onSubmit={submit(async (f) => { await api("staff/apply", f); go({ step: "pending" }); })}>
      <button type="button" className="link" onClick={() => go({ step: "login" })}>Retour</button>
      <h1>Demander un compte</h1>
      <Field label="Nom et prénom" name="fullName" maxLength={100} autoComplete="name" />
      <Field label="Prénom ou pseudo affiché" hint="Le seul nom que verront les usagers." name="displayName" maxLength={40} />
      <Field label="Structure où vous exercez" name="structure" maxLength={200} />
      <Field label="Fonction" name="job" maxLength={100} />
      <Field label="E-mail professionnel" name="email" type="email" autoComplete="username" />
      <Field label="Mot de passe" hint="12 caractères au moins." name="password" type="password" minLength={12} autoComplete="new-password" />
      <Err>{error}</Err>
      <button type="submit" className="btn" disabled={busy}>Envoyer ma demande</button>
    </form>
  );
  else if (at.step === "code" || at.step === "enroll") view = (
    <form key="code" className="page narrow" onSubmit={submit(async (f) => { await api("staff/code", f); await onDone(); })}>
      <h1>{at.step === "code" ? "Votre code" : "Protégez votre compte"}</h1>
      {at.step === "enroll" ? <>
        <p>Scannez ce code avec une application d’authentification, puis saisissez les 6 chiffres affichés.</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="qr" src={at.qr} alt="Code à scanner" />
        <p className="small muted">Ou saisissez cette clé : <code>{at.secret}</code></p>
      </> : <p>Ouvrez votre application d’authentification.</p>}
      <Field label="Code à 6 chiffres" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" autoFocus />
      <Err>{error}</Err>
      <button type="submit" className="btn" disabled={busy}>Valider</button>
      <button type="button" className="link" onClick={() => go({ step: "login" })}>Revenir à la connexion</button>
    </form>
  );
  else view = (
    <div className="page narrow">
      <h1>{NOTICE[at.step][0]}</h1>
      <p>{NOTICE[at.step][1]}</p>
      <button type="button" className="btn soft" onClick={() => go({ step: "login" })}>Revenir à la connexion</button>
    </div>
  );
  return (
    <div className="app">
      <header className="header"><Brand name={siteName} sub="Spécialistes" /></header>
      <main className="scroll">{view}</main>
    </div>
  );
}
