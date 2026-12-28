"use client";
import { useState } from "react";
import { Brand, Emergency, PhoneIcon } from "./ui";

export function useQuit(exitUrl: string) {
  return () => {
    document.body.hidden = true;
    navigator.sendBeacon("/api/visitor/quit", new Blob(["null"], { type: "application/json" }));
    location.replace(exitUrl); // remplace l'entrée : « Précédent » ne ramène pas ici
  };
}

export function SiteHeader({ siteName, exitUrl, onEmergency }: { siteName: string; exitUrl: string; onEmergency: () => void }) {
  const quit = useQuit(exitUrl);
  return (
    <header className="header">
      <Brand name={siteName} />
      <button type="button" className="btn redsoft sm" onClick={onEmergency}><PhoneIcon />Urgence</button>
      <button type="button" className="btn sm" onClick={quit}>Quitter vite</button>
    </header>
  );
}

/** En-tête des pages de texte : « Urgence » et « Quitter vite » y restent disponibles. */
export function PageHeader(props: { siteName: string; exitUrl: string }) {
  const [emergency, setEmergency] = useState(false);
  return <>
    <SiteHeader {...props} onEmergency={() => setEmergency(true)} />
    {emergency && <Emergency onClose={() => setEmergency(false)} />}
  </>;
}
