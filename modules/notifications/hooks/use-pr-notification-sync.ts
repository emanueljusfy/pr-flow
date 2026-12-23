"use client";

import { useEffect, useRef } from "react";
import { loadNotificationPreferences } from "@/modules/notifications/lib/notification-preferences";
import {
  detectPrMonitorAlerts,
  detectReviewerQueueAlerts,
  type PrAlertEvent
} from "@/modules/notifications/lib/pr-alert-events";
import {
  prMonitorStore,
  prReviewerQueueStore,
  startPrBackgroundSync
} from "@/modules/prs/lib/pr-sync-stores";

/**
 * Keeps the PR datasets in sync app-wide (cadence from the notification preferences) and
 * delivers an alert whenever a dataset changes in a way the user asked to hear about.
 */
export function usePrNotificationSync(deliverAlert: (event: PrAlertEvent) => void) {
  const deliverRef = useRef(deliverAlert);

  useEffect(() => {
    deliverRef.current = deliverAlert;
  }, [deliverAlert]);

  useEffect(() => {
    // Baseline is whatever is already known (localStorage cache), so a reload does not alert.
    let monitor = prMonitorStore.getSnapshot().lastOk;
    let queue = prReviewerQueueStore.getSnapshot().lastOk;

    const unsubscribeMonitor = prMonitorStore.subscribe(() => {
      const next = prMonitorStore.getSnapshot().lastOk;
      if (!next || next === monitor) {
        return;
      }
      const alerts = detectPrMonitorAlerts(monitor?.data ?? null, next.data, loadNotificationPreferences());
      monitor = next;
      for (const alert of alerts) {
        deliverRef.current(alert);
      }
    });

    const unsubscribeQueue = prReviewerQueueStore.subscribe(() => {
      const next = prReviewerQueueStore.getSnapshot().lastOk;
      if (!next || next === queue) {
        return;
      }
      const alerts = detectReviewerQueueAlerts(queue?.data ?? null, next.data, loadNotificationPreferences());
      queue = next;
      for (const alert of alerts) {
        deliverRef.current(alert);
      }
    });

    const stopBackgroundSync = startPrBackgroundSync();

    return () => {
      stopBackgroundSync();
      unsubscribeMonitor();
      unsubscribeQueue();
    };
  }, []);
}
