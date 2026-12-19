import {
  CHECKIN_ROLE_LABEL,
  type CheckinPerson,
} from "@/lib/finalistCheckin";
import type { TicketEvent } from "@/lib/tickets/pdf";

/**
 * The message a ticket travels in. Short on purpose: the ticket is the
 * attachment, and everything that matters is printed on it. The body exists to
 * say what the attachment is and what to do with it.
 */
export function ticketEmail(
  person: Pick<CheckinPerson, "id" | "name" | "role">,
  event: TicketEvent,
) {
  const role = CHECKIN_ROLE_LABEL[person.role];
  const first = person.name.trim().split(/\s+/)[0] || person.name;
  const where = event.venue ? `${event.venue}, ` : "";
  const when = event.time ? `${event.date}, ${event.time}` : event.date;
  const subject = `Your ticket · ${event.title}`;

  const text = `Hi ${first},

Your ticket for ${event.title} is attached, as a PDF.

    NAME     ${person.name}
    ADMITS   ${role}
    TICKET   No. ${person.id}
    WHEN     ${when}
${event.venue ? `    WHERE    ${event.venue}\n` : ""}
Bring it on your phone or printed - either scans. We read the QR code at the
door, which checks you in and hands you your goodies in one go, so please have
it open before you reach the front of the queue.

The ticket admits the named person only. Bring a photo ID as well.

See you there,
Team AMS
Algorithms & Mathematics Society
`;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background-color:#EDF1F2;color:#0D1822;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#EDF1F2;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:620px;background-color:#FFFFFF;font-family:Georgia,'Times New Roman',serif;">

<tr><td style="padding:28px 28px 24px;background-color:#14283A;border-bottom:3px solid #A9822F;">
<p style="margin:0 0 8px;color:#FFFFFF;font-size:28px;line-height:34px;font-weight:bold;">ASCENT &#8217;26</p>
<p style="margin:0;color:#EDF1F2;font-size:13px;line-height:20px;">The Final &#183; ${escape(event.date)}</p>
</td></tr>

<tr><td style="padding:28px 28px 8px;">
<p style="margin:0 0 10px;color:#536474;font-size:12px;line-height:18px;font-weight:bold;letter-spacing:1px;">YOUR TICKET IS ATTACHED</p>
<h1 style="margin:0 0 20px;color:#14283A;font-size:25px;line-height:33px;">See you on ${escape(event.date.replace(/^\w+ /, "").replace(/ \d{4}$/, ""))}.</h1>
<p style="margin:0 0 14px;font-size:16px;line-height:25px;">Hi ${escape(first)},</p>
<p style="margin:0 0 18px;font-size:16px;line-height:25px;">Your ticket for <strong>${escape(event.title)}</strong> is attached to this email as a PDF.</p>
</td></tr>

<tr><td style="padding:0 28px 8px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#EDF1F2;border-left:3px solid #A9822F;">
<tr><td style="padding:18px 20px;">
${row("NAME", person.name)}
${row("ADMITS", role)}
${row("TICKET", `No. ${person.id}`)}
${row("WHEN", when)}
${event.venue ? row("WHERE", event.venue, true) : ""}
</td></tr></table>
</td></tr>

<tr><td style="padding:20px 28px 28px;">
<p style="margin:0 0 16px;font-size:16px;line-height:25px;">Bring it on your phone or printed &#8212; either scans. We read the QR code at the door, which checks you in and hands you your goodies in one go, so please have it open before you reach the front of the queue.</p>
<p style="margin:0 0 20px;font-size:15px;line-height:24px;color:#536474;">The ticket admits the named person only. Bring a photo ID as well.</p>
<p style="margin:0;font-size:15px;line-height:24px;">See you there,<br><strong>Team AMS</strong><br><span style="color:#536474;font-size:13px;">Algorithms &amp; Mathematics Society</span></p>
</td></tr>

<tr><td style="padding:18px 28px;background-color:#0D1822;color:#EDF1F2;font-size:12px;line-height:20px;">
<p style="margin:0;">${escape(where)}${escape(event.date)} &#183; <a href="mailto:team@amshq.in" style="color:#EDF1F2;text-decoration:underline;">team@amshq.in</a></p>
</td></tr>

</table></td></tr></table></body></html>`;

  return { subject, text, html };
}

function escape(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function row(label: string, value: string, last = false) {
  return `<p style="margin:0 0 4px;color:#536474;font-size:11px;line-height:16px;font-weight:bold;letter-spacing:1px;">${escape(label)}</p>
<p style="margin:0 0 ${last ? 0 : 14}px;color:#14283A;font-size:16px;line-height:22px;font-weight:bold;">${escape(value)}</p>`;
}
