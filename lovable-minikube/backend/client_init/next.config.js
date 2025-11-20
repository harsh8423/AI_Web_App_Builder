/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Enable polling for file watching in Docker/Kubernetes (required for HMR in volumes)
  webpack: (config, { dev, isServer }) => {
    if (dev) {
      // Enable polling for file watching in containerized environments
      config.watchOptions = {
        poll: 1000, // Check for changes every second
        aggregateTimeout: 300, // Delay before rebuilding once the first file changed
        ignored: ['**/node_modules', '**/.git', '**/.next'],
      };
    }
    return config;
  },
};

module.exports = nextConfig;

