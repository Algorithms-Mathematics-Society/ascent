/**
 * Draws a finals ticket as a one-page landscape PDF.
 *
 * Everything is drawn, not laid out by a renderer: there is no HTML, no
 * headless browser and no screenshot step, so a ticket built on a laptop and
 * one built in CI are byte-comparable apart from the document id.
 *
 * The page is A4 width by exactly one third of A4 height, so three tickets
 * stack onto one sheet with no margin arithmetic and two straight cuts. The
 * proportion is also simply what a ticket looks like: filling A5 landscape left
 * a third of the card empty, which reads as a mistake rather than as space.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, LineCapStyle, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import { CHECKIN_ROLE_LABEL, type CheckinRole } from "@/lib/finalistCheckin";

/** The Ascent tokens from globals.css, as PDF colours. */
const INK = rgb(13 / 255, 24 / 255, 34 / 255); // #0D1822 midnight
const NAVY = rgb(20 / 255, 40 / 255, 58 / 255); // #14283A glacier
const GOLD = rgb(169 / 255, 130 / 255, 47 / 255); // #A9822F
const ICE = rgb(237 / 255, 241 / 255, 242 / 255); // #EDF1F2
const MUTED = rgb(82 / 255, 99 / 255, 115 / 255); // #526373
const BORDER = rgb(204 / 255, 215 / 255, 219 / 255); // #CCD7DB
const WHITE = rgb(1, 1, 1);

const PAGE = { width: 595.28, height: 280.63 }; // A4 width, a third of its height
const BAND = 84; // navy masthead depth
const STUB = 168; // width of the tear-off stub
const PAD = 32;

const FONT_DIR = path.join(process.cwd(), "src", "lib", "tickets", "fonts");

export type TicketPerson = {
  id: string;
  name: string;
  role: CheckinRole;
  /** The signed code from `signTicket`, drawn as both QR and text. */
  code: string;
};

export type TicketEvent = {
  title: string;
  /** Already formatted for a reader, e.g. "Sunday 20 December 2026". */
  date: string;
  /** e.g. "11:30 - 13:30 IST", or null when the day is not split into a slot. */
  time: string | null;
  venue: string | null;
};

type Fonts = { regular: PDFFont; semibold: PDFFont };

/**
 * The logo, taken from public/ascent-logo.svg: an ascending stair of four
 * strokes that thin as they climb, and a gold dot at the summit. Redrawn here
 * rather than embedded, because pdf-lib cannot place an SVG and rasterising it
 * would soften the strokes at print resolution.
 */
const LOGO_STAIRS = [
  { from: [48.718, 343.462], corner: [158.333, 343.462], to: [158.333, 258.205], w: 20.7051 },
  { from: [158.333, 258.205], corner: [225.929, 258.205], to: [225.929, 205.224], w: 12.7885 },
  { from: [225.93, 205.224], corner: [267.949, 205.224], to: [267.949, 172.949], w: 7.91667 },
  { from: [267.949, 172.949], corner: [293.526, 172.949], to: [293.526, 152.853], w: 4.87179 },
] as const;
const LOGO_DOT = { at: [334.936, 120.577], r: 12.1795 } as const;
const LOGO_BOX = { minX: 48.718, maxY: 343.462, width: 298.4, height: 235.1 } as const;

function drawLogo(page: PDFPage, x: number, y: number, height: number) {
  const s = height / LOGO_BOX.height;
  const px = (vx: number) => x + (vx - LOGO_BOX.minX) * s;
  const py = (vy: number) => y + (LOGO_BOX.maxY - vy) * s;
  for (const stair of LOGO_STAIRS) {
    const options = {
      thickness: stair.w * s,
      color: WHITE,
      lineCap: LineCapStyle.Round,
    };
    page.drawLine({
      start: { x: px(stair.from[0]), y: py(stair.from[1]) },
      end: { x: px(stair.corner[0]), y: py(stair.corner[1]) },
      ...options,
    });
    page.drawLine({
      start: { x: px(stair.corner[0]), y: py(stair.corner[1]) },
      end: { x: px(stair.to[0]), y: py(stair.to[1]) },
      ...options,
    });
  }
  page.drawCircle({
    x: px(LOGO_DOT.at[0]),
    y: py(LOGO_DOT.at[1]),
    size: LOGO_DOT.r * s,
    color: GOLD,
  });
  return LOGO_BOX.width * s;
}

/** Letterspaced small caps, the one typographic flourish the brand uses. */
function drawTracked(
  page: PDFPage,
  text: string,
  options: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb>; tracking?: number },
) {
  const tracking = options.tracking ?? 1.6;
  let x = options.x;
  for (const character of text.toUpperCase()) {
    page.drawText(character, { x, y: options.y, size: options.size, font: options.font, color: options.color });
    x += options.font.widthOfTextAtSize(character, options.size) + tracking;
  }
  return x - options.x - tracking;
}

function trackedWidth(text: string, font: PDFFont, size: number, tracking = 1.6) {
  const glyphs = [...text.toUpperCase()];
  return (
    glyphs.reduce((total, character) => total + font.widthOfTextAtSize(character, size), 0) +
    tracking * Math.max(glyphs.length - 1, 0)
  );
}

/** Largest size at or below `start` that still fits, so long names never clip. */
function fitSize(text: string, font: PDFFont, width: number, start: number, min: number) {
  let size = start;
  while (size > min && font.widthOfTextAtSize(text, size) > width) size -= 0.5;
  return size;
}

async function loadFonts(document: PDFDocument): Promise<Fonts> {
  document.registerFontkit(fontkit);
  const [regular, semibold] = await Promise.all([
    readFile(path.join(FONT_DIR, "EBGaramond-Regular.ttf")),
    readFile(path.join(FONT_DIR, "EBGaramond-SemiBold.ttf")),
  ]);
  return {
    regular: await document.embedFont(regular, { subset: true }),
    semibold: await document.embedFont(semibold, { subset: true }),
  };
}

async function qrImage(document: PDFDocument, code: string) {
  // Level M: the printed grid survives a crease or a thumb over one corner.
  // margin 0 because the stub already supplies the quiet zone in white space.
  const png = await QRCode.toBuffer(code, {
    errorCorrectionLevel: "M",
    margin: 0,
    scale: 12,
    color: { dark: "#0D1822ff", light: "#FFFFFFff" },
  });
  return document.embedPng(png);
}

function drawDetail(
  page: PDFPage,
  fonts: Fonts,
  label: string,
  value: string,
  x: number,
  y: number,
  width: number,
) {
  drawTracked(page, label, { x, y, size: 7.5, font: fonts.semibold, color: MUTED, tracking: 1.3 });
  const size = fitSize(value, fonts.regular, width, 13, 9);
  page.drawText(value, { x, y: y - 17, size, font: fonts.regular, color: INK });
}

export async function renderTicket(person: TicketPerson, event: TicketEvent): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.setTitle(`${event.title} - ticket ${person.id}`);
  document.setAuthor("Algorithms & Mathematics Society");
  document.setSubject(`${CHECKIN_ROLE_LABEL[person.role]} ticket`);
  document.setProducer("AMS Ascent");
  document.setCreator("AMS Ascent");

  const fonts = await loadFonts(document);
  const page = document.addPage([PAGE.width, PAGE.height]);
  const { width, height } = PAGE;
  const stubX = width - STUB;

  // Card edge, so the ticket's boundary is visible printed on white paper.
  page.drawRectangle({
    x: 0.5,
    y: 0.5,
    width: width - 1,
    height: height - 1,
    borderColor: BORDER,
    borderWidth: 1,
  });

  // Stub, tinted so the tear-off reads as a separate piece.
  page.drawRectangle({ x: stubX, y: 1, width: STUB - 1, height: height - 2, color: ICE });

  // Masthead.
  page.drawRectangle({ x: 1, y: height - BAND, width: width - 2, height: BAND - 1, color: NAVY });
  page.drawRectangle({ x: 1, y: height - BAND - 3, width: width - 2, height: 3, color: GOLD });

  const logoWidth = drawLogo(page, PAD, height - BAND + 25, 38);
  const titleX = PAD + logoWidth + 18;
  page.drawText("Ascent '26", {
    x: titleX,
    y: height - BAND + 38,
    size: 26,
    font: fonts.semibold,
    color: WHITE,
  });
  drawTracked(page, "The Final", {
    x: titleX + 2,
    y: height - BAND + 21,
    size: 8,
    font: fonts.semibold,
    color: ICE,
    tracking: 3.4,
  });
  const society = "Algorithms & Mathematics Society";
  page.drawText(society, {
    x: width - PAD - fonts.regular.widthOfTextAtSize(society, 9),
    y: height - BAND + 23,
    size: 9,
    font: fonts.regular,
    color: ICE,
  });
  const admit = "Admit one";
  page.drawText(admit, {
    x: width - PAD - fonts.semibold.widthOfTextAtSize(admit, 14),
    y: height - BAND + 40,
    size: 14,
    font: fonts.semibold,
    color: WHITE,
  });

  // ---- Left: who this admits -------------------------------------------
  const bodyTop = height - BAND - 3;
  const bodyWidth = stubX - PAD * 2;

  drawTracked(page, "This ticket admits", {
    x: PAD,
    y: bodyTop - 24,
    size: 8,
    font: fonts.semibold,
    color: GOLD,
    tracking: 2.2,
  });

  const nameSize = fitSize(person.name, fonts.semibold, bodyWidth, 28, 13);
  page.drawText(person.name, {
    x: PAD,
    y: bodyTop - 56,
    size: nameSize,
    font: fonts.semibold,
    color: INK,
  });

  // Role badge: a filled navy chip, the one solid shape in the body.
  const role = CHECKIN_ROLE_LABEL[person.role];
  const roleWidth = trackedWidth(role, fonts.semibold, 9, 1.8);
  page.drawRectangle({
    x: PAD,
    y: bodyTop - 86,
    width: roleWidth + 22,
    height: 22,
    color: NAVY,
  });
  drawTracked(page, role, {
    x: PAD + 12,
    y: bodyTop - 80,
    size: 9,
    font: fonts.semibold,
    color: WHITE,
    tracking: 1.8,
  });

  // Details, in two columns so a missing venue leaves no hole.
  const details: { label: string; value: string }[] = [
    { label: "Date", value: event.date },
    ...(event.time ? [{ label: "Time", value: event.time }] : []),
    ...(event.venue ? [{ label: "Venue", value: event.venue }] : []),
  ];
  const columns = 2;
  const columnWidth = (bodyWidth - 24) / columns;
  details.forEach((detail, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    drawDetail(
      page,
      fonts,
      detail.label,
      detail.value,
      PAD + column * (columnWidth + 24),
      bodyTop - 124 - row * 42,
      columnWidth,
    );
  });

  const note =
    "Bring this ticket and a photo ID. It admits the named person only and is scanned once on arrival.";
  const noteSize = fitSize(note, fonts.regular, bodyWidth, 9.5, 7.5);
  page.drawLine({
    start: { x: PAD, y: 40 },
    end: { x: stubX - 22, y: 40 },
    thickness: 0.75,
    color: BORDER,
  });
  page.drawText(note, { x: PAD, y: 22, size: noteSize, font: fonts.regular, color: MUTED });

  // ---- Right: the stub --------------------------------------------------
  // Perforation, with a notch punched at each end as a real ticket has.
  page.drawLine({
    start: { x: stubX, y: 8 },
    end: { x: stubX, y: height - BAND - 3 },
    thickness: 1,
    color: BORDER,
    dashArray: [3, 3],
  });
  for (const y of [height - BAND - 3, 0]) {
    page.drawCircle({ x: stubX, y, size: 4.5, color: WHITE });
  }

  const qr = await qrImage(document, person.code);
  const qrSize = 94;
  const qrX = stubX + (STUB - qrSize) / 2;
  const qrY = bodyTop - 30 - qrSize;
  // White plate behind the QR: the stub is tinted, and a QR needs a light
  // quiet zone of its own or a scanner hunts for the finder patterns.
  page.drawRectangle({
    x: qrX - 8,
    y: qrY - 8,
    width: qrSize + 16,
    height: qrSize + 16,
    color: WHITE,
  });
  page.drawImage(qr, { x: qrX, y: qrY, width: qrSize, height: qrSize });

  const scanAt = "Scan at the door";
  drawTracked(page, scanAt, {
    x: stubX + (STUB - trackedWidth(scanAt, fonts.semibold, 8, 2)) / 2,
    y: bodyTop - 19,
    size: 7.5,
    font: fonts.semibold,
    color: MUTED,
    tracking: 2,
  });

  // The code in words as well as in the grid: a torn or smudged QR can still
  // be typed in, and the number is how the sheet refers to this person.
  const codeFont = await document.embedFont("Courier-Bold");
  const codeSize = fitSize(person.code, codeFont, STUB - 22, 10, 6.5);
  page.drawText(person.code, {
    x: stubX + (STUB - codeFont.widthOfTextAtSize(person.code, codeSize)) / 2,
    y: qrY - 19,
    size: codeSize,
    font: codeFont,
    color: INK,
  });
  const number = `No. ${person.id}`;
  page.drawText(number, {
    x: stubX + (STUB - fonts.semibold.widthOfTextAtSize(number, 17)) / 2,
    y: qrY - 43,
    size: 17,
    font: fonts.semibold,
    color: INK,
  });

  return document.save();
}

/**
 * The finale as it is printed on every ticket. Kept here, beside the renderer,
 * so a preview and a real issue can never disagree about the date.
 * The venue is the one the check-in sheet already prints, so the ticket and the
 * sheet cannot drift apart.
 */
export const FINALS_EVENT: TicketEvent = {
  title: "Ascent '26 - The Final",
  date: "Sunday 20 December 2026",
  // No time on the ticket: people are in the hall for the day, and printing
  // the round's own 11:30-13:30 window invites someone to arrive at 11:29.
  time: null,
  venue: "Lecture Hall 3, IIT Bombay",
};
