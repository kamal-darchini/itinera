// Next.js config. `standalone` output makes a small self-contained server for
// the Docker image (deploy/Dockerfile).
/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Frame-Options', value: 'DENY' },
      ],
    }, {
      // B1 (#127): Google's sign-in button checks the page's origin from the referrer; send the origin only, and only
      // from the sign-in page (the last matching rule wins).
      source: '/login',
      headers: [{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }],
    }];
  },
};
export default nextConfig;
