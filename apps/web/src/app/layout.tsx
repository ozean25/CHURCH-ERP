import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Church ERP | Thoughtful tools for church communities",
    template: "%s | Church ERP",
  },
  description:
    "A church administration platform in progress, designed to bring membership, gatherings, ministries, and communication into a clear workspace.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
