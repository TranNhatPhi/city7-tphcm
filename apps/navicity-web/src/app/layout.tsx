import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NaviCity — TP.HCM 3D Digital Twin & Open-World Console",
  description:
    "Giao diện 3D Web (Next.js + Three.js) kết nối trực tiếp tới nền tảng mô phỏng đô thị Rust (Xeon 36 CPUs · UTM Zone 48N).",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className="dark">
      <body>{children}</body>
    </html>
  );
}
