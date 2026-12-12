import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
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
