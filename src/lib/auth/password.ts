import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions) =>
  new Promise<Buffer>((res, rej) => scryptCb(pw, salt, len, opts, (e, k) => (e ? rej(e) : res(k))));

const N = 16384, R = 8, P = 1, LEN = 64;

/** Stored as "scrypt$N$r$p$salt$hash". The password itself is never stored. */
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, LEN, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(pw: string, stored: string) {
  const [alg, n, r, p, s, h] = stored.split("$");
  if (alg !== "scrypt" || !s || !h) return false;
  const want = Buffer.from(h, "base64");
  const got = await scrypt(pw, Buffer.from(s, "base64"), want.length, { N: Number(n), r: Number(r), p: Number(p) });
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Checked when the email is unknown, so a wrong email takes as long as a wrong password. */
export const DUMMY_HASH = ["scrypt", N, R, P, Buffer.alloc(16).toString("base64"), Buffer.alloc(LEN).toString("base64")].join("$");

export const PASSWORD_RULE = "At least 8 characters, with a letter and a number.";
export const passwordOk = (pw: string) => pw.length >= 8 && pw.length <= 128 && /[a-z]/i.test(pw) && /\d/.test(pw);
