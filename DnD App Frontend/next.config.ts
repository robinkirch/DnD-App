import path from 'path';
import type { NextConfig } from 'next';

// Das Shared-Package liegt außerhalb dieses Projekts (../DnD App Shared).
// Turbopack und das File-Tracing müssen deshalb den übergeordneten Ordner kennen.
const workspaceRoot = path.join(__dirname, '..');

const nextConfig: NextConfig = {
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
