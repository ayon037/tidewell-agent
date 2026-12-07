import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tidewell Appliance Repair",
  description: "Chat with Tidewell: prices, areas, order status and bookings.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
