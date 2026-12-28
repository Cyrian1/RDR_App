"use client";
export default function ErrorPage() {
  return (
    <main className="page">
      <h1>Un problème est survenu</h1>
      <p>En cas d’urgence, appelez le <a href="tel:15">15</a> ou le <a href="tel:112">112</a>.</p>
      <button type="button" className="btn" onClick={() => location.reload()}>Recharger la page</button>
    </main>
  );
}
