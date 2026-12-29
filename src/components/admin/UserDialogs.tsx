import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { formatDate, type AdminEvent } from "./common";
import type { UserRow } from "./UsersTab";

type BanProps = {
  open: boolean;
  user: UserRow;
  events: AdminEvent[];
  onClose: () => void;
  /** Resolves to false when the server refused. */
  onBan: (eventId: string, userId: string) => Promise<boolean>;
  onUnban: (eventId: string, userId: string) => Promise<void>;
};

export function BanDialog({ open, user, events, onClose, onBan, onUnban }: BanProps) {
  const [eventId, setEventId] = useState("");
  const [pending, setPending] = useState(false);
  // Bans used to be one-way: nothing listed them, so a mistaken ban was permanent.
  const bannedFrom = events.filter((ev) => (ev.banned_users ?? []).map(String).includes(String(user.id)));
  const chosen = events.find((ev) => ev.id === eventId);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[92vh] grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ban User from Event</DialogTitle>
          <DialogDescription className="break-all">Ban {user.email} from an event</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor="event-select">Select Event</Label>
            <select id="event-select" className="mt-1 w-full rounded border bg-background px-3 py-2" value={eventId} onChange={(e) => setEventId(e.target.value)}>
              <option value="">-- Select an event --</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>{ev.title}</option>
              ))}
            </select>
          </div>
          {chosen && (
            <p className="text-sm text-muted-foreground">
              This will ban the user from: <span className="font-medium">{chosen.title}</span>
            </p>
          )}
          {bannedFrom.length > 0 && (
            <div className="rounded-xl border border-border p-3">
              <p className="mb-2 text-sm font-medium">Already banned from</p>
              <ul className="space-y-2">
                {bannedFrom.map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{ev.title}</span>
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => void onUnban(ev.id, String(user.id))}>
                      Unban
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button
            disabled={!eventId || pending}
            onClick={async () => {
              setPending(true);
              const banned = await onBan(eventId, user.id);
              setPending(false);
              if (banned) onClose();
            }}
          >
            {pending ? "Banning…" : "Ban User"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UserDialog({ open, user, onClose }: { open: boolean; user: UserRow; onClose: () => void }) {
  const fields = [
    ["Name", [user.first_name, user.last_name].filter(Boolean).join(" ") || "N/A"],
    ["Email", user.email],
    ["User ID", user.id],
    ["Student ID", user.student_id || "N/A"],
    ["Course", user.course || "N/A"],
    ["Phone", user.phone_number || "N/A"],
    ["Registered", formatDate(user.created_at)],
  ];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>User Details</DialogTitle>
          <DialogDescription className="sr-only">Account details</DialogDescription>
        </DialogHeader>
        <dl className="space-y-3">
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm font-medium">{label}</dt>
              <dd className="break-all">{value}</dd>
            </div>
          ))}
          <div>
            <dt className="text-sm font-medium">Role</dt>
            <dd>
              <Badge className={user.is_admin ? "bg-accent text-accent-foreground" : ""}>{user.is_admin ? "Admin" : "User"}</Badge>
            </dd>
          </div>
        </dl>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
