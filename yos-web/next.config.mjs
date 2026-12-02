// The Android build bundles the portal as static files, so it needs `output: 'export'`.
// The normal server build is left untouched.
const isMobileBuild = process.env.YOS_MOBILE === '1';

/** @type {import('next').NextConfig} */
const nextConfig = isMobileBuild
  ? {
      output: 'export',
      trailingSlash: true,
      images: { unoptimized: true },
    }
  : {};

export default nextConfig;
