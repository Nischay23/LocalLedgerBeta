// No key or DB socket. Only forward encrypted bytes to the internal web network.
import { connect, createServer } from "node:net";
if (process.argv[2] === "probe") {
  const { connect: handshake } = await import("node:tls");
  // Check the forwarding path up to the TLS challenge. Verify pins and MFA separately.
  const socket = handshake(
    {
      port: 18443,
      host: "127.0.0.1",
      servername: "localhost",
      minVersion: "TLSv1.3",
      ca: Buffer.from(process.env.HOME_CA, "base64"),
    },
    () => {
      socket.destroy();
    },
  );
  socket.setTimeout(3000, () => process.exit(1));
  socket.on("error", () => process.exit(1));
} else {
  const server = createServer((client) => {
    const upstream = connect(18443, "web");
    const close = () => {
      client.destroy();
      upstream.destroy();
    };
    client.setTimeout(90000, close).on("close", close).on("error", close);
    upstream.on("close", close).on("error", close);
    client.pipe(upstream).pipe(client);
  });
  server.maxConnections = 128;
  server.listen(18443, "0.0.0.0");
  process.once("SIGTERM", () => server.close());
}
