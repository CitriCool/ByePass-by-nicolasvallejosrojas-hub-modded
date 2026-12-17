// Arma web/.well-known/assetlinks.json para la app Android (TWA) de byepass.cl.
// Uso: node scripts/assetlinks.mjs HUELLA [HUELLA ...] [--guardar]
//   HUELLA: SHA-256 del certificado, como 14:6D:E9:... (32 pares). Va la de tu llave y, si la app está en
//   Google Play con firma de apps, también la de Google (Play Console > Integridad de la app > Firma de apps).
//   Sin --guardar solo lo muestra; con --guardar lo escribe en web/.well-known/assetlinks.json.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const guardar = args.includes("--guardar");
const huellas = args.filter(a => a !== "--guardar").map(h => h.trim().toUpperCase());

if (!huellas.length){
  console.error("Falta la huella. Uso: node scripts/assetlinks.mjs 14:6D:E9:... [--guardar]");
  process.exit(1);
}
const mala = huellas.find(h => !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(h));
if (mala){
  console.error(`«${mala}» no parece una huella SHA-256 (32 pares hexadecimales separados por «:»).`);
  process.exit(1);
}

const { packageId } = JSON.parse(readFileSync(join(raiz, "android", "twa-manifest.json"), "utf8"));
const json = JSON.stringify([{
  relation: ["delegate_permission/common.handle_all_urls"],
  target: { namespace: "android_app", package_name: packageId, sha256_cert_fingerprints: [...new Set(huellas)] }
}], null, 2) + "\n";

if (guardar){
  const destino = join(raiz, "web", ".well-known", "assetlinks.json");
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, json);
  console.log(`Guardado en ${destino}`);
} else process.stdout.write(json);
