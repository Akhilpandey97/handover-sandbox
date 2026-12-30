import { formatArrCr } from "@/lib/arr";
import type { PortalData } from "./types";

export function buildStagesFromChecklist(
  checklist: PortalData["checklist"],
): { num: number; label: string }[] {
  if (!checklist || checklist.length === 0) {
    return [{ num: 1, label: "No Items" }];
  }
  return checklist.map((item, i) => ({
    num: i + 1,
    label: item.title,
  }));
}

export function formatArr(arr: number | null): string {
  if (!arr) return "—";
  return formatArrCr(arr);
}

export function formatDate(d: string | null) {
  if (!d) return "—";
  return d;
}

export function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function deriveCurrentStage(data: PortalData): number {
  const checklist = data.checklist;
  if (!checklist || checklist.length === 0) return 1;
  const firstIncomplete = checklist.findIndex((c) => !c.completed);
  if (firstIncomplete === -1) return checklist.length;
  return firstIncomplete + 1;
}

export function darkMode_bg() {
  return "#253553";
}

export function generateIcsContent(meeting: NonNullable<PortalData["meetings"]>[0], projectName: string): string {
  const start = new Date(`${meeting.meeting_date}T${meeting.meeting_time || "09:00"}:00`);
  const end = new Date(start.getTime() + (meeting.duration_minutes || 60) * 60000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Handover//Portal//EN",
    "BEGIN:VEVENT",
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${meeting.title}`,
    `DESCRIPTION:${meeting.description || ""} — ${projectName}`,
    meeting.location ? `LOCATION:${meeting.location}` : "",
    meeting.meeting_link ? `URL:${meeting.meeting_link}` : "",
    `ORGANIZER;CN=${meeting.organizer_name || "Handover"}:MAILTO:noreply@handover.city`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
}
