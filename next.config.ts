import type { NextConfig } from "next";

// Prilozi ne prolaze kroz server akcije (idu potpisanim uploadom pravo u
// Supabase Storage)
const nextConfig: NextConfig = {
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
