import Link from "next/link";

export default function NotFound() {
  return (
    <main className="not-found-page">
      <p className="section-kicker">404 · PAGE NOT FOUND</p>
      <h1>This page is not here.</h1>
      <p>The address may be outdated or mistyped.</p>
      <div><Link className="button button-primary" href="/">Return home</Link><Link className="button button-secondary" href="/app">Open your workspace</Link></div>
    </main>
  );
}
