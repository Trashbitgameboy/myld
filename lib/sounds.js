/**
 * Myld – Synthetisierte Web-Audio-Benachrichtigungstöne
 * Abgestimmt auf die 4 Skins (Klassisch, Schwebend, Zettel, Fokus) + 2 universelle Varianten.
 */

export const SOUND_CATALOG = [
  {
    id: "klassisch",
    name: "Klassisch – Terminal-Klick",
    hint: "Passt zu: Klassisch",
    desc: "Trockener, präziser Doppel-Impuls."
  },
  {
    id: "schwebend",
    name: "Schwebend – Glasklang",
    hint: "Passt zu: Schwebend",
    desc: "Luftiger, klarer Zweiklang."
  },
  {
    id: "zettel",
    name: "Zettel – Warme Marimba",
    hint: "Passt zu: Zettel",
    desc: "Organischer, runder Holzton."
  },
  {
    id: "fokus",
    name: "Fokus – Zen-Glocke",
    hint: "Passt zu: Fokus",
    desc: "Ruhiger, samtiger Einzelton."
  },
  {
    id: "kristall",
    name: "Kristall – Heller Dreiklang",
    hint: "Universal (etwas deutlicher)",
    desc: "Freundlicher, klarer 3-Ton-Akkord."
  },
  {
    id: "tropfen",
    name: "Tropfen – Minimal-Plopp",
    hint: "Universal (sehr dezent)",
    desc: "Ultra-kurzer, weicher Wassertropfen-Ton."
  }
];

const VALID_SOUND_IDS = new Set(SOUND_CATALOG.map((s) => s.id));

export function resolveSoundId(soundMode = "auto", activeSkin = "klassisch") {
  if (!soundMode || soundMode === "off") return null;
  if (soundMode === "auto") {
    return VALID_SOUND_IDS.has(activeSkin) ? activeSkin : "klassisch";
  }
  return VALID_SOUND_IDS.has(soundMode) ? soundMode : "klassisch";
}

let sharedAudioCtx = null;

function getAudioContext() {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

function playTone(ctx, master, { freq, endFreq = null, type = "sine", start = 0, dur = 0.2, gain = 0.4, attack = 0.008 }) {
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  }

  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(gain, t0 + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  osc.connect(env);
  env.connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

export async function playNotificationSound(soundId, volume = 0.65) {
  if (!soundId || !VALID_SOUND_IDS.has(soundId)) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      return;
    }
  }

  const master = ctx.createGain();
  master.gain.setValueAtTime(Math.max(0.05, Math.min(1, Number(volume) || 0.65)), ctx.currentTime);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(4200, ctx.currentTime);
  master.connect(filter);
  filter.connect(ctx.destination);

  if (soundId === "klassisch") {
    playTone(ctx, master, { freq: 740, endFreq: 720, type: "triangle", start: 0, dur: 0.065, gain: 0.32, attack: 0.004 });
    playTone(ctx, master, { freq: 1108.73, type: "sine", start: 0.075, dur: 0.14, gain: 0.28, attack: 0.005 });
  } else if (soundId === "schwebend") {
    playTone(ctx, master, { freq: 659.25, type: "sine", start: 0, dur: 0.42, gain: 0.3, attack: 0.014 });
    playTone(ctx, master, { freq: 1318.5, type: "sine", start: 0, dur: 0.24, gain: 0.09, attack: 0.012 });
    playTone(ctx, master, { freq: 987.77, type: "sine", start: 0.11, dur: 0.48, gain: 0.26, attack: 0.016 });
  } else if (soundId === "zettel") {
    playTone(ctx, master, { freq: 587.33, type: "triangle", start: 0, dur: 0.19, gain: 0.36, attack: 0.006 });
    playTone(ctx, master, { freq: 293.66, type: "sine", start: 0, dur: 0.16, gain: 0.16, attack: 0.006 });
    playTone(ctx, master, { freq: 783.99, type: "triangle", start: 0.105, dur: 0.26, gain: 0.32, attack: 0.006 });
  } else if (soundId === "fokus") {
    playTone(ctx, master, { freq: 440, type: "sine", start: 0, dur: 0.65, gain: 0.32, attack: 0.018 });
    playTone(ctx, master, { freq: 880, type: "sine", start: 0.01, dur: 0.36, gain: 0.08, attack: 0.02 });
  } else if (soundId === "kristall") {
    playTone(ctx, master, { freq: 523.25, type: "sine", start: 0, dur: 0.24, gain: 0.26, attack: 0.008 });
    playTone(ctx, master, { freq: 659.25, type: "sine", start: 0.085, dur: 0.28, gain: 0.26, attack: 0.008 });
    playTone(ctx, master, { freq: 783.99, type: "sine", start: 0.17, dur: 0.42, gain: 0.28, attack: 0.01 });
  } else if (soundId === "tropfen") {
    playTone(ctx, master, { freq: 420, endFreq: 860, type: "sine", start: 0, dur: 0.11, gain: 0.36, attack: 0.005 });
  }
}
