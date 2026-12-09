const isStaticDemo = process.env.NEXT_PUBLIC_DEMO_API === 'true';

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@ticketing/shared'],
  ...(isStaticDemo ? { output: 'export', images: { unoptimized: true } } : {}),
};

module.exports = nextConfig;
