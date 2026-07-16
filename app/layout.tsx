import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";

const title = "오카리나 손끝 교실 | 리얼 핸드 운지 연습";
const description = "12공 알토 C 오카리나 20음을 실제 손 모양과 관절 모션으로 익히는 반응형 운지 학습 도구";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host") || "localhost:3000";
  const forwardedProtocol = requestHeaders.get("x-forwarded-proto");
  const protocol = forwardedProtocol || (host.startsWith("localhost") ? "http" : "https");
  const origin = `${protocol}://${host}`;
  const imageUrl = `${origin}/og.png`;

  return {
    metadataBase: new URL(origin),
    title,
    description,
    keywords: ["오카리나", "운지표", "알토 C", "오카리나 배우기", "12공 오카리나"],
    icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
    openGraph: {
      type: "website",
      locale: "ko_KR",
      url: origin,
      siteName: "오카리나 손끝 교실",
      title,
      description,
      images: [{ url: imageUrl, width: 1728, height: 904, alt: "오카리나 손끝 교실 - 손의 움직임으로 익히는 20음 운지" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [imageUrl],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FAF6EF",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
