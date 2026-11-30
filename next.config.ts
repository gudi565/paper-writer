import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdf-parse v2 内部动态加载 worker，需排除出服务端打包
  serverExternalPackages: ["pdf-parse"],
};

export default nextConfig;
