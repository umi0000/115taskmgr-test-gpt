/// <reference types="@cloudflare/vitest-plugin/types" />

declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    TEST_MIGRATIONS: D1Migration[];
    ASSETS: Fetcher;
    KEYCLOAK_ISSUER: string;
    KEYCLOAK_CLIENT_ID: string;
    KEYCLOAK_CLIENT_SECRET: string;
    PUBLIC_ORIGIN: string;
    SESSION_SECRET: string;
  }
}
