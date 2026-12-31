declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      CF_VERSION: WorkerVersionMetadata;
    }
  }
}

export type Env = Cloudflare.Env;
