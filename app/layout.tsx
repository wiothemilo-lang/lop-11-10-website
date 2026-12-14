import type { Metadata } from "next";
import { Suspense } from "react";
import { Be_Vietnam_Pro, Newsreader } from "next/font/google";
import { ConvexAuthNextjsServerProvider } from "@/lib/convexAuth";
import "./globals.css";

const newsreader = Newsreader({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Lớp 11/10 • THPT Huỳnh Ngọc Huệ",
  icons: { icon: "/class-logo.png", apple: "/class-logo.png" },
  description: "Không gian chung của lớp 11/10, THPT Huỳnh Ngọc Huệ. Niên khóa 2025–2028.",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`${newsreader.variable} ${beVietnamPro.variable}`}>
      <body>
        <Suspense>
          <ConvexAuthNextjsServerProvider>{children}</ConvexAuthNextjsServerProvider>
        </Suspense>
      </body>
    </html>
  );
}
