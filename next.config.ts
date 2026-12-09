import type { NextConfig } from "next";
import renamedRepos from "./src/data/renamed-repos.json";

const nextConfig: NextConfig = {
  // A renamed repository keeps its old links: /repositories/<old> → /repositories/<new> (permanent).
  async redirects() {
    return Object.entries(renamedRepos as Record<string, string>).map(([oldName, newName]) => ({
      source: `/repositories/${oldName}`,
      destination: `/repositories/${newName}`,
      permanent: true,
    }));
  },
};

export default nextConfig;
