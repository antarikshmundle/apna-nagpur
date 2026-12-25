import type { Metadata, Viewport } from "next";
import { Mukta } from "next/font/google";
import "./globals.css";

// Mukta covers Latin and Devanagari in one family.
const mukta = Mukta({
  variable: "--font-mukta",
  subsets: ["latin", "devanagari"],
  weight: ["400", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Apna Nagpur",
  description:
    "Ride a scooter through Nagpur in your browser, starting at the Zero Mile.",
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
