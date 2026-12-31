import { rateLimit } from "express-rate-limit";

export const tokenLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { succeeded: false, message: "Too many token requests. Try again later.", errors: ["Too many requests"] },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { succeeded: false, message: "Too many authentication attempts. Try again later.", errors: ["Too many requests"] },
});

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { succeeded: false, message: "Rate limit exceeded.", errors: ["Rate limit exceeded."] },
});
