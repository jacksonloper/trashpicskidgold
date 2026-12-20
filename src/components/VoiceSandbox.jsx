import { useCallback, useEffect, useRef, useState } from "react";
import { generateSpeech, SPEECH_VOICES } from "../gemini";
import { playTake, stopReading, wakeAudio } from "../useReadAloud";
import { wavBlob } from "../wav";

/**
 * Directions to start from. Each is a whole direction, written the way the
 * story's own is — a lead-in that the words follow — so one that sounds right
 * can be carried straight over to the story.
 */
const VIBES = [
  {
    name: "Storytime",
    emoji: "📖",
    direction:
      "Read this aloud warmly, at a natural pace, like a grown-up reading a picture book to a seven-year-old:",
  },
  {
    name: "Bedtime",
    emoji: "🌙",
    direction:
      "Read this very softly and slowly, almost a whisper, like the last story before sleep. Long, gentle pauses between sentences:",
  },
  {
    name: "Pirate",
    emoji: "🏴‍☠️",
    direction:
      "Read this as a jolly old pirate captain: gravelly, booming, rolling every R, delighted with every word:",
  },
  {
    name: "Spooky",
    emoji: "👻",
    direction:
      "Read this like a campfire ghost story told to small children: hushed and suspenseful, slow, but friendly underneath — never actually frightening:",
  },
  {
    name: "Announcer",
    emoji: "📣",
    direction:
      "Read this like an excited sports announcer calling the final seconds of a game: fast, loud, breathless, building to a shout:",
  },
  {
    name: "Tiny mouse",
    emoji: "🐭",
    direction:
      "Read this as a very small, very shy mouse: high, quick and squeaky, a little out of breath:",
  },
  {
    name: "Robot",
    emoji: "🤖",
    direction:
      "Read this as a friendly robot: flat and even, one careful word at a time, with a small pause between phrases:",
  },
  {
    name: "Grand",
    emoji: "👑",
    direction:
      "Read this like the narrator of an epic adventure film: deep, slow and grand, as if every sentence mattered enormously:",
  },
  {
    name: "Giggly",
    emoji: "🤭",
    direction:
      "Read this as someone trying very hard not to laugh and not quite managing: bright, bouncy, bubbling over:",
  },
];

/** Something to say when there is nothing of the story's to hand. */
const SAMPLE_SCRIPTS = [
  "Once upon a time, at the very top of a very tall hill, there lived a small dragon who was afraid of his own sneezes.",
  "\"Who ate the last pancake?\" asked Grandma. Nobody said a word. The dog looked at the ceiling.",
  "The rocket counted down. Five. Four. Three. Two. One. And then, with a tremendous WHOOSH, nothing happened at all.",
  "Deep in the forest, where the mushrooms glow at night, a hedgehog was planning the biggest birthday party the woods had ever seen.",
  "It was the muddiest puddle in the whole wide world, and it was right there, and she was wearing her brand new shoes.",
];

const SCRIPT_LIMIT = 2000;

function pickOther(list, current) {
  const others = list.filter((x) => x !== current);
  return others[Math.floor(Math.random() * others.length)] ?? current;
}

/**
 * A place to try voices out: pick one of Gemini's voices, give it a
 * direction, type some words, and hear them.
 *
 * It asks Gemini through the same call the pages are read with, so what is
 * heard here is what a page would sound like with that voice and direction.
 * Nothing made here is kept: the takes are not the story's readings, and the
 * last one stays only as long as the box is open — long enough to hear it
 * again or download it. **Use for this story** carries the voice and the
 * direction over to the story's voice acting.
 */
export default function VoiceSandbox({
  apiKey,
  acting,
  pageText,
  storyTitle,
  onUse,
  onClose,
}) {
  const [voice, setVoice] = useState(acting.voice);
  const [direction, setDirection] = useState(acting.direction);
  const [script, setScript] = useState(
    () => (pageText || SAMPLE_SCRIPTS[0]).slice(0, SCRIPT_LIMIT)
  );
  const [status, setStatus] = useState("idle"); // idle | making | playing
  const [take, setTake] = useState(null); // { voice, direction, script, reading }
  const [error, setError] = useState(null);
  const [used, setUsed] = useState(false);
  const askedRef = useRef(0); // the latest request; older answers are dropped
  const closeRef = useRef(null);

  const stop = useCallback(() => {
    askedRef.current += 1;
    stopReading();
    setStatus("idle");
  }, []);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      // Closing the box takes its voice with it.
      askedRef.current += 1;
      stopReading();
    };
  }, [onClose]);

  const words = script.trim();
  const hasKey = !!apiKey?.trim();
  // The take on hand is for exactly what is on screen: play it again for free.
  const takeIsCurrent =
    !!take &&
    take.voice === voice &&
    take.direction === direction &&
    take.script === words;

  const play = useCallback(async () => {
    setError(null);
    // Inside the click, so the sound may play when it lands seconds later.
    if (!wakeAudio()) {
      setError("This browser can't play the audio Gemini sends back.");
      return;
    }
    stopReading();
    const mine = (askedRef.current += 1);
    const start = (reading) => {
      setStatus("playing");
      playTake(reading, () => {
        if (askedRef.current === mine) setStatus("idle");
      });
    };
    if (takeIsCurrent) {
      start(take.reading);
      return;
    }
    setStatus("making");
    try {
      const reading = await generateSpeech(apiKey, words, { voice, direction });
      if (askedRef.current !== mine) return;
      setTake({ voice, direction, script: words, reading });
      start(reading);
    } catch (e) {
      if (askedRef.current !== mine) return;
      setStatus("idle");
      setError(e?.message || "Gemini couldn't make that.");
    }
  }, [apiKey, direction, take, takeIsCurrent, voice, words]);

  const download = useCallback(() => {
    if (!take) return;
    const url = URL.createObjectURL(wavBlob(take.reading));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${take.voice.toLowerCase()}-take.wav`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [take]);

  const change = (setter) => (value) => {
    setter(value);
    setUsed(false);
  };
  const changeVoice = change(setVoice);
  const changeDirection = change(setDirection);

  const matchesStory =
    voice === acting.voice && direction === acting.direction;

  return (
    <div className="plan-modal-overlay" onClick={onClose}>
      <div
        className="plan-modal voice-sandbox"
        role="dialog"
        aria-modal="true"
        aria-labelledby="voice-sandbox-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="voice-sandbox-title">🎛️ Voice Sandbox</h3>
        <p className="section-description">
          Try a voice before giving it a story. Pick a voice, say how it
          should read, type some words and press Play — Gemini reads them
          exactly as it would read a page. Nothing here is kept, and each new
          take uses your API key.
        </p>

        <div className="voice-sandbox-head">
          <span className="plan-label" id="voice-sandbox-voices">
            Voice
          </span>
          <button
            type="button"
            className="btn-tiny"
            onClick={() =>
              changeVoice(
                pickOther(
                  SPEECH_VOICES.map((v) => v.name),
                  voice
                )
              )
            }
          >
            🎲 Surprise me
          </button>
        </div>
        <div
          className="voice-sandbox-grid"
          role="group"
          aria-labelledby="voice-sandbox-voices"
        >
          {SPEECH_VOICES.map((v) => (
            <button
              key={v.name}
              type="button"
              className={"voice-chip" + (v.name === voice ? " is-on" : "")}
              aria-pressed={v.name === voice}
              onClick={() => changeVoice(v.name)}
            >
              <strong>{v.name}</strong>
              <small>{v.feel}</small>
            </button>
          ))}
        </div>

        <div className="voice-sandbox-head">
          <span className="plan-label" id="voice-sandbox-vibes">
            Vibe
          </span>
        </div>
        <div
          className="voice-sandbox-vibes"
          role="group"
          aria-labelledby="voice-sandbox-vibes"
        >
          {VIBES.map((vibe) => (
            <button
              key={vibe.name}
              type="button"
              className={
                "vibe-chip" + (vibe.direction === direction ? " is-on" : "")
              }
              aria-pressed={vibe.direction === direction}
              onClick={() => changeDirection(vibe.direction)}
            >
              {vibe.emoji} {vibe.name}
            </button>
          ))}
        </div>
        <label className="voice-acting-row">
          <span className="plan-label">Direction</span>
          <textarea
            className="markdown-input style-input"
            rows={3}
            value={direction}
            onChange={(e) => changeDirection(e.target.value)}
            placeholder="How should it be read? Who is listening, the pace, the mood…"
          />
        </label>

        <div className="voice-sandbox-head">
          <label className="plan-label" htmlFor="voice-sandbox-script">
            Script
          </label>
          <span className="voice-sandbox-head-actions">
            {pageText && (
              <button
                type="button"
                className="btn-tiny"
                onClick={() => setScript(pageText.slice(0, SCRIPT_LIMIT))}
                disabled={script === pageText.slice(0, SCRIPT_LIMIT)}
                title="Put the words of the page that is open into the script"
              >
                📄 This page&apos;s words
              </button>
            )}
            <button
              type="button"
              className="btn-tiny"
              onClick={() => setScript(pickOther(SAMPLE_SCRIPTS, script))}
            >
              🎲 Sample
            </button>
          </span>
        </div>
        <textarea
          id="voice-sandbox-script"
          className="markdown-input style-input"
          rows={4}
          maxLength={SCRIPT_LIMIT}
          value={script}
          onChange={(e) => setScript(e.target.value)}
          placeholder="The words to say."
        />
        <p className="voice-sandbox-count">
          {script.length} / {SCRIPT_LIMIT}
        </p>

        {!hasKey && (
          <p className="confirm-note">
            Add your Gemini API key first — the sandbox has nothing to ask
            without it.
          </p>
        )}
        {error && (
          <p className="voice-sandbox-error" role="alert">
            {error}
          </p>
        )}
        <p className="voice-sandbox-status" aria-live="polite">
          {status === "making"
            ? "Gemini is reading it — a few seconds…"
            : used
              ? `“${storyTitle || "This story"}” now reads in ${voice}'s voice with this direction.`
              : takeIsCurrent && status === "idle"
                ? "This take is ready: Play replays it without asking again."
                : ""}
        </p>

        <div className="plan-modal-buttons">
          {status === "idle" ? (
            <button
              type="button"
              className="btn-primary"
              onClick={play}
              disabled={!hasKey || !words}
            >
              ▶ {takeIsCurrent ? "Play again" : "Play"}
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={stop}>
              ⏹ {status === "making" ? "Cancel" : "Stop"}
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            onClick={download}
            disabled={!take}
            title={
              take
                ? `Save the last take (${take.voice}) as a WAV file`
                : "Play something first"
            }
          >
            ⬇ Download
          </button>
          {onUse && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                onUse({ voice, direction });
                setUsed(true);
              }}
              disabled={matchesStory}
              title={
                matchesStory
                  ? "The story already uses this voice and direction"
                  : "Make this voice and direction the story's voice acting"
              }
            >
              ✓ Use for this story
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            ref={closeRef}
            onClick={onClose}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
