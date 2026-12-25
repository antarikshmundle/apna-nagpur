import { CanvasTexture, MeshLambertMaterial } from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";

interface SignSpec {
  marathi?: string;
  english: string;
  background: string;
  text: string;
  /** Colour of the English line and border. */
  accent: string;
  /** Road signs get a plain border; shop boards get a painted band. */
  kind: "shop" | "road";
}

const road = (marathi: string, english: string): SignSpec => ({
  marathi,
  english,
  background: "#0b5a38",
  text: "#ffffff",
  accent: "#ffffff",
  kind: "road",
});

const shop = (
  marathi: string,
  english: string,
  background: string,
  text: string,
  accent: string,
): SignSpec => ({ marathi, english, background, text, accent, kind: "shop" });

const SIGNS = {
  zeroMile: road("झिरो माईल", "ZERO MILE"),
  sitabuldi: road("सीताबर्डी मुख्य मार्ग", "SITABULDI MAIN ROAD"),
  futala: road("फुटाळा तलाव", "FUTALA LAKE"),
  metro: {
    ...road("सीताबर्डी मेट्रो", "SITABULDI METRO"),
    background: "#17407f",
  },
  slowDown: {
    marathi: "हळू चाला भाऊ",
    english: "SLOW DOWN",
    background: "#ffc81a",
    text: "#161310",
    accent: "#161310",
    kind: "road",
  },
  pce: {
    english: "PCE Hingna Road →",
    background: "#0b5a38",
    text: "#ffffff",
    accent: "#ffffff",
    kind: "road",
  },
  tarriPoha: shop("गरमागरम तर्री पोहे", "TARRI POHA", "#b3161b", "#ffe14d", "#ffffff"),
  saoji: shop("सावजी भोजनालय", "SAOJI SPECIAL", "#5e0f16", "#ffffff", "#ffb020"),
  chai: shop("कटिंग चहा", "CHAI TAPRI", "#0f5f59", "#ffffff", "#ffd257"),
  sarees: shop("विदर्भ साडी सेंटर", "VIDARBHA SAREES", "#8c1458", "#ffffff", "#ffd257"),
  books: shop("नागपूर बुक डेपो", "NAGPUR BOOK DEPOT", "#143f8a", "#ffffff", "#ffd83d"),
  barfi: shop("संत्रा बर्फी", "ORANGE BARFI", "#f07a12", "#1b1208", "#1b1208"),
  santra: shop("नागपुरी संत्री", "NAGPUR ORANGES", "#ffd23d", "#b8330a", "#1d5c23"),
  medical: shop("औषधालय", "MEDICAL STORES", "#f6f6f2", "#0a6b34", "#c4161c"),
  mobile: shop("मोबाईल रिपेअर", "MOBILE REPAIR", "#141414", "#ffffff", "#4fd8ff"),
  paan: shop("पान पॅलेस", "PAAN PALACE", "#186b2a", "#fff04d", "#ffffff"),
  jewellers: shop("सराफा बाजार", "GOLD & SILVER", "#2a0d3f", "#ffd257", "#ffffff"),
} satisfies Record<string, SignSpec>;

export type SignId = keyof typeof SIGNS;

/** Boards that hang on market shopfronts, in street order. */
export const SHOP_SIGNS: readonly SignId[] = [
  "saoji",
  "sarees",
  "tarriPoha",
  "mobile",
  "books",
  "barfi",
  "jewellers",
  "chai",
  "medical",
  "paan",
];

/** Width divided by height of each board. */
export const signAspect = (id: SignId): number => (id === "pce" ? 5 : 3);

/**
 * Paints bilingual boards onto canvases. Each board is drawn once and its
 * material shared by every copy in the city.
 */
export class SignageGenerator {
  private readonly materials = new Map<SignId, MeshLambertMaterial>();
  private readonly fontFamily = SignageGenerator.fontFamily();

  constructor(private readonly anisotropy: number) {}

  /**
   * Canvas text silently falls back if a web font is not loaded yet, and many
   * phones have no bold Devanagari font. Await this before drawing signs.
   */
  static async loadFonts(): Promise<void> {
    const font = `800 64px ${SignageGenerator.fontFamily()}`;
    try {
      await Promise.all([
        document.fonts.load(font, "नागपूर"),
        document.fonts.load(font, "NAGPUR"),
      ]);
    } catch {
      // Offline or blocked: the system font still gives readable signs.
    }
  }

  material(id: SignId): MeshLambertMaterial {
    let material = this.materials.get(id);
    if (!material) {
      const map = this.draw(SIGNS[id], signAspect(id));
      material = new MeshLambertMaterial({
        map,
        // Backlit just enough to read on the shaded side of the street.
        emissive: 0xffffff,
        emissiveMap: map,
        emissiveIntensity: 0.42,
      });
      this.materials.set(id, material);
    }
    return material;
  }

  dispose(): void {
    for (const material of this.materials.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.materials.clear();
  }

  private static fontFamily(): string {
    const loaded = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-mukta")
      .trim();
    const fallback = "'Nirmala UI', 'Noto Sans Devanagari', sans-serif";
    return loaded ? `${loaded}, ${fallback}` : fallback;
  }

  private draw(spec: SignSpec, aspect: number): CanvasTexture {
    const width = 768;
    const height = Math.round(width / aspect);
    const texture = createCanvasTexture(width, height, (ctx) => {
      ctx.fillStyle = spec.background;
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = spec.accent;
      if (spec.kind === "road") {
        ctx.lineWidth = 8;
        ctx.strokeRect(12, 12, width - 24, height - 24);
      } else {
        ctx.lineWidth = 10;
        ctx.strokeRect(5, 5, width - 10, height - 10);
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      const line = (text: string, y: number, size: number, color: string) => {
        const fits = width - 80;
        ctx.font = `800 ${size}px ${this.fontFamily}`;
        const measured = ctx.measureText(text).width;
        if (measured > fits)
          ctx.font = `800 ${Math.floor((size * fits) / measured)}px ${this.fontFamily}`;
        ctx.fillStyle = color;
        ctx.fillText(text, width / 2, y);
      };
      if (spec.marathi) {
        line(spec.marathi, height * 0.52, height * 0.42, spec.text);
        line(spec.english, height * 0.85, height * 0.27, spec.accent);
      } else {
        line(spec.english, height * 0.68, height * 0.52, spec.text);
      }
    });
    texture.anisotropy = this.anisotropy;
    return texture;
  }
}
