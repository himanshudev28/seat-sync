import { Download, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDate } from "./common";
import { LoadError, Pager } from "./parts";
import { DataTable } from "./DataTable";
import type { Stats } from "./stats";

export type UserRow = {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  email: string;
  student_id?: string | null;
  course?: string | null;
  phone_number?: string | null;
  booking_count?: number;
  created_at: string;
  is_admin?: boolean;
};

type Props = {
  /** Undefined while a search is still on its way. */
  rows?: UserRow[];
  onRetry: () => void;
  failed: boolean;
  search: string;
  onSearch: (text: string) => void;
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
  onRefresh: () => void;
  totals?: Stats["users"];
  currentUserId?: string;
  pendingId: string | null;
  exporting: boolean;
  onExport: () => void;
  onBans: (u: UserRow) => void;
  onRole: (id: string, makeAdmin: boolean) => void;
  onView: (u: UserRow) => void;
};

export function UsersTab({ rows, failed, search, onSearch, page, totalPages, onPage, onRetry, onRefresh, totals, currentUserId, pendingId, exporting, onExport, onBans, onRole, onView }: Props) {
  const tiles = [
    { label: "Total users", value: totals?.total },
    { label: totals?.admins === 1 ? "Admin" : "Admins", value: totals?.admins },
    { label: "New in 30 days", value: totals?.newThisMonth },
  ];
  return (
    <>
      <div className="mb-6 grid grid-cols-3 gap-3">
        {tiles.map((t) => (
          <Card key={t.label}>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">{t.label}</p>
              <p className="text-data text-2xl font-bold">{t.value ?? "—"}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="p-4 sm:p-6">
          <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle>User Management</CardTitle>
              <CardDescription>View and manage registered users</CardDescription>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={onExport} disabled={exporting}>
                <Download className="mr-2 h-4 w-4" />
                {exporting ? "Exporting…" : "Export CSV"}
              </Button>
              <Button variant="outline" onClick={onRefresh}>
                <Users className="mr-2 h-4 w-4" />
                Refresh
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
          <Input
            placeholder="Search name, email, student ID or phone"
            aria-label="Search all users"
            maxLength={100}
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            className="mb-4 max-w-sm"
          />
          {failed ? (
            <LoadError what="users" onRetry={onRetry} />
          ) : !rows ? (
            <p role="status" className="py-12 text-center text-muted-foreground">{search.trim() ? "Searching…" : "Loading users…"}</p>
          ) : rows.length === 0 ? (
            <p className="py-12 text-center">{search.trim() ? "No users match your search." : "No users yet."}</p>
          ) : (
            <DataTable
              caption="Users"
              rows={rows}
              rowKey={(u) => u.id}
              columns={[
                {
                  header: "User",
                  cell: (u) => (
                    <>
                      <div className="font-medium">{[u.first_name, u.last_name].filter(Boolean).join(" ") || "N/A"}</div>
                      <div className="break-all text-xs text-muted-foreground">{u.email || "—"}</div>
                    </>
                  ),
                },
                {
                  header: "Details",
                  cell: (u) => (
                    <div className="text-xs">
                      {[u.student_id, u.course, u.phone_number].filter(Boolean).join(" · ") || "—"}
                      <div className="font-mono text-muted-foreground" title={u.id}>ID …{u.id.slice(-8)}</div>
                    </div>
                  ),
                },
                { header: "Bookings", cell: (u) => <Badge variant="outline">{u.booking_count ?? 0}</Badge> },
                { header: "Registered", cell: (u) => formatDate(u.created_at) },
                { header: "Role", cell: (u) => (u.is_admin ? <Badge className="bg-accent text-accent-foreground">Admin</Badge> : <Badge variant="outline">User</Badge>) },
                {
                  header: "Actions",
                  cell: (u) => (
                    <div className="flex flex-wrap justify-end gap-2 md:justify-start">
                      <Button size="sm" variant="outline" onClick={() => onBans(u)} aria-label={`Ban from Event: ${u.email}`} disabled={!!pendingId}>
                        Event bans
                      </Button>
                      <Button
                        size="sm"
                        variant={u.is_admin ? "destructive" : "outline"}
                        onClick={() => onRole(u.id, !u.is_admin)}
                        aria-label={`${u.is_admin ? "Remove Admin" : "Make Admin"}: ${u.email}`}
                        disabled={u.id === currentUserId || pendingId === u.id}
                      >
                        {pendingId === u.id ? "Saving…" : u.is_admin ? "Remove Admin" : "Make Admin"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => onView(u)} aria-label={`View ${u.email}`}>
                        View
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          )}
          <Pager page={page} total={totalPages} onPage={onPage} />
        </CardContent>
      </Card>
    </>
  );
}
