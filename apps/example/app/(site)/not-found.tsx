export default function NotFound() {
  return (
    <main className="container" style={{ padding: "96px 0", textAlign: "center" }}>
      <h1>Page not found</h1>
      <p className="lead">This page doesn't exist or hasn't been published yet.</p>
      <p>
        <a className="button" href="/">
          Go home
        </a>
      </p>
    </main>
  );
}
