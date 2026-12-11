"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

type Opt = { id: number; name: string };

/** Department / Location dropdowns and the date range; each change updates the URL so the view is shareable. */
export function DashFilters({ depts, locs, from, to, showRange }: { depts?: Opt[]; locs?: Opt[]; from?: string; to?: string; showRange?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const set = (k: string, v: string) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v); else q.delete(k);
    router.push(`${path}?${q.toString()}`, { scroll: false });
  };
  return (
    <div className="ta-filters">
      {depts ? (
        <select className="inp" aria-label="Department" value={sp.get("dept") ?? ""} onChange={(e) => set("dept", e.target.value)}>
          <option value="">All Departments</option>
          {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      ) : null}
      {locs ? (
        <select className="inp" aria-label="Location" value={sp.get("loc") ?? ""} onChange={(e) => set("loc", e.target.value)}>
          <option value="">All Locations</option>
          {locs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      ) : null}
      {showRange ? (
        <div className="ta-range">
          <input className="inp" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && set("from", e.target.value)} />
          <span>–</span>
          <input className="inp" type="date" aria-label="To" value={to} min={from} onChange={(e) => e.target.value && set("to", e.target.value)} />
        </div>
      ) : null}
    </div>
  );
}

function useSetQuery() {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return { sp, set: (k: string, v: string) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v); else q.delete(k);
    q.delete("page");
    router.push(`${path}?${q.toString()}`, { scroll: false });
  } };
}

/** A dropdown bound to one URL parameter. */
export function QuerySelect({ name, label, options, allLabel }: { name: string; label: string; options: { value: string; label: string }[]; allLabel?: string }) {
  const { sp, set } = useSetQuery();
  return (
    <select className="inp" aria-label={label} value={sp.get(name) ?? ""} onChange={(e) => set(name, e.target.value)}>
      {allLabel ? <option value="">{allLabel}</option> : null}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** Search box bound to ?q=, applied on Enter. */
export function QuerySearch({ placeholder }: { placeholder: string }) {
  const { sp, set } = useSetQuery();
  return (
    <form className="ta-search" onSubmit={(e) => { e.preventDefault(); set("q", String(new FormData(e.currentTarget).get("q") ?? "").trim()); }}>
      <input className="inp" name="q" type="search" placeholder={placeholder} defaultValue={sp.get("q") ?? ""} aria-label={placeholder} />
    </form>
  );
}
