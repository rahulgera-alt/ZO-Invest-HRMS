import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: "test",
      STORAGE_DRIVER: "local",
      JWT_ADMIN_SECRET: "test-admin-jwt-secret-must-be-32-chars-minimum",
      JWT_ALUM_SECRET: "test-oauth-jwt-secret-must-be-32-chars-minimum",
      DOCUMENT_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      TOTP_ENCRYPTION_KEY: "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
      COSEC_SYNC_SECRET: "test-cosec-sync-secret-at-least-24-chars",
      PUBLIC_BASE_URL: "http://127.0.0.1:4000",
    },
  },
});
