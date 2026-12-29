import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/use-toast";
import { TicketFront } from "@/components/ticket/Ticket3D";
import { DEFAULT_TICKET_SETTINGS, ticketSettingsOf, type TicketSettings } from "@/components/ticket/ticketData";
import { fromLocalDateTimeParts, toLocalDateTimeParts } from "@/lib/datetime";
import { useAuth } from "@/providers/AuthProvider";
import { errorText, type AdminEvent } from "./common";

/** Sentinel option in the category dropdown — Radix rejects an empty value. */
const NEW_CATEGORY = "__new_category__";

type Props = {
  open: boolean;
  /** The event being edited, or null to create one. Remount (key) to start afresh. */
  event: AdminEvent | null;
  /** Every event, for the category list. */
  events: AdminEvent[];
  onClose: () => void;
  onSaved: () => void;
};

export default function EventFormDialog({ open, event, events, onClose, onSaved }: Props) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  // Both parts from local fields (the old UTC date + local time split a day in IST).
  const [initial] = useState(() => (event ? toLocalDateTimeParts(event.date) : { date: "", time: "19:00" }));
  const currentEventId: string | null = event?.id ?? null;
  const [eventTitle, setEventTitle] = useState<string>(event?.title ?? "");
  const [eventDescription, setEventDescription] = useState<string>(event?.description ?? "");
  const [eventDate, setEventDate] = useState(initial.date);
  const [eventTime, setEventTime] = useState(initial.time);
  const [eventLocation, setEventLocation] = useState<string>(event?.location ?? "");
  const [eventPrice, setEventPrice] = useState<string>(event ? event.price.toString() : "");
  const [eventCategory, setEventCategory] = useState<string>(event?.category ?? "");
  // Swaps the category dropdown for a free-text field when inventing a category.
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [eventImageUrl, setEventImageUrl] = useState<string>(event?.image_url || "");
  const [publishEvent, setPublishEvent] = useState<boolean>(event?.is_published ?? false);
  const [isFreeEvent, setIsFreeEvent] = useState<boolean>(event?.is_free || false);
  const [maxSeatsPerUser, setMaxSeatsPerUser] = useState<number>(event?.max_seats_per_user || 10);
  // What this event's tickets print (issuer, which attendee fields, labels, a note).
  const [ticketSettings, setTicketSettings] = useState<TicketSettings>(() => (event ? ticketSettingsOf(event) : DEFAULT_TICKET_SETTINGS));
  const setTicket = <K extends keyof TicketSettings>(k: K, v: TicketSettings[K]) =>
    setTicketSettings((prev) => ({ ...prev, [k]: v }));
  // Guards Save against a double click creating the event twice.
  const [savingEvent, setSavingEvent] = useState(false);
  const [isGeneratingDesc, setIsGeneratingDesc] = useState(false);
  const [descCooldown, setDescCooldown] = useState(0);

  useEffect(() => {
    if (descCooldown <= 0) return;
    const timer = setTimeout(() => setDescCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [descCooldown]);

  /**
   * Every category already in use, drafts included — the source for the
   * create/edit dropdown. Deriving it from the events we already hold keeps
   * it in step with the home page's "Browse by" bar, which is built from the
   * same stored values (via /api/events?facets=true, published events only).
   *
   * Deduped case-insensitively so "Music" and "music" can't become two pills.
   */
  const existingCategories = useMemo(() => {
    const byLower = new Map<string, string>();
    for (const e of events) {
      const label = String(e.category ?? "").trim();
      if (label && !byLower.has(label.toLowerCase())) {
        byLower.set(label.toLowerCase(), label);
      }
    }
    // The event being edited may spell its category differently from the one
    // that won the dedupe; without this the trigger would fall back to the
    // placeholder and look like nothing was selected. Skipped while a new
    // category is being typed, or the field would flip to a dropdown mid-word.
    const current = eventCategory.trim();
    if (current && !creatingCategory) byLower.set(current.toLowerCase(), current);
    return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
  }, [events, eventCategory, creatingCategory]);

  const generateAIDescription = async () => {
    if (!eventTitle || !eventCategory) {
      toast({ title: "Missing fields", description: "Enter event title and category first.", variant: "destructive" });
      return;
    }
    setIsGeneratingDesc(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const res = await fetch("/api/admin/generate-description", {
        method: "POST",
        headers,
        body: JSON.stringify({ title: eventTitle, category: eventCategory, imageUrl: eventImageUrl || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Generation failed");
      setEventDescription(data.description);
      setDescCooldown(15);
      toast({ title: "Description generated!", description: "AI description has been filled in. Feel free to edit it." });
    } catch (err) {
      toast({ title: "Generation failed", description: errorText(err), variant: "destructive" });
    } finally {
      setIsGeneratingDesc(false);
    }
  };

  const handleEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!user) {
      toast({
        title: "Error",
        description: "You must be logged in to create events",
        variant: "destructive",
      });
      return;
    }
    
    // Validate form
    if (!eventTitle || !eventDescription || !eventDate || !eventLocation || (!isFreeEvent && !eventPrice) || !eventCategory.trim()) {
      toast({
        title: "Error",
        description: "Please fill in all required fields",
        variant: "destructive",
      });
      return;
    }
    
    if (savingEvent) return;
    setSavingEvent(true);
    try {
      // Combine date and time
      const dateTime = fromLocalDateTimeParts(eventDate, eventTime);

      // Snap a freshly typed category onto an existing one that differs only
      // by case, so "music" doesn't sit beside "Music" in the Browse-by bar.
      const typed = eventCategory.trim();
      const category =
        existingCategories.find((c) => c.toLowerCase() === typed.toLowerCase()) ?? typed;

      const eventData = {
        title: eventTitle,
        description: eventDescription,
        date: dateTime.toISOString(),
        location: eventLocation,
        price: isFreeEvent ? 0 : parseFloat(eventPrice),
        category,
        image_url: eventImageUrl || null,
        is_published: publishEvent,
        created_by: user.id, // Ensure this is set to the current user's ID
        is_free: isFreeEvent,
        max_seats_per_user: maxSeatsPerUser,
        ticket_settings: {
          ...ticketSettings,
          issuer: ticketSettings.issuer?.trim() || null,
          note: ticketSettings.note?.trim() || null,
        },
      };

      const headers: Record<string, string> = { "Content-Type": "application/json" };

      let response: Response;
      if (currentEventId) {
        // Update existing event
        response = await fetch(`/api/events/${currentEventId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify(eventData),
        });
      } else {
        // Create new event
        response = await fetch("/api/events", {
          method: "POST",
          headers,
          body: JSON.stringify(eventData),
        });
      }

      const result = await response.json();
      if (!response.ok) {
        console.error("Error result:", result);
        throw new Error(result.error || "Failed to save event");
      }
      
      toast({
        title: "Success",
        description: currentEventId ? "Event updated successfully" : "Event created successfully",
      });
      
      onSaved();
      // The home page and /events build their category bar from a cached
      // React Query entry; drop it so a brand-new category shows up as soon
      // as the admin navigates there instead of up to 5 minutes later.
      void queryClient.invalidateQueries({ queryKey: ["events"] });
      if (currentEventId) void queryClient.invalidateQueries({ queryKey: ["event", currentEventId] });
      onClose();
    } catch (error) {
      console.error("Error saving event:", error);
      toast({
        title: "Error",
        description: errorText(error),
        variant: "destructive",
      });
    } finally {
      setSavingEvent(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
          <form onSubmit={handleEventSubmit}>
            <DialogHeader>
              <DialogTitle>
                {currentEventId ? "Edit Event" : "Create New Event"}
              </DialogTitle>
              <DialogDescription>
                {currentEventId
                  ? "Make changes to the event details"
                  : "Fill in the details for the new event"}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <Label htmlFor="title">Event Title</Label>
                  <Input
                    id="title"
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="Enter event title"
                    required
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <Label htmlFor="description">Description</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={generateAIDescription}
                      disabled={isGeneratingDesc || descCooldown > 0 || !eventTitle || !eventCategory}
                      className="h-7 text-xs gap-1"
                    >
                      {isGeneratingDesc
                        ? <><Loader2 className="h-3 w-3 animate-spin" /> Generating…</>
                        : descCooldown > 0
                          ? <>Wait {descCooldown}s</>
                          : <><Sparkles className="h-3 w-3" /> Generate AI Description</>}
                    </Button>
                  </div>
                  <Textarea
                    id="description"
                    value={eventDescription}
                    onChange={(e) => setEventDescription(e.target.value)}
                    placeholder="Enter event description or click Generate AI Description above"
                    className="min-h-32"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="date">Date</Label>
                    <Input
                      id="date"
                      type="date"
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="time">Time</Label>
                    <Input
                      id="time"
                      type="time"
                      value={eventTime}
                      onChange={(e) => setEventTime(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="location">Location</Label>
                  <Input
                    id="location"
                    value={eventLocation}
                    onChange={(e) => setEventLocation(e.target.value)}
                    placeholder="Enter event location"
                    required
                  />
                </div>

                <div className="flex items-center space-x-2 mb-3">
                  <Switch
                    id="isFreeEvent"
                    checked={isFreeEvent}
                    onCheckedChange={setIsFreeEvent}
                  />
                  <Label htmlFor="isFreeEvent">Free Event</Label>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="category">Category</Label>
                    {creatingCategory || existingCategories.length === 0 ? (
                      <div className="flex gap-2">
                        <Input
                          id="category"
                          value={eventCategory}
                          onChange={(e) => setEventCategory(e.target.value)}
                          placeholder="New category name"
                          required
                        />
                        {existingCategories.length > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                              setCreatingCategory(false);
                              setEventCategory("");
                            }}
                          >
                            Pick
                          </Button>
                        )}
                      </div>
                    ) : (
                      <Select
                        value={eventCategory}
                        onValueChange={(value) => {
                          if (value === NEW_CATEGORY) {
                            setCreatingCategory(true);
                            setEventCategory("");
                            return;
                          }
                          setEventCategory(value);
                        }}
                      >
                        <SelectTrigger id="category">
                          <SelectValue placeholder="Select a category" />
                        </SelectTrigger>
                        <SelectContent>
                          {existingCategories.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                          <SelectItem value={NEW_CATEGORY}>+ Create new category…</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      A new category appears in the site's “Browse by” bar once a
                      published event uses it.
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="price">Price (₹) {isFreeEvent && "(Free)"}</Label>
                    <Input
                      id="price"
                      type="number"
                      value={isFreeEvent ? "0" : eventPrice}
                      onChange={(e) => setEventPrice(e.target.value)}
                      placeholder="0.00"
                      min="0"
                      step="0.01"
                      disabled={isFreeEvent}
                      required={!isFreeEvent}
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="maxSeatsPerUser">Maximum seats per user</Label>
                  <Input
                    id="maxSeatsPerUser"
                    type="number"
                    value={maxSeatsPerUser}
                    onChange={(e) => setMaxSeatsPerUser(parseInt(e.target.value) || 1)}
                    min="1"
                    required
                  />
                </div>

                <div>
                  <Label htmlFor="imageUrl">Image URL (optional)</Label>
                  <Input
                    id="imageUrl"
                    value={eventImageUrl}
                    onChange={(e) => setEventImageUrl(e.target.value)}
                    placeholder="Enter image URL"
                  />
                </div>

                {/* ── What this event's tickets print ── */}
                <fieldset className="rounded-2xl border border-border p-4">
                  <legend className="px-1 font-display text-xl font-extrabold uppercase">Ticket</legend>
                  <p className="mb-4 text-xs text-muted-foreground">
                    What attendees' tickets show for this event. Changes apply to tickets already booked too.
                  </p>
                  <div className="grid gap-3">
                    <div>
                      <Label htmlFor="tsIssuer">Issued by</Label>
                      <Input
                        id="tsIssuer"
                        value={ticketSettings.issuer ?? ""}
                        onChange={(e) => setTicket("issuer", e.target.value)}
                        placeholder="e.g. Invertis University (leave empty for none)"
                        maxLength={80}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-4 rounded-xl bg-muted/50 px-3 py-2.5">
                      <Label htmlFor="tsHolder" className="font-normal">Print the attendee's name</Label>
                      <Switch id="tsHolder" checked={ticketSettings.show_holder} onCheckedChange={(v) => setTicket("show_holder", v)} />
                    </div>
                    {(
                      [
                        ["show_student_id", "student_id_label", "tsStudentId", "Ask for a student ID"],
                        ["show_course", "course_label", "tsCourse", "Ask for a course"],
                      ] as const
                    ).map(([flag, labelKey, id, text]) => (
                      <div key={id} className="grid gap-2 rounded-xl bg-muted/50 px-3 py-2.5">
                        <div className="flex items-center justify-between gap-4">
                          <Label htmlFor={id} className="font-normal">{text}</Label>
                          <Switch id={id} checked={ticketSettings[flag]} onCheckedChange={(v) => setTicket(flag, v)} />
                        </div>
                        {ticketSettings[flag] && (
                          <div className="flex items-center gap-3">
                            <Label htmlFor={`${id}Label`} className="shrink-0 text-xs text-muted-foreground">
                              Shown as
                            </Label>
                            <Input
                              id={`${id}Label`}
                              value={ticketSettings[labelKey]}
                              onChange={(e) => setTicket(labelKey, e.target.value)}
                              maxLength={40}
                              className="h-9"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                    <div>
                      <Label htmlFor="tsNote">Note on the ticket (optional)</Label>
                      <Input
                        id="tsNote"
                        value={ticketSettings.note ?? ""}
                        onChange={(e) => setTicket("note", e.target.value)}
                        placeholder="e.g. Entry from Gate 3 · Doors open 6:30 PM"
                        maxLength={160}
                      />
                    </div>
                    {/* Live preview: the real ticket face, scaled down, with sample attendee details. */}
                    <div aria-hidden="true" className="overflow-x-auto rounded-xl bg-muted/50 p-3">
                      <p className="mb-2 text-xs font-medium text-muted-foreground">Preview</p>
                      <div style={{ width: 760, zoom: 0.72 }}>
                        <div className="tk-scene">
                          <TicketFront
                            qr=""
                            t={{
                              bookingId: "preview",
                              ref: "PREVIEW1",
                              status: "confirmed",
                              checkedIn: false,
                              title: eventTitle || "Your event",
                              category: eventCategory,
                              date: eventDate ? fromLocalDateTimeParts(eventDate, eventTime).toISOString() : "",
                              time: eventTime
                                ? new Date(`2000-01-01T${eventTime}`).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
                                : "",
                              venue: eventLocation,
                              imageUrl: null,
                              isFree: isFreeEvent,
                              total: isFreeEvent ? 0 : parseFloat(eventPrice) || 0,
                              seats: [{ row: "C", number: 7, type: "standard" }],
                              bookedAt: "",
                              holder: ticketSettings.show_holder ? "Asha Verma" : "",
                              studentId: ticketSettings.show_student_id ? "BCS2022171" : "",
                              course: ticketSettings.show_course ? "B.Tech CSE" : "",
                              issuer: ticketSettings.issuer?.trim() ?? "",
                              studentIdLabel: ticketSettings.student_id_label || "Student ID",
                              courseLabel: ticketSettings.course_label || "Course",
                              note: ticketSettings.note?.trim() ?? "",
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </fieldset>

                <div className="flex items-center space-x-2">
                  <Switch
                    id="publishEvent"
                    checked={publishEvent}
                    onCheckedChange={setPublishEvent}
                  />
                  <Label htmlFor="publishEvent">Publish event</Label>
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingEvent}>
                {savingEvent ? "Saving…" : "Save event"}
              </Button>
            </DialogFooter>
          </form>
      </DialogContent>
    </Dialog>
  );
}
