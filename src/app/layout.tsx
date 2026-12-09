import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Bhara · Rent & Vacancy Manager",
  description: "Your rentals, at a glance. A private rent and vacancy manager.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Bhara", statusBarStyle: "default" },
  icons: { apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#246449",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
