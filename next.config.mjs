/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async redirects() {
    return [
      { source: "/syllabus/round-2", destination: "/syllabus", permanent: true },
      // Printed certificates carry the short form ascent.amshq.in/v/XXXX-XXXX.
      { source: "/v/:code", destination: "/verify/:code", permanent: true },
    ];
  },
  async headers() {
    return [{ source: "/admin-finals", headers: [
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }, { source: "/certificate", headers: [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }, { source: "/register/status", headers: [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }];
  },
  experimental: {
    serverComponentsExternalPackages: ["@google-cloud/firestore"],
    outputFileTracingIncludes: {
      "/api/results": ["./leaderboard/standings-ams-ascent-round-1.csv"],
      "/results": ["./leaderboard/standings-ams-ascent-round-1.csv"],
      "/api/results/round-2": ["./leaderboard/standings-ams-ascent-round-2-individual.csv"],
      "/results/round-2": ["./leaderboard/standings-ams-ascent-round-2-individual.csv"],
    },
  },
};

export default nextConfig;
