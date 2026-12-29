import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./common";

type Page<T> = { data: T[]; pagination?: { page: number; totalPages: number } };

/**
 * Server search over every row, not just the loaded page. Nothing is requested while the box is
 * empty, so the page's own list stays in charge. Each term and page is its own cache key: a slow
 * answer for an older term can never replace a newer one.
 */
export function useServerSearch<T>(kind: "bookings" | "users", url: string, text: string) {
  const term = text.trim().slice(0, 100);
  const [settled, setSettled] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setSettled(term);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [term]);
  const query = useQuery({
    queryKey: ["admin-search", kind, settled, page],
    queryFn: ({ signal }) => api<Page<T>>(`${url}?page=${page}&q=${encodeURIComponent(settled)}`, { signal }),
    enabled: !!settled && !!term,
    staleTime: 0,
  });
  const current = settled === term;
  return {
    active: !!term,
    rows: current ? query.data?.data : undefined,
    failed: current && query.isError,
    retry: () => void query.refetch(),
    page,
    totalPages: query.data?.pagination?.totalPages ?? 1,
    setPage,
  };
}
