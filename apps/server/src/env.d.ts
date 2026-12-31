declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      CF_VERSION: WorkerVersionMetadata;
      APP_ORIGIN?: string;
      DEV_SIGN_IN?: string;
      GOOGLE_CLIENT_ID?: string;
      GOOGLE_CLIENT_SECRET?: string;
    }
  }
}

export type Env = Cloudflare.Env;
