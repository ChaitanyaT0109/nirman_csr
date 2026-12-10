import type { NextConfig } from "next";

// Cache Components is left off on purpose: every page reads live, per-user data
// from Supabase (row-level security), so pages render dynamically.
const nextConfig: NextConfig = {
  // The Docker image builds a self-contained server (NEXT_OUTPUT=standalone is set only in the
  // Dockerfile). Vercel and local builds are unchanged.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
};

export default nextConfig;
