import type { NextConfig } from "next";

// The app on its own subdomain, see src/lib/site.ts. Both must be set for it to take effect.
const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");

const nextConfig: NextConfig = {
  devIndicators: false,
  // The server runs `next start -H 127.0.0.1` behind a proxy. Next shows the middleware that address as
  // "localhost", so the geofence's rewrite to /unavailable looked like another host, was proxied there and
  // failed with a 500. Without the normalisation the rewrite stays internal and returns the 451 page.
  skipMiddlewareUrlNormalize: true,
  // The subdomain's root opens the app, and app pages asked for on the main domain move to the subdomain,
  // so links from before the split keep working. Requests to any other host (a health check on
  // 127.0.0.1) are left alone.
  async redirects() {
    if (!appUrl || !siteUrl) return [];
    return [
      { source: "/", has: [{ type: "host", value: new URL(appUrl).host }], destination: "/markets", permanent: false },
      {
        source: "/:page(markets|portfolio|guide|usage)/:path*",
        has: [{ type: "host", value: new URL(siteUrl).host }],
        destination: `${appUrl}/:page/:path*`,
        permanent: false,
      },
    ];
  },
  webpack(config) {
    // RainbowKit 2 is built for wagmi 2. Its Porto and Gemini wallets import connectors that wagmi 3
    // dropped; Unless lists neither wallet, so inside RainbowKit a missing export is only a warning.
    // Remove once RainbowKit supports wagmi 3.
    config.module.rules.push({
      test: /[\\/]@rainbow-me[\\/]rainbowkit[\\/]/,
      parser: { exportsPresence: "warn" },
    });
    return config;
  },
};

export default nextConfig;
