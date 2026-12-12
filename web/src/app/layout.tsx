import type { Metadata, Viewport } from "next";
import { DM_Mono, Funnel_Display, Funnel_Sans } from "next/font/google";
import { Providers } from "@/components/Providers";
import "./globals.css";

const funnelDisplay = Funnel_Display({ variable: "--font-funnel-display", subsets: ["latin"] });
const funnelSans = Funnel_Sans({ variable: "--font-funnel-sans", subsets: ["latin"] });
const dmMono = DM_Mono({ variable: "--font-dm-mono", subsets: ["latin"], weight: ["300", "400", "500"] });

export const metadata: Metadata = {
  title: { default: "Unless | Conditional stock markets on Base", template: "%s | Unless" },
  description:
    "For one event, Unless shows what a tokenized stock is worth if the event happens and if it does not, and lets you buy the stock in only one of those cases.",
};

export const viewport: Viewport = { themeColor: "#0B1220" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${funnelDisplay.variable} ${funnelSans.variable} ${dmMono.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
