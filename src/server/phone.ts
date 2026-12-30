import { createHash, randomInt } from "node:crypto";
import { z } from "zod";
import { istDate } from "@/lib/dates";
import { parseAlert } from "@/modules/finance/journal";
import { allow, Denied, withinWorkspace } from "./auth";
import { open, seal, type Envelope } from "./crypto";

const receiver = z.union([
  z.strictObject({ op: z.literal("phoneStart") }),
  z.strictObject({ op: z.literal("phoneCheck") }),
  z.strictObject({ op: z.literal("phoneCancel") }),
]);
const delivery = z.strictObject({
  op: z.literal("phoneSend"),
  code: z.string().regex(/^\d{10}$/),
  direction: z.enum(["expense", "income"]),
  amount: z.string().regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/),
  date: z.iso.date(),
  merchant: z
    .string()
    .regex(/^[A-Za-z][A-Za-z .&'-]{0,49}$/)
    .refine(
      (s) =>
        !/otp|pin|passw|passcode|cvv|cvc|login|log in|token|secret|auth|verif|code|one.time|upi|access|approve|request|declin|revers|fail|pending|refund|transfer|mandate|limit|block/i.test(
          s,
        ),
    ),
});
export const phoneCommand = z.union([receiver, delivery]);
type Delivery = z.infer<typeof delivery>;
type Slot = {
  workspace: string;
  session: string;
  until: number;
  attempts: number;
  code: string;
  pending?: Envelope;
};
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

// A single process holds one encrypted, expiring draft per enrolled phone.
// No stored session token, device bearer grant, raw notification or automatic write.
export class PhoneInbox {
  private slots = new Map<string, Slot>();
  cancel(device: string, token: string) {
    if (this.slots.get(device)?.session === digest(token)) this.slots.delete(device);
  }
  start(device: string, token: string, workspace: string, expires: number) {
    const code = String(randomInt(10_000_000_000)).padStart(10, "0");
    const until = Math.min(Date.now() + 120000, expires);
    const slot: Slot = {
      workspace,
      session: digest(token),
      until,
      attempts: 0,
      code: digest(code),
    };
    this.slots.set(device, slot);
    setTimeout(() => {
      if (this.slots.get(device) === slot) this.slots.delete(device);
    }, 120000).unref();
    return { code, until };
  }
  deliver(device: string, input: Delivery) {
    const slot = this.slots.get(device);
    if (!slot || slot.until <= Date.now() || slot.pending) return false;
    if (slot.code !== digest(input.code)) {
      if (++slot.attempts >= 3) this.slots.delete(device);
      return false;
    }
    const parsed = parseAlert(
      "INR " +
        input.amount +
        (input.direction === "expense" ? " debited at " : " credited by ") +
        input.merchant +
        " on " +
        input.date,
    );
    if (!parsed || input.date < "2000-01-01" || input.date > istDate(new Date().toISOString()))
      return false;
    slot.pending = seal(parsed, [slot.workspace, device, slot.session, "phone"]);
    return true;
  }
  take(device: string, token: string, workspace: string) {
    const slot = this.slots.get(device);
    if (
      !slot ||
      slot.until <= Date.now() ||
      slot.session !== digest(token) ||
      slot.workspace !== workspace
    )
      return { expired: true };
    if (!slot.pending) return { waiting: true };
    this.slots.delete(device);
    return {
      candidate: open<NonNullable<ReturnType<typeof parseAlert>>>(slot.pending, [
        workspace,
        device,
        slot.session,
        "phone",
      ]),
    };
  }
}
export const inbox = new PhoneInbox();
export async function phoneReview(
  device: string,
  current: string | undefined,
  data: z.infer<typeof phoneCommand>,
) {
  if (data.op === "phoneSend") {
    if (current || !inbox.deliver(device, data)) throw new Denied();
    return { received: true };
  }
  if (!current) throw new Denied();
  return withinWorkspace(current, async (tx, id, expires) => {
    await allow("phone:" + id, 30, tx);
    if (data.op === "phoneStart") {
      const source = await tx.sourceRecord.findUniqueOrThrow({ where: { workspaceId: id } });
      if (open<{ datasetId: string }>(source.snapshot, [id, "source"]).datasetId !== "personal")
        throw new Denied();
      return inbox.start(device, current, id, expires);
    }
    if (data.op === "phoneCancel") {
      inbox.cancel(device, current);
      return { cancelled: true };
    }
    return inbox.take(device, current, id);
  });
}
