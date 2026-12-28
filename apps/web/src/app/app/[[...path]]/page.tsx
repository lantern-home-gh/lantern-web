// page.tsx: /app and every path under it: the app, one client-rendered page (SPEC Section 4.6). The
// optional catch-all means every view's URL serves the same page, so a reload lands where the person was.

"use client";

import { AppShell } from "../shell";

/** The app. */
export default function AppPage() {
  return <AppShell />;
}
