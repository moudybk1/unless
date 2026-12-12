import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // The server runs `next start -H 127.0.0.1` behind a proxy. Next shows the middleware that address as
  // "localhost", so the geofence's rewrite to /unavailable looked like another host, was proxied there and
  // failed with a 500. Without the normalisation the rewrite stays internal and returns the 451 page.
  skipMiddlewareUrlNormalize: true,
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
