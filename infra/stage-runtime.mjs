// Package the locked JavaScript runtime for the disconnected Linux browser drill.
// pnpm's Windows junctions cannot be followed from a Linux bind mount.
import { cpSync, readdirSync, existsSync, readFileSync, realpathSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { precompress } from "./home/assets.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { buildSync } = require(
  require.resolve("esbuild", { paths: [dirname(require.resolve("tsx"))] }),
);
const dest = resolve("out/tls", process.argv[2]);
if (!/^[a-f0-9]{32}$/.test(process.argv[2])) throw Error("Expected an isolated scratch directory");
mkdirSync(dest);
buildSync({
  entryPoints: [
    "scripts/health.ts",
    "scripts/sync.ts",
    "scripts/archive.ts",
    "scripts/accounts.ts",
  ],
  outdir: dest,
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  define: { "import.meta.url": "jarvisModuleUrl" },
  banner: { js: "const jarvisModuleUrl=require('node:url').pathToFileURL(__filename).href;" },
});
function stage(name, base, into) {
  let root = base;
  while (!existsSync(join(root, "node_modules", name, "package.json"))) {
    if (dirname(root) === root) throw Error("Missing " + name);
    root = dirname(root);
  }
  const src = realpathSync(join(root, "node_modules", name));
  const manifest = JSON.parse(readFileSync(join(src, "package.json"), "utf8"));
  const top = join(dest, "node_modules", name);
  const version = (path) =>
    existsSync(join(path, "package.json")) &&
    JSON.parse(readFileSync(join(path, "package.json"), "utf8")).version;
  if (version(top) === manifest.version) return;
  const target = version(top) ? join(into, "node_modules", name) : top;
  if (version(target) === manifest.version) return;
  cpSync(src, target, {
    recursive: true,
    filter: (file) =>
      !file.endsWith(".map") && !file.endsWith(".d.ts") && file !== join(src, "node_modules"),
  });
  for (const dep of Object.keys(manifest.dependencies ?? {})) stage(dep, src, target);
}
for (const name of [
  "next",
  "react",
  "react-dom",
  "playwright-core",
  "pg",
  "@prisma/adapter-pg",
  "@prisma/client",
])
  stage(name, process.cwd(), dest);
for (const file of [
  "package.json",
  "infra/start.mjs",
  "infra/web-lock.mjs",
  "infra/smoke.mjs",
  "infra/edge.mjs",
  "infra/browser.mjs",
  "infra/certificates.mjs",
])
  cpSync(file, join(dest, file));
cpSync(".next", join(dest, ".next"), {
  recursive: true,
  filter: (f) =>
    !["cache", "dev", "diagnostics", "node_modules", "trace", "trace-build"].includes(
      f.split(/[\\/]/).at(-1),
    ),
});
cpSync("public", join(dest, "public"), { recursive: true });
precompress(join(dest, ".next"));
cpSync("infra/home", join(dest, "home"), { recursive: true });
for (const folder of ["", "@prisma"]) {
  for (const alias of readdirSync(join(".next/node_modules", folder))) {
    if (!/-[0-9a-f]{16}$/.test(alias)) continue;
    cpSync(
      join(dest, "node_modules", folder, alias.slice(0, -17)),
      join(dest, ".next/node_modules", folder, alias),
      { recursive: true },
    );
  }
}
