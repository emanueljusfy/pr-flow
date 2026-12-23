"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import { ptBR } from "@/modules/messages/pt-BR";

/** Footprint of a single-month `Calendar` (p-2, 7 columns and 8 rows of 1.75rem cells). */
function CalendarSkeleton() {
  return (
    <div className="p-2" role="status" aria-label={ptBR.calendar.loading} data-testid="calendar-skeleton">
      <Skeleton className="h-[15rem] w-[12.25rem]" />
    </div>
  );
}

/**
 * `Calendar` for popovers and dialogs: react-day-picker is only fetched when the picker opens,
 * instead of shipping in the first-load JS of every route that has a date field.
 */
export const LazyCalendar = dynamic(
  () => import("@/components/ui/calendar").then((module) => module.Calendar),
  { ssr: false, loading: CalendarSkeleton }
);
