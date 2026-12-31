declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      CF_VERSION: WorkerVersionMetadata;
      APP_ORIGIN?: string;
      DEV_SIGN_IN?: string;
    }
  }
}

export type Env = Cloudflare.Env;
