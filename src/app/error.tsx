"use client";

export default function ErrorPage({ error }: { error: Error }) {
  return (
    <div className="narrow">
      <h1>This page couldn&apos;t open</h1>
      <p role="alert">{error.message}</p>
      <button type="button" onClick={() => window.location.reload()}>
        Reload the page
      </button>
    </div>
  );
}
