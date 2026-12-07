import type { CSSProperties } from "react";
import { faviconUrl } from "../lib/url";

// Landing-page decoration: app-icon tiles that glide in from beyond the screen edges to their spots
// around the hero, then float. Purely visual (aria-hidden); hidden on narrow screens.
//
// x/y: resting place in % of the layer, kept in the side margins so the hero stays clear.
// size: tile px. depth: "far" is small and soft, "near" is crisp, "edge" is big and blurred like a
// tile right in front of the camera.
type Tile = { host: string; src?: string; x: number; y: number; size: number; depth: "far" | "near" | "edge"; tilt: number };

// Google serves one "G" favicon for all its products, so Gmail and Drive use their product icons instead.
const GSTATIC = "https://ssl.gstatic.com/images/branding/product/2x";

const TILES: Tile[] = [
  // left margin
  { host: "notion.so", x: 5, y: 9, size: 88, depth: "edge", tilt: -14 },
  { host: "slack.com", x: 12, y: 24, size: 72, depth: "near", tilt: 10 },
  { host: "hubspot.com", x: 4, y: 41, size: 58, depth: "far", tilt: 12 },
  { host: "figma.com", x: 11.5, y: 57, size: 74, depth: "near", tilt: -5 },
  { host: "stripe.com", x: 4.5, y: 76, size: 92, depth: "edge", tilt: -8 },
  { host: "salesforce.com", x: 12, y: 92, size: 62, depth: "near", tilt: 38 },
  // right margin
  { host: "zoom.us", x: 95, y: 8, size: 66, depth: "near", tilt: 8 },
  { host: "gitlab.com", x: 87.5, y: 19, size: 50, depth: "far", tilt: -6 },
  { host: "gmail.com", src: `${GSTATIC}/gmail_2020q4_48dp.png`, x: 94, y: 35, size: 84, depth: "near", tilt: -4 },
  { host: "linear.app", x: 88, y: 51, size: 54, depth: "far", tilt: 16 },
  { host: "zendesk.com", x: 95.5, y: 64, size: 70, depth: "near", tilt: 14 },
  { host: "drive.google.com", src: `${GSTATIC}/drive_2020q4_48dp.png`, x: 88.5, y: 80, size: 84, depth: "near", tilt: -16 },
  { host: "dropbox.com", x: 97, y: 97, size: 96, depth: "edge", tilt: 12 },
];

export function FloatingLogos() {
  return (
    <div className="floaters" aria-hidden="true">
      {TILES.map((t, i) => {
        // Start well outside the layer, on the line from the centre through the tile's spot.
        const dx = t.x - 50;
        const dy = t.y - 50;
        const len = Math.hypot(dx, dy) || 1;
        const style = {
          left: `${t.x}%`,
          top: `${t.y}%`,
          "--size": `${t.size}px`,
          "--tilt": `${t.tilt}deg`,
          "--from-x": `${(dx / len) * 70}vw`,
          "--from-y": `${(dy / len) * 70}vh`,
          "--delay": `${120 + i * 70}ms`,
          "--float-delay": `${-(i * 0.9).toFixed(1)}s`,
          "--float-dur": `${6 + (i % 4)}s`,
        } as CSSProperties;
        return (
          <span key={t.host} className="floater" data-depth={t.depth} style={style}>
            <span className="floater__tile">
              <img src={t.src ?? faviconUrl(t.host, 128)} alt="" loading="lazy" decoding="async" />
            </span>
          </span>
        );
      })}
    </div>
  );
}
