import { ExitPreview } from "@/components/nav";

/**
 * Shown on HR-only pages (Org Dashboard, Onboarding, Exits, Add employee) while "View as" is on.
 * Instead of silently sending the admin to Home, say why the page is hidden and offer the way out.
 */
export function PreviewBlock({ name, page }: { name: string; page: string }) {
  return (
    <div className="card empty" style={{ padding: 40 }}>
      <h1 style={{ fontSize: 18, marginBottom: 6 }}>{page} is hidden while you preview {name}</h1>
      <p className="muted" style={{ marginBottom: 14 }}>
        {name} can&apos;t open this page, so the preview hides it. Exit the preview to open {page} as yourself.
      </p>
      <ExitPreview className="btn" />
    </div>
  );
}
