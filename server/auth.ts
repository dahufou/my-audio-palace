import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { writeAtomic } from "./files.ts";

const derive = promisify<string, Buffer, number, Buffer>(scrypt);

export const MIN_PASSWORD = 10;
const SESSION_DAYS = 30;
const COOKIE = "session";

interface Credentials {
  salt: string;
  hash: string;
  /** Signe les sessions. Renouvelée avec le mot de passe, ce qui déconnecte tous les appareils. */
  secret: string;
}

const fileIn = (dir: string) => join(dir, "auth.json");

export async function setPassword(dir: string, password: string) {
  if (password.length < MIN_PASSWORD)
    throw new Error(`Le mot de passe doit faire au moins ${MIN_PASSWORD} caractères.`);
  const salt = randomBytes(16);
  const credentials: Credentials = {
    salt: salt.toString("hex"),
    hash: (await derive(password, salt, 32)).toString("hex"),
    secret: randomBytes(32).toString("hex"),
  };
  await writeAtomic(fileIn(dir), JSON.stringify(credentials));
}

export async function loadAuth(dir: string) {
  const { salt, hash, secret } = JSON.parse(await readFile(fileIn(dir), "utf8")) as Credentials;
  const sign = (expiry: string) => createHmac("sha256", secret).update(expiry).digest("hex");
  const cookie = (value: string, maxAge: number) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;

  return {
    async checkPassword(password: string) {
      return timingSafeEqual(await derive(password, Buffer.from(salt, "hex"), 32), Buffer.from(hash, "hex"));
    },
    sessionCookie() {
      const seconds = SESSION_DAYS * 24 * 3600;
      const expiry = String(Date.now() + seconds * 1000);
      return cookie(`${expiry}.${sign(expiry)}`, seconds);
    },
    clearCookie: () => cookie("", 0),
    isLoggedIn(header: string | undefined) {
      const token = header
        ?.split(";")
        .map((c) => c.trim())
        .find((c) => c.startsWith(`${COOKIE}=`))
        ?.slice(COOKIE.length + 1);
      const match = /^(\d+)\.([0-9a-f]{64})$/.exec(token ?? "");
      if (!match) return false;
      return timingSafeEqual(Buffer.from(sign(match[1]!)), Buffer.from(match[2]!)) && Number(match[1]) > Date.now();
    },
  };
}
