"use client";
import { useEffect, useId, useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { MAX_MESSAGE } from "../lib/texts";

export type Message = { id: string; from: "visitor" | "staff" | "system"; text: string };

export function Brand({ name, sub }: { name: string; sub?: string }) {
  return (
    <span className="brand">
      <svg aria-hidden="true" width="30" height="30" viewBox="0 0 30 30">
        <path d="M3 11a8 8 0 0 1 8-8h5a8 8 0 0 1 0 16h-5l-6 4v-6a8 8 0 0 1-2-6z" fill="#0F1B3D" />
        <circle cx="21" cy="20" r="7" fill="#8EEBC0" />
      </svg>
      <span>{name}{sub && <small>{sub}</small>}</span>
    </span>
  );
}

const icon = { "aria-hidden": true, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
export const PhoneIcon = () => <svg {...icon} width="18" height="18"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>;
export const ArrowIcon = () => <svg {...icon} width="22" height="22"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
const SendIcon = () => <svg {...icon} width="24" height="24"><path d="M12 19V5M6 11l6-6 6 6" /></svg>;

export function Field({ label, hint, ...props }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <span className="small muted" id={`${id}h`}>{hint}</span>}
      <input id={id} aria-describedby={hint && `${id}h`} autoComplete="off" required {...props} />
    </div>
  );
}

export function Choice<T extends string>({ label, options, value, onChange, column }: {
  label: string; options: readonly (readonly [T, string])[]; value: T | ""; onChange: (v: T) => void; column?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={`chips${column ? " column" : ""}`}>
      {options.map(([key, text]) => (
        <button key={key} type="button" className="chip" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export const Err = ({ children }: { children: ReactNode }) => children ? <p role="alert" className="error">{children}</p> : null;

export function Modal({ label, onClose, small, children }: { label: string; onClose: () => void; small?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={label} className={small ? "confirm" : undefined} onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div>{children}</div>
    </dialog>
  );
}

export function Emergency({ onClose }: { onClose: () => void }) {
  return (
    <Modal label="Urgence" onClose={onClose}>
      <div className="dialog-head">
        <h2>C’est une urgence</h2>
        <button type="button" className="btn soft sm" onClick={onClose}>Fermer</button>
      </div>
      <p>Quelqu’un ne répond plus, respire mal, ou vous vous sentez en danger : appelez tout de suite.</p>
      <a className="btn red big" href="tel:15">Appeler le 15 (Samu)</a>
      <div className="two">
        <a className="btn soft" href="tel:112">112, urgences en Europe</a>
        <a className="btn soft" href="sms:114">114 par SMS, sans parler</a>
      </div>
      <h3>En attendant les secours, si vous pensez à une surdose d’opioïdes</h3>
      <ol>
        <li>Écartez avec précaution les seringues et objets piquants.</li>
        <li>Allongez la personne sur le dos et libérez ses voies respiratoires.</li>
        <li>Si vous avez de la naloxone, donnez-la, même si vous avez un doute.</li>
      </ol>
      <h3>Besoin de parler à quelqu’un</h3>
      <p><a href="tel:3114"><strong>3114</strong></a>, idées suicidaires. Gratuit, jour et nuit.</p>
      <p><a href="tel:0800231313"><strong className="nowrap">0 800 23 13 13</strong></a>, Drogues Info Service. Anonyme et gratuit, tous les jours de 8 h à 2 h.</p>
    </Modal>
  );
}

export function Log({ messages, mine, other, typing }: { messages: Message[]; mine: "visitor" | "staff"; other: string; typing: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight }); }, [messages.length, typing]);
  return (
    <div ref={ref} role="log" aria-label="Messages" tabIndex={0} className="log">
      {messages.map((m) => (
        <div key={m.id} className={`bubble ${m.from === "system" ? "system" : m.from === mine ? "me" : "them"}`}>
          {m.from !== "system" && <b>{m.from === mine ? "Vous" : other}</b>}{m.text}
        </div>
      ))}
      {typing && <p role="status" aria-label={`${other} écrit`} className="bubble them typing"><i /><i /><i /></p>}
    </div>
  );
}

export function Composer({ label, value, onChange, onSend, busy, error, children }: {
  label: string; value: string; onChange: (v: string) => void; onSend: () => void; busy: boolean; error: string; children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="composer">
      {children}
      <Err>{error}</Err>
      <form onSubmit={(e) => { e.preventDefault(); onSend(); }}>
        <div className="field">
          <label htmlFor={id}>{label}</label>
          <textarea id={id} rows={1} maxLength={MAX_MESSAGE} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); } }} />
        </div>
        <button type="submit" className="btn round" aria-label="Envoyer" disabled={busy}><SendIcon /></button>
      </form>
    </div>
  );
}
