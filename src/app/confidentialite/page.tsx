import { Legal, Todo } from "../../components/Legal";

// Chaque durée écrite ici correspond à src/server/maintenance.ts et reports.ts : les changer ensemble.
export default function Page() {
  return (
    <Legal title="Vie privée">
      <h2>En bref</h2>
      <ul>
        <li>Ni nom, ni e-mail, ni téléphone pour discuter.</li>
        <li>Sans compte, la discussion est effacée après le chat.</li>
        <li>Aucune publicité, aucune mesure d’audience, aucun service extérieur chargé dans la page.</li>
        <li>Nous ne prévenons pas la police parce que vous consommez.</li>
      </ul>
      <p>« Sans compte » ne veut pas dire totalement anonyme : votre adresse IP ou ce que vous écrivez peut permettre de vous reconnaître. Évitez d’écrire votre nom ou votre adresse.</p>

      <h2>Qui est responsable</h2>
      <p><Todo>nom et adresse de la structure responsable</Todo></p>
      <p><Todo>e-mail ou adresse du délégué à la protection des données (DPO)</Todo></p>

      <h2>Ce qui est enregistré, et combien de temps</h2>
      <dl className="terms">
        <dt>Discussion sans compte</dt>
        <dd>Pseudo, sujet, comment vous allez, messages. Effacés dès que vous le demandez, sinon 15 minutes après la fin, ou une heure après le dernier message si la discussion est coupée.</dd>
        <dt>Discussion gardée avec un compte</dt>
        <dd>Seulement si vous le choisissez. Jusqu’à ce que vous la supprimiez, ou 12 mois sans connexion.</dd>
        <dt>Compte</dt>
        <dd>Pseudo et empreinte du mot de passe. Même durée. Vous pouvez le supprimer vous-même.</dd>
        <dt>Signalement</dt>
        <dd>Motif, texte et réponse : 30 jours après la réponse. Discussion jointe avec votre accord : jusqu’à la réponse, 90 jours au plus.</dd>
        <dt>Statistiques</dt>
        <dd>Des totaux par mois, comme « discussion utile : 12 », sans lien avec vous.</dd>
        <dt>Compte de spécialiste</dt>
        <dd>Identité professionnelle, contrôles faits et décisions. Accès enregistrés pendant 12 mois. <Todo>durée de conservation du dossier</Todo></dd>
        <dt>Adresse IP</dt>
        <dd>L’application s’en sert pour bloquer les abus, sans l’enregistrer. <Todo>durée des journaux de l’hébergeur</Todo></dd>
      </dl>

      <h2>Pourquoi, et sur quelle base</h2>
      <p>Pour vous permettre de discuter, garder vos échanges si vous le voulez, traiter les signalements et protéger le site.</p>
      <p>Vos messages peuvent parler de votre santé, ce que la loi protège davantage. <Todo>base légale et exception de l’article 9 du RGPD, avec le DPO</Todo></p>
      <p>Le pseudo, l’âge déclaré, le sujet et comment vous allez sont nécessaires pour ouvrir une discussion. Le reste est facultatif.</p>

      <h2>Qui peut lire</h2>
      <p>Avant le début, les spécialistes disponibles voient votre pseudo, votre sujet, comment vous allez et votre premier mot. Ensuite, seul le spécialiste qui vous répond lit la discussion, et il n’y a plus accès après la fin.</p>
      <p>Un administrateur ne la lit que si vous la joignez à un signalement. Chaque lecture est enregistrée.</p>
      <p>L’hébergeur stocke des données chiffrées. <Todo>nom de l’hébergeur et pays de stockage</Todo></p>

      <h2>Quand nous devons en parler à quelqu’un d’autre</h2>
      <p>Si une vie est en danger, si un mineur ou une personne fragile subit des violences, ou si la justice l’exige. Nous ne pouvons transmettre que ce qui existe encore.</p>

      <h2>Cookies</h2>
      <p>Un seul, nécessaire pour rester relié à votre discussion. Il disparaît quand vous fermez le navigateur.</p>

      <h2>Protection</h2>
      <p>Les messages sont chiffrés, avec une clé différente pour chaque discussion. Le chiffrement se fait sur notre serveur, pas de bout en bout.</p>

      <h2>Vos droits</h2>
      <p>Vous pouvez demander à voir, corriger, effacer ou limiter l’usage de vos données en écrivant au DPO. Sans compte, nous ne pouvons souvent pas savoir quelle discussion est la vôtre : le plus rapide est « Ne pas la garder » ou « Quitter vite ».</p>
      <p>Vous pouvez aussi vous plaindre à la <a href="https://www.cnil.fr/fr/plaintes" rel="noreferrer">CNIL</a>.</p>
    </Legal>
  );
}
