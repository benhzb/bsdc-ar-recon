import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: "/brim-recon",
  images: { unoptimized: true },
};

export default nextConfig;
