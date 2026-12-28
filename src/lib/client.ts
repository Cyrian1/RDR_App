"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, body === undefined
      ? { cache: "no-store" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "Pas de connexion. Vérifiez votre réseau et réessayez.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "Un problème est survenu. Réessayez.");
  return data as T;
}

/**
 * État relu depuis l'API à chaque signal du serveur. Une relecture lente en secours couvre
 * les coupures de WebSocket (réseau mobile, téléphone en veille).
 */
export function useLive<T>(path: string, kind: "visitor" | "staff", live: boolean, onLost?: () => void) {
  const [data, setData] = useState<T | null>(null);
  const [offline, setOffline] = useState(false);
  const [typing, setTyping] = useState(false);
  const ws = useRef<WebSocket | null>(null);
  const lost = useRef(onLost);
  useEffect(() => { lost.current = onLost; });

  // Une seule lecture à la fois ; une demande arrivée entre-temps en relance une, attendue elle aussi.
  const run = useRef<{ now: Promise<void>; next: Promise<void> | null } | null>(null);
  const refresh = useCallback((): Promise<void> => {
    const read = async () => {
      try {
        setData(await api<T>(path));
        setOffline(false);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) lost.current?.();
        else setOffline(true);
      }
    };
    const start = () => {
      const slot = { now: read(), next: null as Promise<void> | null };
      run.current = slot;
      void slot.now.then(() => { if (run.current === slot && !slot.next) run.current = null; });
      return slot.now;
    };
    if (!run.current) return start();
    return (run.current.next ??= run.current.now.then(start));
  }, [path]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    if (!live) return;
    let stopped = false;
    let tries = 0;
    let retry: ReturnType<typeof setTimeout>;
    let quiet: ReturnType<typeof setTimeout>;
    const connect = () => {
      const s = new WebSocket(`${location.origin.replace(/^http/, "ws")}/ws?k=${kind}`);
      ws.current = s;
      s.onopen = () => { tries = 0; void refresh(); };
      s.onmessage = (e) => {
        clearTimeout(quiet);
        if (e.data === "typing") {
          setTyping(true);
          quiet = setTimeout(() => setTyping(false), 4000);
        } else {
          setTyping(false);
          void refresh();
        }
      };
      s.onclose = () => {
        if (stopped) return;
        void refresh();
        retry = setTimeout(connect, Math.min(15_000, 1000 * 2 ** tries++));
      };
    };
    connect();
    const poll = setInterval(() => void refresh(), 20_000);
    const back = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => {
      stopped = true;
      clearTimeout(retry); clearTimeout(quiet); clearInterval(poll);
      document.removeEventListener("visibilitychange", back);
      ws.current?.close();
      setTyping(false);
    };
  }, [live, kind, refresh]);

  const lastTyping = useRef(0);
  const sendTyping = useCallback(() => {
    if (Date.now() - lastTyping.current < 2000 || ws.current?.readyState !== WebSocket.OPEN) return;
    lastTyping.current = Date.now();
    ws.current.send("typing");
  }, []);

  return { data, offline, typing, refresh, sendTyping };
}

/** Envoi d'une action : bouton bloqué pendant l'appel, erreur affichée ensuite. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    try { await fn(); return true; }
    catch (e) { setError(e instanceof ApiError ? e.message : "Un problème est survenu. Réessayez."); return false; }
    finally { lock.current = false; setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}
