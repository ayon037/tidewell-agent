/** @type {import('next').NextConfig} */
const nextConfig = {
  // data/ is read at runtime from disk, so make sure it ships with the server bundle
  outputFileTracingIncludes: { "/api/**": ["./data/**/*"] },
};
export default nextConfig;
