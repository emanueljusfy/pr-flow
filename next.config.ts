import type { NextConfig } from "next";
import { LEGACY_DEVTOOLS_REDIRECTS } from "./modules/settings/lib/legacy-redirects";

const nextConfig: NextConfig = {
  output: "standalone",
  // Dev-only: allow opening the app from the LAN IP (phone/tablet on the same Wi-Fi).
  // Without this, Next blocks /_next and /__nextjs resources and the UI stays on "Carregando…".
  allowedDevOrigins: ["192.168.15.6"],
  // The whiteboard server (modules/whiteboard/lib) runs tldraw's store headless; bundled for
  // route handlers it resolves React's server build, which has no createContext.
  serverExternalPackages: ["tldraw", "@tldraw/editor"],
  async redirects() {
    return LEGACY_DEVTOOLS_REDIRECTS.map((entry) => ({ ...entry, permanent: false }));
  }
};

export default nextConfig;
