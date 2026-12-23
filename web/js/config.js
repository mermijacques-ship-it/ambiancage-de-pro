/**
 * User configuration for "Ambiançage de pro".
 *
 * Pronos work 100% locally out of the box (zero account needed for Stouf).
 * To enable optional real-time sync between Stouf & Jacques' Android phones:
 * 1. Create a free Supabase project and run `supabase_schema.sql` in SQL Editor.
 * 2. Paste your Project URL and Publishable/Anon key below.
 * 3. Commit & deploy — Stouf still has zero steps to do!
 */
export const APP_CONFIG = {
  appName: "Ambiançage de pro",
  defaultPlayers: [
    { id: "stouf", label: "Stouf" },
    { id: "jacques", label: "Jacques" },
  ],
  supabase: {
    url: "https://ihiqklwgpogzmqpzofam.supabase.co",
    anonKey: "sb_publishable_i22965e0suDhUvL4xrBwFQ_nGP7CMx-",
    leagueCode: "stouf-jacques-2027",
  },
  defaultGitHubPagesHint: "https://mermijacques-ship-it.github.io/ambiancage-de-pro/",
};
