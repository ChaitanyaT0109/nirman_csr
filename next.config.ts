import type { NextConfig } from "next";

// Cache Components is left off on purpose: every page reads live, per-user data
// from Supabase (row-level security), so pages render dynamically.
const nextConfig: NextConfig = {};

export default nextConfig;
