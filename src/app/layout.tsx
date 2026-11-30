import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "笔耕 PaperTill · 论文写作辅助",
  description: "辅助思考与表达的论文写作工作台：文献、大纲、分节写作、引用防幻觉、版本、导出",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="antialiased bg-stone-50 text-stone-800 min-h-screen">{children}</body>
    </html>
  );
}
