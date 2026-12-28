import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/figtree";
import "./globals.css";
import type { Metadata, Viewport } from "next";

// Titre et icône neutres : l'onglet ne dit pas de quoi parle le site.
export const metadata: Metadata = { title: "Accueil" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };
// Rendu à chaque visite : la politique de contenu utilise un code à usage unique.
export const dynamic = "force-dynamic";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="fr"><body>{children}</body></html>;
}
