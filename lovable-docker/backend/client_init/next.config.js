/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Enable polling for file watching in Docker (required for HMR in Docker volumes)
  webpackDevMiddleware: (config) => {
    config.watchOptions = {
      poll: 10000, // Check for changes every second
      aggregateTimeout: 300, // Delay before rebuilding once the first file changed
    };
    return config;
  },
};

module.exports = nextConfig;

