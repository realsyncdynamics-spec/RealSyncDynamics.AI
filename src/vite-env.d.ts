/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  /** Beta-Testphase: `off` beendet Beta-Banner und Checkout-Umleitung (src/config/beta.ts). */
  readonly VITE_BETA_PHASE?: string;
  readonly VITE_SITEOS_AI_IMAGE?: string;
  /** 3D-Bühne im Builder einfügbar (`on`), siehe src/config/siteosScene3d.ts. */
  readonly VITE_SITEOS_SCENE3D?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_SUPABASE_ANON_JWT?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_AUTH_GOOGLE_ENABLED?: string;
  readonly VITE_AUTH_AZURE_ENABLED?: string;
  readonly VITE_AUTH_LINKEDIN_ENABLED?: string;
  readonly VITE_AUTH_GITHUB_ENABLED?: string;
  /** 'true' schaltet Governance AI (/app/assistant) ein. Standard: aus. */
  readonly VITE_GOVERNANCE_AI_ENABLED?: string;
  /**
   * 'on' schaltet die serverseitige Freigabebindung des SYNC Agent ein
   * (Migration 20261207150000_sync_action_approvals). Erst setzen, wenn die
   * Migration angewendet ist. Standard: aus (Prüfung nur im Browser).
   */
  readonly VITE_SYNC_ACTION_SERVER_BINDING?: string;
  /**
   * 'true' zeigt die Spracheingabe im SYNC-Eingabefeld (Web Speech API).
   * Chrome schickt das Audio zur Erkennung an Google: erst nach
   * Datenschutzhinweis und VIO-Prüfung setzen. Standard: aus.
   */
  readonly VITE_SYNC_VOICE_INPUT?: string;
  /**
   * Reserviert für einen späteren ElevenLabs-Browser-Adapter.
   * Dieser Stand lädt kein SDK und keinen Key. Standard: nicht gesetzt.
   */
  readonly VITE_ELEVENLABS_BROWSER_ENABLED?: string;
  readonly VITE_META_PIXEL_ID?: string;
  readonly VITE_TIKTOK_PIXEL_ID?: string;
  readonly VITE_GA4_MEASUREMENT_ID?: string;
  readonly VITE_GOOGLE_ADS_ID?: string;
  readonly VITE_GOOGLE_ADS_LABEL_LEAD?: string;
  readonly VITE_GOOGLE_ADS_LABEL_TRIAL?: string;
  readonly VITE_GOOGLE_ADS_LABEL_PURCHASE?: string;
  readonly VITE_LINKEDIN_PARTNER_ID?: string;
  readonly VITE_LINKEDIN_CONVERSION_LEAD?: string;
  readonly VITE_LINKEDIN_CONVERSION_TRIAL?: string;
  readonly VITE_LINKEDIN_CONVERSION_PURCHASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
