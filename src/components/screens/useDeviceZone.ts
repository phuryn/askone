"use client";

import { useSyncExternalStore } from "react";

const subscribeToDeviceZone = () => () => undefined;
const readDeviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverDeviceZone = () => null;

/** No device zone in server HTML. Read the browser's own zone after hydration. */
export function useDeviceZone() {
  return useSyncExternalStore(subscribeToDeviceZone, readDeviceZone, serverDeviceZone);
}
