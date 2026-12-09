"use client";
import { useState, type ReactNode } from "react";
import { Button } from "./button";

export function PaginatedList<T>({ items, label, children }: {
  items: T[];
  label: string;
  children: (pageItems: T[]) => ReactNode;
}) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / 10));
  const current = Math.min(page, pages);
  if (page !== current) setPage(current);
  const start = (current - 1) * 10;
  return <>
    {children(items.slice(start, start + 10))}
    {items.length > 10 && <nav className="pagination" aria-label={`${label} pagination`}>
      <span role="status">Showing {start + 1}–{Math.min(start + 10, items.length)} of {items.length}</span>
      <div className="pagination-controls">
        <Button type="button" variant="secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</Button>
        <span>Page {current} of {pages}</span>
        <Button type="button" variant="secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>Next</Button>
      </div>
    </nav>}
  </>;
}
