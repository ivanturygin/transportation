import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const ACCENT = "#4C6280";

// Силуэт автомобиля в системе координат 64×64.
const carGlyph = (x, y, size, fill = "#ffffff", window = ACCENT) => `
  <g transform="translate(${x} ${y}) scale(${size / 64})">
    <path d="M8 40 L12 30 Q14 24 20 24 L28 24 L32 32 L44 32 Q50 32 52 38 L54 40 Q57 41 57 45 L57 46 Q57 49 54 49 L10 49 Q7 49 7 46 L7 44 Q7 41 8 40 Z" fill="${fill}"/>
    <path d="M19 27 L26 27 L29 33 L17 33 Z" fill="${window}"/>
    <path d="M31 27 L39 27 Q42 27 43 30 L45 33 L31 33 Z" fill="${window}"/>
    <circle cx="18" cy="49" r="6" fill="${fill}"/>
    <circle cx="18" cy="49" r="2.5" fill="${window}"/>
    <circle cx="46" cy="49" r="6" fill="${fill}"/>
    <circle cx="46" cy="49" r="2.5" fill="${window}"/>
  </g>`;

const svg = (width, height, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;

await mkdir("assets", { recursive: true });

// Full legacy icon: rounded accent square + white car
await sharp(
  Buffer.from(
    svg(
      1024,
      1024,
      `<rect width="1024" height="1024" rx="180" fill="${ACCENT}"/>${carGlyph(512 - 336, 512 - 336, 672)}`
    )
  )
)
  .png()
  .toFile("assets/icon-only.png");

// Adaptive foreground: transparent, glyph inside the safe zone
await sharp(
  Buffer.from(svg(1024, 1024, carGlyph(512 - 292, 512 - 292, 584)))
)
  .png()
  .toFile("assets/icon-foreground.png");

// Adaptive background
await sharp(
  Buffer.from(svg(1024, 1024, `<rect width="1024" height="1024" fill="${ACCENT}"/>`))
)
  .png()
  .toFile("assets/icon-background.png");

// Splash: accent background + centered car mark
await sharp(
  Buffer.from(
    svg(
      2732,
      2732,
      `<rect width="2732" height="2732" fill="${ACCENT}"/>
       <rect x="${1366 - 300}" y="${1366 - 300}" width="600" height="600" rx="120" fill="rgba(255,255,255,0.10)"/>
       ${carGlyph(1366 - 210, 1366 - 210, 420)}`
    )
  )
)
  .png()
  .toFile("assets/splash.png");

console.log("Generated assets: icon-only.png, icon-foreground.png, icon-background.png, splash.png");
