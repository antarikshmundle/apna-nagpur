import type { Metadata, Viewport } from "next";
import { Mukta } from "next/font/google";
import "./globals.css";

// Mukta covers Latin and Devanagari in one family.
const mukta = Mukta({
  variable: "--font-mukta",
  subsets: ["latin", "devanagari"],
  weight: ["400", "600", "700", "800"],
});

const title = "APNA NAGPUR — 3D Open-World Scooter Game";
const description =
  "Ride a scooter through Nagpur in your browser: Zero Mile, Sitabuldi, Deekshabhoomi, the Maha Metro and Futala Lake. Dodge cows and autos, and deliver hot tarri poha in 90 seconds.";

// On Vercel, Next.js resolves share-image URLs from the deployment's domain.
export const metadata: Metadata = {
  title,
  description,
  applicationName: "Apna Nagpur",
  keywords: ["Nagpur", "Sitabuldi", "Futala Lake", "Deekshabhoomi", "Zero Mile", "browser game", "3D scooter game"],
  openGraph: { title, description, siteName: "Apna Nagpur", type: "website", locale: "en_IN" },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#14110f",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${mukta.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
