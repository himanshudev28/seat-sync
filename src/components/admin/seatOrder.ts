import { compareRows } from "@/lib/utils";

/**
 * The order the seats are drawn in. The server sorts rows as plain text, which puts AA between A
 * and B; for halls of up to 26 rows the two orders are identical.
 */
export const displayOrder = <T extends { row: string; number: number }>(seats: T[]): T[] =>
  [...seats].sort((a, b) => compareRows(a.row, b.row) || a.number - b.number);
