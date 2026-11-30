// Private file links: a token is "<id>.<expiry>.<signature>". It stops working after a while, so it is never stored.
// Renew() makes a fresh token from an old one, but only for a genuine token that is not older than RENEW_DAYS.
import { createHmac, timingSafeEqual } from "node:crypto";

const LIFETIME_SECONDS = 15 * 60;
const RENEW_DAYS = 30;

export function createSigner(secret) {
  const mac = (text) => createHmac("sha256", secret).update(text).digest("base64url");

  const sign = (fileId, lifetime = LIFETIME_SECONDS) => {
    const body = `${fileId}.${Math.floor(Date.now() / 1000) + lifetime}`;
    return `${body}.${mac(body)}`;
  };

  // The parts of a token whose signature is right, or null.
  const read = (token) => {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    const [id, expiry, signature] = parts;
    const wanted = Buffer.from(mac(`${id}.${expiry}`)), got = Buffer.from(signature);
    if (wanted.length !== got.length || !timingSafeEqual(wanted, got)) return null;
    return { id, expiry: Number(expiry) };
  };

  return {
    sign,
    link: (fileId) => `/files/preview?token=${encodeURIComponent(sign(fileId))}`,
    // The file id of a token that is genuine and not expired, or null.
    verify(token) {
      const parsed = read(token);
      return parsed && parsed.expiry > Date.now() / 1000 ? parsed.id : null;
    },
    // The file id of a genuine token, also when it expired, if it is not older than RENEW_DAYS. Used when the text is saved.
    verifyOrRenew(token) {
      const parsed = read(token);
      if (!parsed) return null;
      const age = Date.now() / 1000 - parsed.expiry;
      return age < RENEW_DAYS * 86400 ? parsed.id : null;
    }
  };
}
