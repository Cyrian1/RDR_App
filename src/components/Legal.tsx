import type { ReactNode } from "react";
import { env } from "../server/env";
import { PageHeader } from "./SiteHeader";

/** Information que seule la structure exploitante peut donner. Aucune ne doit rester à l'ouverture. */
export const Todo = ({ children }: { children: ReactNode }) => <mark>[À compléter : {children}]</mark>;

export function Legal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="app">
      <PageHeader siteName={env.siteName} exitUrl={env.exitUrl} />
      <main className="scroll"><div className="page legal">
        <a href="/">Retour à l’accueil</a>
        <h1>{title}</h1>
        <p className="notice">Version de travail, à faire relire par un juriste avant l’ouverture.</p>
        {children}
      </div></main>
    </div>
  );
}
