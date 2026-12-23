import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Only the desktop build needs the self-contained server.
  output: process.env.STORY_STANDALONE ? "standalone" : undefined,
};

export default nextConfig;
