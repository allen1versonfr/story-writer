import Link from "next/link";

export default function NotFound() {
  return (
    <div className="narrow">
      <h1>Not here</h1>
      <p>It may have been deleted.</p>
      <Link href="/">Back to your stories</Link>
    </div>
  );
}
