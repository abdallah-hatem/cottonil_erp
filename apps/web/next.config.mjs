const config = {
  poweredByHeader: false,
  async redirects() {
    return [{ source: '/', destination: '/en/hr/employees', permanent: false }];
  },
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: (process.env.API_ORIGIN || 'http://127.0.0.1:4201') + '/api/v1/:path*',
      },
    ];
  },
};
export default config;
