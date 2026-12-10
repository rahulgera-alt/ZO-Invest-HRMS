import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card empty" style={{ padding: 48 }}>
      <h1 style={{ fontSize: 18, marginBottom: 6 }}>Not found</h1>
      <p className="muted">This page or person doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <Link href="/" className="btn" style={{ marginTop: 12 }}>Back to Home</Link>
    </div>
  );
}
