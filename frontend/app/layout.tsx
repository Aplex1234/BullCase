import type { Metadata } from "next";
import "./bullcase.css";

export const metadata: Metadata = {
  title: "BullCase | Company research, straight from the filings",
  description: "Transparent financial analysis, valuation and risk scoring grounded in public filings.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

