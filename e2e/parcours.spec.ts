import { expect, test, type Browser, type Page } from "@playwright/test";
import { totp } from "../src/server/crypto";
import { unbase32 } from "../test/helpers";

const SHOTS = process.env.SHOTS; // dossier facultatif pour relire les écrans
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png`, animations: "disabled" });
};

/** Chaque personne a son navigateur. Toute requête externe ou erreur de console fait échouer le test (E5). */
async function person(browser: Browser, problems: string[]) {
  const page = await (await browser.newContext(test.info().project.use)).newPage();
  page.on("request", (r) => { if (!/^(http:\/\/localhost:3100|data:)/.test(r.url())) problems.push(r.url()); });
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  return page;
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/specialistes");
  await page.getByLabel("E-mail professionnel").fill(email);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  const secret = await page.locator("code").innerText();
  await shot(page, "code");
  await page.getByLabel("Code à 6 chiffres").fill(totp(unbase32(secret), Math.floor(Date.now() / 30_000)));
  await page.getByRole("button", { name: "Valider" }).click();
}

async function enter(page: Page, pseudo: string, age: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Commencer une discussion" }).click();
  await page.getByLabel("Votre pseudo").fill(pseudo);
  await page.getByRole("button", { name: age }).click();
  await shot(page, "entree");
  await page.getByRole("button", { name: "Continuer" }).click();
}

async function ask(page: Page, pseudo: string, word: string) {
  await enter(page, pseudo, "18 ans ou plus");
  await page.getByRole("button", { name: "Un mélange" }).click();
  await page.getByRole("button", { name: "Ça va" }).click();
  await page.getByLabel("Un premier mot").fill(word);
  await shot(page, "demande");
  await page.getByRole("button", { name: "Demander une discussion" }).click();
  await expect(page.getByRole("heading", { name: "Votre demande est envoyée" })).toBeVisible();
}

test("parcours complet : approbation, discussion, historique, mineur, départ", async ({ browser }) => {
  const p = test.info().project.name;
  const problems: string[] = [];
  const [admin, pro, visitor] = [await person(browser, problems), await person(browser, problems), await person(browser, problems)];

  await test.step("le spécialiste demande un compte, l'administrateur l'approuve", async () => {
    await pro.goto("/specialistes");
    await shot(pro, "connexion");
    await pro.getByRole("button", { name: "Demander un compte" }).click();
    await pro.getByLabel("Nom et prénom").fill(`Camille ${p}`);
    await pro.getByLabel("Prénom ou pseudo affiché").fill("Camille");
    await pro.getByLabel("Structure où vous exercez").fill("CAARUD fictif");
    await pro.getByLabel("Fonction").fill("Intervenante RDR");
    await pro.getByLabel("E-mail professionnel").fill(`camille-${p}@exemple.fr`);
    await pro.getByLabel("Mot de passe").fill("mot-de-passe-long");
    await pro.getByRole("button", { name: "Envoyer ma demande" }).click();
    await expect(pro.getByRole("heading", { name: "Demande en cours de vérification" })).toBeVisible();

    await signIn(admin, `admin-${p}@exemple.fr`, "mot-de-passe-admin");
    await admin.getByRole("button", { name: `Camille ${p}` }).click();
    const approve = admin.getByRole("button", { name: "Approuver", exact: true });
    await expect(approve).toBeDisabled();
    for (const box of await admin.getByRole("checkbox").all()) await box.check();
    await shot(admin, "admin");
    await approve.click();
    await expect(admin.getByText("Choisissez un dossier.").or(admin.getByRole("heading", { name: "Spécialistes" })).first()).toBeVisible();
    await signIn(pro, `camille-${p}@exemple.fr`, "mot-de-passe-long");
    await expect(pro.getByRole("heading", { name: "Demandes en attente" })).toBeVisible();
  });

  await test.step("une discussion en direct", async () => {
    await visitor.goto("/");
    await shot(visitor, "accueil");
    await ask(visitor, `Loutre ${p}`, "Je sors samedi.");
    await shot(visitor, "attente");
    await pro.getByRole("button", { name: `Loutre ${p}` }).click();
    await shot(pro, "file");
    await pro.getByRole("button", { name: "Prendre en charge" }).click();
    await expect(visitor.getByText("Bonjour, je suis Camille.")).toBeVisible();
    await visitor.getByLabel("Votre message").pressSequentially("Je serai avec deux amis.");
    await expect(pro.getByRole("status", { name: /écrit/ })).toBeVisible();
    await visitor.getByLabel("Votre message").press("Enter");
    await expect(pro.getByText("Je serai avec deux amis.")).toBeVisible({ timeout: 3000 });
    await pro.getByRole("button", { name: "Déjà pris" }).click();
    await pro.getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(visitor.getByText("Avez-vous pris autre chose")).toBeVisible({ timeout: 3000 });
    await shot(visitor, "chat");
    await shot(pro, "seance");
    await visitor.reload();
    await expect(visitor.getByText("Je serai avec deux amis.")).toBeVisible();
    await visitor.getByRole("button", { name: "Urgence" }).click();
    await expect(visitor.getByRole("link", { name: "Appeler le 15" })).toHaveAttribute("href", "tel:15");
    await shot(visitor, "urgence");
    await visitor.getByRole("button", { name: "Fermer" }).click();
  });

  await test.step("un signalement, et sa réponse", async () => {
    await visitor.getByRole("button", { name: "Signaler" }).click();
    await visitor.getByRole("button", { name: "Propos jugeants" }).click();
    await visitor.getByLabel("Que s’est-il passé").fill(`Remarque ${p}`);
    await visitor.getByLabel("Joindre la discussion").check();
    await shot(visitor, "signaler");
    await visitor.getByRole("button", { name: "Envoyer", exact: true }).last().click();
    const code = await visitor.locator(".code").innerText();
    await shot(visitor, "numero");
    await visitor.getByRole("button", { name: "C’est noté" }).click();

    await admin.getByRole("button", { name: /^Signalements/ }).click();
    const mine = admin.locator(".detail", { hasText: `Remarque ${p}` });
    for (const item of await admin.locator(".item").all()) {
      await item.click();
      if (await mine.isVisible()) break;
      const back = admin.getByRole("button", { name: "Retour à la liste" });
      if (await back.isVisible()) await back.click();
    }
    await mine.getByRole("button", { name: "Lire la discussion jointe" }).click();
    await expect(mine.getByText("Je serai avec deux amis.")).toBeVisible();
    await shot(admin, "signalement");
    await mine.getByLabel("Réponse à l’usager").fill("Merci, nous en avons parlé.");
    await mine.getByRole("button", { name: "Répondre et clore" }).click();
    await expect(mine.getByText("Réponse envoyée")).toBeVisible();

    const later = await person(browser, problems);
    await later.goto("/");
    await later.getByRole("button", { name: "Suivre un signalement" }).click();
    await later.getByLabel("Votre numéro").fill(code);
    await later.getByRole("button", { name: "Voir la réponse" }).click();
    await expect(later.getByText("Merci, nous en avons parlé.")).toBeVisible();
    await shot(later, "suivi");
  });

  await test.step("clôture, puis compte pour garder l'historique", async () => {
    await pro.getByRole("button", { name: "Clôturer" }).click();
    await pro.getByRole("button", { name: "La personne a eu ses réponses" }).click();
    await shot(pro, "cloture");
    await pro.getByRole("button", { name: "Clôturer la séance" }).click();
    await expect(pro.getByRole("heading", { name: "Séance clôturée" })).toBeVisible();
    await expect(visitor.getByRole("heading", { name: "La discussion est terminée" })).toBeVisible();
    await shot(visitor, "fin");
    await visitor.getByRole("button", { name: "Oui" }).click();
    await visitor.getByRole("button", { name: "Créer un compte" }).click();
    await visitor.getByLabel("Mot de passe").fill("une phrase secrète");
    await shot(visitor, "compte");
    await visitor.getByRole("button", { name: "Créer mon compte" }).click();
    await visitor.getByRole("button", { name: "Relire" }).click();
    await expect(visitor.getByText("Je serai avec deux amis.")).toBeVisible();
    await shot(visitor, "historique");
  });

  await test.step("un mineur est orienté, mais peut écrire s'il est en danger", async () => {
    const minor = await person(browser, problems);
    await enter(minor, `Galet ${p}`, "Moins de 18 ans");
    await expect(minor.getByRole("heading", { name: "Ce chat est fait pour les adultes" })).toBeVisible();
    await shot(minor, "mineur");
    await minor.getByRole("button", { name: "Je suis en danger" }).click();
    await expect(minor.getByRole("button", { name: "Voir les numéros d’urgence" })).toBeVisible();
    await pro.getByRole("button", { name: "Voir les demandes" }).click();
    await pro.getByRole("button", { name: `Galet ${p}` }).click();
    await pro.getByRole("button", { name: "Prendre en charge" }).click();
    await expect(minor.getByText("Je reste avec vous.")).toBeVisible();
    await minor.getByRole("button", { name: "Terminer" }).click();
    await minor.getByRole("dialog").getByRole("button", { name: "Terminer" }).click();
    await expect(minor.getByRole("heading", { name: "Ce chat est fait pour les adultes" })).toBeVisible();
    await expect(pro.getByRole("heading", { name: `La séance avec Galet ${p} est terminée` })).toBeVisible();
    await pro.getByRole("button", { name: "Je l’ai orientée vers les secours" }).click();
    await pro.getByRole("button", { name: "Valider" }).click();
  });

  await test.step("« Quitter vite » efface tout et ne revient pas en arrière", async () => {
    const v = await person(browser, problems);
    await ask(v, `Hibou ${p}`, "PHRASE");
    await expect(pro.getByRole("status")).toHaveText(/attend/);
    await v.getByRole("button", { name: "Quitter vite" }).click();
    await v.waitForURL("**/icon.svg");
    await expect(pro.getByRole("status")).toHaveText("Personne n’attend.");
    await v.goto("/");
    await expect(v.getByRole("button", { name: "Commencer une discussion" })).toBeVisible();
  });

  expect(problems).toEqual([]);
});

test("les pages bloquent tout script ou service extérieur", async ({ request }) => {
  for (const path of ["/", "/specialistes"]) {
    const h = (await request.get(path)).headers();
    expect(h["content-security-policy"]).toMatch(/default-src 'self'; script-src 'self' 'nonce-[^']+' 'strict-dynamic'; style-src 'self' 'nonce-/);
    expect(h["cache-control"]).toContain("no-store");
    expect(h["referrer-policy"]).toBe("no-referrer");
  }
});

test("les pages légales s'ouvrent et gardent « Urgence » et « Quitter vite »", async ({ browser }) => {
  const problems: string[] = [];
  const page = await person(browser, problems);
  for (const [link, title] of [["Vie privée", "Vie privée"], ["Règles du chat", "Règles du chat"], ["Mentions légales", "Mentions légales"]] as const) {
    await page.goto("/");
    await page.getByRole("link", { name: link }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Quitter vite" })).toBeVisible();
    await expect(page).toHaveTitle("Accueil");
    await shot(page, link.replace(/\W/g, "-"));
  }
  await page.getByRole("button", { name: "Urgence" }).click();
  await expect(page.getByRole("link", { name: "Appeler le 15" })).toBeVisible();
  expect(problems).toEqual([]);
});
