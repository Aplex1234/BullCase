import Link from "next/link";

export default function NotFound() {
  return (
    <main className="wrap not-found">
      <h1>There&rsquo;s nothing at this address</h1>
      <p>The link may be old, or the ticker may be mistyped. Search for the company instead.</p>
      <Link className="button" href="/">Search companies</Link>
    </main>
  );
}
