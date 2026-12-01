/*
 * The few things a grown-up can change about the app, kept in localStorage so
 * they survive a reload. Nothing here is a story: losing it costs a click.
 */

const STORAGE_KEY = "storymaker_settings";

/** The games the waiting letter can play. */
export const WAITING_GAMES = [
  {
    id: "letter",
    label: "Find the letter",
    description: "A letter appears. Find it on the keyboard.",
  },
  {
    id: "picture",
    label: "First letter of the picture",
    description:
      "A picture appears — a dog, a cat, an apple. Type the letter its name starts with.",
  },
  {
    id: "last",
    label: "Last letter of the picture",
    description:
      "A picture appears — a cat, a drum, a bus — and a caterpillar underneath spells its name, all but the last letter. Type the letter that fills it in. Every name ends on a letter you can hear: no silent E, no dough.",
  },
  {
    id: "count",
    label: "Next number",
    description:
      "A caterpillar counts along — 5, 10, 15, 20 — and stops. Type the number that comes next. It can start anywhere from 0 to 70, and counts by one of the steps ticked below.",
  },
];

/** Every step the next-number game can count by. */
export const COUNT_STEPS = [2, 3, 4, 5, 6, 7, 8, 9, 10];

/** The ticked steps, in order, with anything that is not a step dropped. */
function cleanCountSteps(steps) {
  if (!Array.isArray(steps)) return null;
  const clean = COUNT_STEPS.filter((n) => steps.includes(n));
  return clean.length ? clean : null;
}

export const DEFAULT_SETTINGS = Object.freeze({
  waitingGame: "letter",
  // What the next-number game may count by.
  countSteps: Object.freeze([2, 3, 5, 10]),
  // P reads in Gemini's voice (fetched with the API key) rather than the
  // browser's own.
  geminiVoice: true,
});

function isWaitingGame(id) {
  return WAITING_GAMES.some((g) => g.id === id);
}

/** Whatever was saved, on top of the defaults, with anything unknown dropped. */
export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const saved = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      waitingGame: isWaitingGame(saved?.waitingGame)
        ? saved.waitingGame
        : DEFAULT_SETTINGS.waitingGame,
      countSteps:
        cleanCountSteps(saved?.countSteps) ?? DEFAULT_SETTINGS.countSteps,
      geminiVoice:
        typeof saved?.geminiVoice === "boolean"
          ? saved.geminiVoice
          : DEFAULT_SETTINGS.geminiVoice,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* localStorage unavailable – the setting still holds until reload */
  }
}

/** Forget the settings, for a computer the family is leaving. */
export function clearSettings() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* localStorage unavailable */
  }
}
