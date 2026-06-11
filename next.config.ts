import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone", // minimal Docker image — copies only what's needed

  // Allow images from Azure AD profile pictures and DocuSeal
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.microsoft.com",
      },
      {
        protocol: "https",
        hostname: "*.microsoftonline.com",
      },
    ],
  },

  // Security headers applied at the framework level (Caddy also adds these)
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
