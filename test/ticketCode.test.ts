import { describe, expect, it } from "vitest";
import {
  TICKET_SIGNATURE_LENGTH,
  formatTicketCode,
  parseTicketCode,
} from "../src/lib/tickets/code";

const SIGNATURE = "K3M7QX2BRT";

describe("ticket codes", () => {
  it("reads a code off a ticket", () => {
    expect(parseTicketCode("A26-07-K3M7QX2BRT")).toEqual({ id: "07", signature: SIGNATURE });
    expect(formatTicketCode("07", SIGNATURE)).toBe("A26-07-K3M7QX2BRT");
    expect(SIGNATURE).toHaveLength(TICKET_SIGNATURE_LENGTH);
  });

  it("accepts a code typed by hand, however it was capitalised", () => {
    // The manual-entry field exists for a ticket whose QR will not read, and
    // a phone keyboard will happily offer lowercase and a trailing space.
    expect(parseTicketCode("  a26-07-k3m7qx2brt  ")).toEqual({ id: "07", signature: SIGNATURE });
  });

  it("refuses anything that is not one of our codes", () => {
    for (const value of [
      "",
      "A26-07",
      "A26-07-K3M9QX2BR", // a character short
      "A26-07-K3M7QX2BRTX", // a character long
      "A26-7-K3M7QX2BRT", // the number is always two digits
      "A26-07-K3M9QX2BR1", // 0, 1 and 8 are not in base32
      "B26-07-K3M7QX2BRT",
      "https://ascent.amshq.in/admin-finals",
      "A26-07-K3M7QX2BRT'; drop table",
      null,
      42,
      { id: "07" },
    ]) {
      expect(parseTicketCode(value)).toBeNull();
    }
  });

  it("refuses person 00, which no ticket is issued for", () => {
    // checkinId() numbers from 01, so a 00 is either a bug or someone probing.
    expect(parseTicketCode("A26-00-K3M7QX2BRT")).toBeNull();
  });

  it("does not try to read something far too long to be a code", () => {
    expect(parseTicketCode(`A26-07-${"K".repeat(5000)}`)).toBeNull();
  });
});
