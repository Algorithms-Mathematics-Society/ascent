import { PLATES } from "@/content/roundTwoResults";
import type { RoundTwoIndividualResponse } from "./roundTwoIndividual";

export type ShareCardFonts = { display: string; sans: string; mono: string };

const W = 1200, H = 627;
const NAVY = "#14283a", NAVY_DEEP = "#0d1c2a", GOLD = "#c9a24b", GOLD_SOFT = "#e7d3a4", MUTED = "#a9bcc6", WHITE = "#ffffff";
const ORDINAL = ["", "1st", "2nd", "3rd", "4th", "5th", "6th"];

export function roundTwoCardFilename(rank: number): string {
  return `ascent-2026-round-2-rank-${rank}.png`;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** The Ascent mark from public/ascent-logo.svg, redrawn as paths so the export needs no SVG decode. */
function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const s = size / 390;
  const line = (points: number[][], width: number) => {
    ctx.beginPath();
    points.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * s, y + py * s) : ctx.moveTo(x + px * s, y + py * s)));
    ctx.lineWidth = width * s; ctx.stroke();
  };
  ctx.save();
  ctx.strokeStyle = WHITE; ctx.lineCap = "round"; ctx.lineJoin = "round";
  line([[48.7, 343.5], [158.3, 343.5], [158.3, 258.2]], 20.7);
  line([[158.3, 258.2], [225.9, 258.2], [225.9, 205.2]], 12.8);
  line([[225.9, 205.2], [267.9, 205.2], [267.9, 172.9]], 7.9);
  line([[267.9, 172.9], [293.5, 172.9], [293.5, 152.9]], 4.9);
  ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(x + 334.9 * s, y + 120.6 * s, 12.2 * s, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Imported only on download. Drawing happens on the participant's device. */
export async function createRoundTwoShareCard({ result }: RoundTwoIndividualResponse, fonts: ShareCardFonts): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W * 2; canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn’t create the image.");
  ctx.scale(2, 2);
  await document.fonts?.ready;

  const team = result.teamStanding;
  const plate = team && PLATES[team.team] ? await loadImage(PLATES[team.team].src) : null;

  // Ground: deep navy, a gold glow behind the rank, faint stairs climbing to the right.
  const ground = ctx.createLinearGradient(0, 0, W, H);
  ground.addColorStop(0, NAVY); ground.addColorStop(1, NAVY_DEEP);
  ctx.fillStyle = ground; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(960, 300, 0, 960, 300, 520);
  glow.addColorStop(0, "rgba(201,162,75,0.22)"); glow.addColorStop(1, "rgba(201,162,75,0)");
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,255,255,0.045)"; ctx.lineWidth = 2; ctx.beginPath();
  let sx = 560, sy = 600;
  ctx.moveTo(sx, sy);
  for (let i = 0; i < 7; i++) { sx += 92; ctx.lineTo(sx, sy); sy -= 64; ctx.lineTo(sx, sy); }
  ctx.stroke();
  ctx.strokeStyle = "rgba(231,211,164,0.35)"; ctx.lineWidth = 1; ctx.strokeRect(22.5, 22.5, W - 45, H - 45);

  const text = (value: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = "left", spacing = 0) => {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align;
    ctx.letterSpacing = `${spacing}px`;
    ctx.fillText(value, x, y);
    ctx.letterSpacing = "0px";
  };
  const fit = (value: string, weight: number, start: number, family: string, max: number) => {
    let size = start;
    ctx.font = `${weight} ${size}px ${family}`;
    while (ctx.measureText(value).width > max && size > 12) { size--; ctx.font = `${weight} ${size}px ${family}`; }
    return `${weight} ${size}px ${family}`;
  };

  // Masthead.
  drawLogo(ctx, 52, 44, 70);
  text("Ascent", 130, 92, `600 34px ${fonts.display}`, WHITE);
  text("2026 · C++ COMPETITION", 132, 116, `600 12px ${fonts.mono}`, MUTED, "left", 2.4);
  text("ROUND 02 · SEMIFINAL", W - 62, 92, `600 13px ${fonts.mono}`, GOLD_SOFT, "right", 2.6);
  text("6 DECEMBER 2026", W - 62, 116, `500 12px ${fonts.mono}`, MUTED, "right", 2.4);
  ctx.strokeStyle = "rgba(255,255,255,0.14)"; ctx.beginPath(); ctx.moveTo(62, 146); ctx.lineTo(W - 62, 146); ctx.stroke();

  // Story, left.
  const finalist = result.finalist;
  text(finalist ? "THROUGH TO THE FINALS" : "ROUND 2 · INDIVIDUAL RESULT", 64, 210, `600 15px ${fonts.mono}`, GOLD, "left", 3);
  const lines = finalist ? ["Into the", "finals."] : ["The ascent,", "measured."];
  text(lines[0], 60, 292, `600 76px ${fonts.display}`, WHITE);
  text(lines[1], 60, 368, `600 76px ${fonts.display}`, WHITE);
  ctx.fillStyle = GOLD; ctx.fillRect(64, 392, 54, 3);
  ctx.font = fit(result.username, 600, 24, fonts.mono, 560);
  ctx.fillStyle = GOLD_SOFT; ctx.textAlign = "left"; ctx.fillText(result.username, 64, 436);

  // Team, when the team is one of the six ranked.
  if (team) {
    const y = 466;
    ctx.fillStyle = "rgba(255,255,255,0.06)"; ctx.strokeStyle = "rgba(231,211,164,0.4)";
    ctx.beginPath(); ctx.roundRect(64, y, 470, 74, 10); ctx.fill(); ctx.stroke();
    let tx = 82;
    if (plate) {
      const h = 54, w = Math.min(84, (plate.width / plate.height) * h);
      ctx.save(); ctx.beginPath(); ctx.roundRect(78, y + 10, w, h, 6); ctx.clip();
      ctx.drawImage(plate, 78, y + 10, w, h); ctx.restore();
      tx = 78 + w + 16;
    }
    text(`TEAM RANK · ${ORDINAL[team.rank]} OF THE ROUND`, tx, y + 28, `600 11px ${fonts.mono}`, GOLD, "left", 2);
    text(`#${team.rank}  ${team.team}`, tx, y + 58, `600 28px ${fonts.display}`, WHITE);
  } else {
    text(finalist ? "See you at the finals on 20 December." : "Ascent 2026 · Round 2 semifinal.", 64, 482, `400 21px ${fonts.sans}`, MUTED);
  }

  // Rank, right.
  const cx = 960;
  ctx.strokeStyle = "rgba(231,211,164,0.55)"; ctx.lineWidth = 1.5; ctx.fillStyle = "rgba(13,28,42,0.55)";
  ctx.beginPath(); ctx.roundRect(cx - 160, 186, 320, 330, [160, 160, 18, 18]); ctx.fill(); ctx.stroke();
  text("INDIVIDUAL RANK", cx, 282, `600 14px ${fonts.mono}`, GOLD_SOFT, "center", 3);
  const rank = String(result.rank);
  ctx.font = `600 132px ${fonts.display}`;
  const rankWidth = ctx.measureText(rank).width;
  text("#", cx - rankWidth / 2 - 6, 408, `600 52px ${fonts.display}`, GOLD, "right");
  text(rank, cx, 418, `600 132px ${fonts.display}`, WHITE, "center");
  text(finalist ? "THROUGH TO THE FINALS" : "ROUND 2 STANDINGS", cx, 466, `600 13px ${fonts.mono}`, finalist ? GOLD : MUTED, "center", 2.6);

  // Footer.
  ctx.strokeStyle = "rgba(255,255,255,0.14)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(62, 552); ctx.lineTo(W - 62, 552); ctx.stroke();
  text("ALGORITHMS & MATHEMATICS SOCIETY", 64, 584, `600 12px ${fonts.mono}`, MUTED, "left", 2.4);
  text("ascent.amshq.in/results/round-2", W - 62, 585, `500 16px ${fonts.sans}`, GOLD_SOFT, "right");

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("Couldn’t save the image."))), "image/png"));
}
