/** Static, read-only site: no server, no API keys. */
const config = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ['@pinlock/core'],
  // The repo typechecks with its own TypeScript; see npm run typecheck.
  typescript: { ignoreBuildErrors: true },
};
export default config;
