import { MeshLambertMaterial, PlaneGeometry } from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";

interface SignSpec {
  marathi: string;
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
  samvidhan: road("संविधान चौक", "SAMVIDHAN SQUARE"),
  deekshabhoomi: road("दीक्षाभूमी", "DEEKSHABHOOMI"),
  dharampeth: road("धरमपेठ", "DHARAMPETH WHC ROAD"),
  civilLines: road("सिव्हिल लाईन्स", "CIVIL LINES"),
  rbi: {
    ...road("भारतीय रिझर्व्ह बँक चौक", "RBI CHOWK"),
    background: "#7a1f1b",
  },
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
  halkeChal: {
    marathi: "हल्के चाल बे!",
    english: "HALKE CHAL BE",
    background: "#ffc81a",
    text: "#161310",
    accent: "#a3180f",
    kind: "road",
  },
  kaBe: {
    marathi: "का बे, हॉर्न कमी वाजव",
    english: "KA BE, KAM HORN BAJA",
    background: "#ffc81a",
    text: "#161310",
    accent: "#a3180f",
    kind: "road",
  },
  gali: {
    marathi: "गल्ली शॉर्टकट",
    english: "SIRF SCOOTER, BHAU",
    background: "#17407f",
    text: "#ffffff",
    accent: "#ffd83d",
    kind: "road",
  },
  pce: road("हिंगणा रोड", "PCE HINGNA ROAD →"),
  cafe: shop("कॅफे धरमपेठ", "CAFE DHARAMPETH", "#3b2417", "#ffe9c7", "#f2b45a"),
  boutique: shop("रेशीम बुटीक", "RESHIM BOUTIQUE", "#f3e6da", "#7b2146", "#a8743a"),
  iceCream: shop("मलई कुल्फी", "MALAI KULFI", "#ffd9e3", "#a11d4e", "#2f6f73"),
  bakery: shop("ताजी बेकरी", "FRESH BAKERY", "#22423c", "#fff1d6", "#f2c14e"),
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

/** Boards for the boutique stretch of Dharampeth. */
export const CAFE_SIGNS: readonly SignId[] = [
  "cafe",
  "boutique",
  "iceCream",
  "books",
  "bakery",
  "jewellers",
];

/** Width divided by height of every board. */
export const SIGN_ASPECT = 3;

const IDS = Object.keys(SIGNS) as SignId[];
const COLUMNS = 4;
const ROWS = Math.ceil(IDS.length / COLUMNS);
const CELL = { width: 640, height: 224 };
/** Keeps neighbouring boards from bleeding in at small mip levels. */
const GUTTER = 8;
const BOARD = {
  width: CELL.width - GUTTER * 2,
  height: (CELL.width - GUTTER * 2) / SIGN_ASPECT,
};

/**
 * Paints every bilingual board once, side by side on a single canvas, so that
 * all the signs in the city share one material.
 */
export class SignageGenerator {
  readonly material: MeshLambertMaterial;
  private readonly fontFamily = SignageGenerator.fontFamily();

  constructor(anisotropy: number) {
    const map = createCanvasTexture(
      CELL.width * COLUMNS,
      CELL.height * ROWS,
      (ctx) =>
        IDS.forEach((id, i) => {
          ctx.save();
          ctx.translate(
            (i % COLUMNS) * CELL.width,
            Math.floor(i / COLUMNS) * CELL.height,
          );
          ctx.fillStyle = SIGNS[id].background;
          ctx.fillRect(0, 0, CELL.width, CELL.height);
          ctx.translate(GUTTER, (CELL.height - BOARD.height) / 2);
          this.draw(ctx, SIGNS[id]);
          ctx.restore();
        }),
    );
    map.anisotropy = anisotropy;
    this.material = new MeshLambertMaterial({
      map,
      // Backlit just enough to read on the shaded side of the street.
      emissive: 0xffffff,
      emissiveMap: map,
      emissiveIntensity: 0.42,
    });
  }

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

  /** Flat board showing one sign, facing +Z. */
  board(id: SignId, width: number): PlaneGeometry {
    const geometry = new PlaneGeometry(width, width / SIGN_ASPECT);
    const index = IDS.indexOf(id);
    const left = (index % COLUMNS) * CELL.width + GUTTER;
    const top =
      Math.floor(index / COLUMNS) * CELL.height +
      (CELL.height - BOARD.height) / 2;
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++)
      uv.setXY(
        i,
        (left + uv.getX(i) * BOARD.width) / (CELL.width * COLUMNS),
        1 - (top + (1 - uv.getY(i)) * BOARD.height) / (CELL.height * ROWS),
      );
    return geometry;
  }

  dispose(): void {
    this.material.map?.dispose();
    this.material.dispose();
  }

  private static fontFamily(): string {
    const loaded = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-mukta")
      .trim();
    const fallback = "'Nirmala UI', 'Noto Sans Devanagari', sans-serif";
    return loaded ? `${loaded}, ${fallback}` : fallback;
  }

  private draw(ctx: CanvasRenderingContext2D, spec: SignSpec): void {
    const { width, height } = BOARD;
    ctx.strokeStyle = spec.accent;
    const inset = spec.kind === "road" ? 11 : 5;
    ctx.lineWidth = spec.kind === "road" ? 7 : 9;
    ctx.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    const line = (text: string, y: number, size: number, color: string) => {
      const room = width - 64;
      ctx.font = `800 ${size}px ${this.fontFamily}`;
      const measured = ctx.measureText(text).width;
      if (measured > room)
        ctx.font = `800 ${Math.floor((size * room) / measured)}px ${this.fontFamily}`;
      ctx.fillStyle = color;
      ctx.fillText(text, width / 2, y);
    };
    line(spec.marathi, height * 0.52, height * 0.42, spec.text);
    line(spec.english, height * 0.85, height * 0.27, spec.accent);
  }
}
