import path from 'path';
import type { NextConfig } from 'next';

// Das Shared-Package liegt außerhalb dieses Projekts (../dnd-app-shared).
// Turbopack und das File-Tracing müssen deshalb den übergeordneten Ordner kennen.
const workspaceRoot = path.join(__dirname, '..');

const nextConfig: NextConfig = {
  // Die E2E-Tests bauen in einen eigenen Ordner (.next-e2e), damit der normale Build unberührt bleibt.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  turbopack: {
    root: workspaceRoot,
  },
  outputFileTracingRoot: workspaceRoot,
  transpilePackages: ['@tavern/shared'],
  images: {
    // Bilder kommen als Data-URIs aus der API; eine Optimierung über den Next-Server ist nicht nötig.
    unoptimized: true,
  },
};

export default nextConfig;
