import type { NextConfig } from "next";

// Prilozi ne prolaze kroz server akcije (idu potpisanim uploadom pravo u
// Supabase Storage)
// CSP se pravi po zahtevu (nonce), pa stoji u proxy.ts; ovde su zaglavlja koja
// važe za sve odgovore, i za API
const SECURITY_HEADERS = [
  // Stranica ne sme da se prikaže unutar tuđeg okvira (clickjacking)
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  experimental: {
    // Slike nalepljene u potpis/telo mejla putuju kao data: URL unutar HTML-a
    // (potpis sme do 1,5 MB), a podrazumevani limit je 1 MB — čuvanje bi
    // pucalo. Vercel ionako ne prima više od 4,5 MB.
    serverActions: {
      bodySizeLimit: "4mb",
    },
    // Sve strane su dinamičke, pa se podrazumevano svaki povratak na već
    // viđenu stranu ponovo dohvata sa servera (~200ms čekanja na bazu).
    // Kratko pamćenje u pretraživaču čini kretanje kroz aplikaciju trenutnim;
    // izmene se i dalje vide odmah jer server akcije zovu revalidatePath.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
};

export default nextConfig;
