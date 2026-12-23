import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const format = "scrypt-v1";

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return [format, salt.toString("hex"), key.toString("hex")].join("$");
}

export async function verifyPassword(password: string, encoded?: string) {
  const [version, salt, key] = (encoded ?? "").split("$");
  const valid = version === format && /^[0-9a-f]{32}$/.test(salt) && /^[0-9a-f]{128}$/.test(key);
  // Also derive a key for unknown accounts so missing users take comparable time.
  const actual = await derive(password, valid ? Buffer.from(salt, "hex") : Buffer.alloc(16));
  return valid && timingSafeEqual(actual, Buffer.from(key, "hex"));
}
