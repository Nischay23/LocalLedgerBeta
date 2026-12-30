import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { allow, credentials, Denied, digest, hashPassword, lockAccount } from "./auth";

const code = z.string().regex(/^[a-f0-9]{64}$/i);

// Offline administrator workflow. The runtime has no grants on Recovery.
export async function recovery(
  admin: PrismaClient,
  mode: "issue" | "redeem",
  input: {
    username?: string | undefined;
    code?: string | undefined;
    password?: string | undefined;
  },
) {
  const username = credentials.shape.username.parse(input.username);
  const proof = digest(code.parse(input.code));
  if (mode === "redeem") await allow("recovery:" + digest(username), 6, admin);
  const passwordHash =
    mode === "redeem" ? await hashPassword(credentials.shape.password.parse(input.password)) : null;
  await admin.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { username } });
    if (user.passwordHash === "locked") throw new Denied();
    await lockAccount(tx, user.id);
    const userId = user.id;
    if (!passwordHash) {
      const data = { digest: proof, expiresAt: new Date(Date.now() + 15 * 60 * 1000) };
      await tx.recovery.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    } else {
      const result = await tx.recovery.deleteMany({
        where: { userId, digest: proof, expiresAt: { gt: new Date() } },
      });
      if (result.count !== 1) throw new Denied();
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await tx.attempt.deleteMany({
        where: { bucket: { in: [digest(username), "recovery:" + digest(username)] } },
      });
    }
    await tx.session.deleteMany({ where: { userId } });
  });
}
