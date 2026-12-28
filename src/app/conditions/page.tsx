import { Legal } from "../../components/Legal";
import { env } from "../../server/env";
import { hours } from "../../server/hours";

export default function Page() {
  const { from, to } = hours();
  return (
    <Legal title="Règles du chat">
      <p><strong>Quelqu’un est en danger ? Appelez le <a href="tel:15">15</a> ou le <a href="tel:112">112</a>, ou écrivez au <a href="sms:114">114</a> par SMS.</strong> Ce chat n’est pas un service d’urgence.</p>
      <h2>Ce que propose {env.siteName}</h2>
      <p>Un échange écrit et gratuit avec un ou une spécialiste de la réduction des risques{from === 0 && to === 24 ? "" : `, de ${from} h à ${to} h`}. Il informe, écoute et oriente.</p>
      <p>Il ne remplace pas un médecin : ni diagnostic, ni ordonnance. Aucune consommation n’est présentée comme sans danger.</p>
      <h2>Pour qui</h2>
      <p>Le chat est réservé aux adultes. Avant 18 ans, le site oriente vers des services pour jeunes. Un mineur en danger peut quand même écrire.</p>
      <h2>Qui répond</h2>
      <p>Des personnes dont l’identité et l’expérience ont été vérifiées, et le compte approuvé par un administrateur. Elles ne vendent rien et ne demandent pas à vous contacter ailleurs.</p>
      <h2>Ce qui n’est pas permis</h2>
      <ul>
        <li>vendre, acheter ou chercher un produit ;</li>
        <li>menacer, harceler ou envoyer des propos sexuels ;</li>
        <li>donner le nom ou les coordonnées de quelqu’un d’autre, sauf pour les secours ;</li>
        <li>se faire passer pour une autre personne.</li>
      </ul>
      <p>Le spécialiste peut alors mettre fin à la discussion.</p>
      <h2>Un problème ?</h2>
      <p>Choisissez « Signaler » pendant ou juste après la discussion. Une autre personne lit votre message. Vous recevez un numéro pour lire la réponse, sans compte.</p>
    </Legal>
  );
}
