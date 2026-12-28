import { Legal, Todo } from "../../components/Legal";

export default function Page() {
  return (
    <Legal title="Mentions légales">
      <h2>Éditeur</h2>
      <p><Todo>nom de la structure, forme juridique (association, établissement…)</Todo></p>
      <p><Todo>adresse du siège, e-mail et téléphone</Todo></p>
      <p><Todo>numéro d’immatriculation, par exemple RNA ou SIREN, et numéro de TVA s’il y en a un</Todo></p>
      <h2>Directeur ou directrice de la publication</h2>
      <p><Todo>prénom, nom et fonction</Todo></p>
      <h2>Hébergeur</h2>
      <p><Todo>nom, adresse et téléphone de l’hébergeur, et sa certification données de santé (HDS)</Todo></p>
      <h2>Vos messages</h2>
      <p>Voir <a href="/confidentialite">Vie privée</a> et <a href="/conditions">Règles du chat</a>.</p>
    </Legal>
  );
}
