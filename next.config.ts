import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // pdfkit reads its built-in font metrics (.afm) from disk at runtime. Bundling it breaks
  // those file lookups, so keep it external and let Node require it from node_modules.
  serverExternalPackages: ["pdfkit"],
  // Client portal files are up to 25 MB. Next otherwise cuts off bodies that pass through middleware at 10 MB.
  experimental: { middlewareClientMaxBodySize: "27mb" },
  // Old addresses that are printed in filed terms and past messages.
  async redirects() {
    return [{ source: "/sms-opt-out", destination: "/sms/opt-out", permanent: true }];
  },
};

export default nextConfig;
