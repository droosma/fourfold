declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      GAME_ROOM: DurableObjectNamespace<import('./room.js').GameRoom>;
      MATCHMAKER: DurableObjectNamespace<import('./matchmaker.js').Matchmaker>;
      CF_VERSION: WorkerVersionMetadata;
      APP_ORIGIN?: string;
      DEV_SIGN_IN?: string;
      GOOGLE_CLIENT_ID?: string;
      GOOGLE_CLIENT_SECRET?: string;
      VAPID_PUBLIC_KEY?: string;
      VAPID_PRIVATE_KEY?: string;
    }
  }
}

export type Env = Cloudflare.Env;
