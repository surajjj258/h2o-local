// H2O.local configuration.
//
// Everything in this file is PUBLIC (it is served to every visitor).
// The Supabase *publishable* key is designed to be public: Row Level Security
// only lets it SELECT readings. Never put the Wi-Fi password, the ESP32
// x-device-key, the ntfy topic or the database password here.

export const CONFIG = {
  supabaseUrl: 'https://mbiynikzvllqwxblnrcq.supabase.co',
  supabaseKey: 'sb_publishable_p-3rckc55lmaX-ZJB2HfIw_rfPNj4Fw',

  timeZone: 'Asia/Kolkata',

  tank: {
    capacityL: 1000,
    emptyCm: 114, // probe-to-water distance at 0 %
    fullCm: 15,   // probe-to-water distance at 100 %
  },

  // Display only (the ESP32 sends the real alerts via ntfy).
  thresholds: {
    lowPct: 25,        // below this = "Low"
    almostFullPct: 80, // at or above this = "Almost full"
  },

  live: {
    refreshSec: 30,    // auto-refresh while the app is open
    staleAfterMin: 5,  // newest reading older than this = "No recent data"
  },

  // "Filling now": level rose >= minRisePct within the last windowMin minutes
  // AND is still rising compared with the reading ~1 minute earlier.
  filling: {
    windowMin: 3,
    minRisePct: 3,
  },

  usage: {
    noiseDropPct: 2, // drops smaller than this are ignored as sensor noise
  },

  fills: {
    minRisePct: 10, // a fill is a sustained rise of at least this much
  },
};
