import { useCallback, useEffect, useRef, useState } from "react";
import WAITING_PICTURES, {
  LAST_LETTER_WAITING_PICTURES,
} from "../waitingPictures";

/*
 * Something to find while a picture is being made.
 *
 * A generation is half a minute or more of nothing happening, which is forever
 * to the kid who asked for the picture. So something floats in the middle of
 * the window and waits for a key:
 *
 * - "letter": a letter. Find it on the keyboard, it poofs, another takes its
 *   place.
 * - "picture": a picture — a dog, a cat, an apple. Type the letter its name
 *   starts with. D for the dog, C for the cat.
 * - "last": a picture again, but the answer is the letter its name ends
 *   with — G for the dog, T for the cat. A caterpillar under the picture
 *   spells the name out, head first, with its tail segment empty: D, O, and
 *   then what? Its pictures are a separate list, every name ending on a letter
 *   you can hear, and the empty segment is the only answer it takes. Three
 *   wrong guesses and that one's a miss: the answer fills itself in, no star,
 *   and the next picture comes along.
 * - "add", "minus" and "times": a sum — 7 + 8, 13 − 5, 3 × 4 — in which no
 *   number, the answer included, is bigger than 15.
 * - "percent": 25% of 12 — a whole percentage of a number up to 16 that
 *   comes out whole. In all four the answer is typed on the number keys into the boxes underneath, one
 *   box per digit, and it is checked the moment the last box fills. Three
 *   wrong answers and the sum shows its own answer before the next one.
 *
 * It deliberately does not cover the page. There is no panel, no dimmed
 * backdrop and no pointer events anywhere except the little ✕ (and the answer
 * buttons on a touch screen) — the story, the buttons and the picture as it
 * lands are all still there to be seen and used, and the grown-up's keyboard
 * stays theirs the moment they put the caret in a text box.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const COLORS = [
  "#e5397c",
  "#f2760c",
  "#e0a800",
  "#2fa84f",
  "#1f8fe0",
  "#8b5cf6",
];

/** How long a target takes to vanish, and how long until the next one. */
const POOF_MS = 420;
/** …but a right last letter or sum lingers, to show off its gold ring. */
const WON_MS = 800;
const SPARKS = 12;
/** Wrong guesses at a picture before its name is whispered. */
const HINT_AFTER = 2;
/** Wrong guesses at a last letter before it counts as a miss. */
const FAIL_AFTER = 3;
/** How long a missed answer stays up to be read before the next try. */
const FAIL_MS = 1600;
/** Letters to pick from on a touch screen, where there is no keyboard. */
const CHOICES = 3;
/** The biggest number in a sum, its answer included. */
const SUM_MAX = 15;

/** Where the gold ring twinkles: spots around its rim, each on its own beat. */
const RING_TWINKLES = Array.from({ length: 8 }, (unused, i) => {
  const angle = (Math.PI * 2 * i) / 8 - Math.PI / 2;
  const reach = i % 2 ? 58 : 52; // % of the ring: some on it, some just past
  return {
    left: `${50 + reach * Math.cos(angle)}%`,
    top: `${50 + reach * Math.sin(angle)}%`,
    animationDelay: `${120 + ((i * 3) % 8) * 45}ms`,
    fontSize: i % 2 ? "0.2em" : "0.28em",
  };
});

let nextId = 1;

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/** The burst a target goes out in. */
function drawSparks() {
  return Array.from({ length: SPARKS }, (unused, i) => {
    const angle = (Math.PI * 2 * i) / SPARKS + Math.random() * 0.5;
    const distance = 70 + Math.random() * 80;
    return {
      dx: `${Math.round(Math.cos(angle) * distance)}px`,
      dy: `${Math.round(Math.sin(angle) * distance)}px`,
      color: pick(COLORS),
    };
  });
}

/** A letter, and the one key that answers it. */
function drawLetter(previous) {
  let char = previous;
  while (char === previous) char = pick(ALPHABET);
  return { char, answers: [char], word: null, choices: null };
}

/**
 * A picture, the letters that answer it, and — for a touch screen — a few
 * letters to choose from, one of them right.
 *
 * @param answersOf  the letters a picture takes: every first letter its names
 *                   have, or the one letter the spelled-out name ends on
 */
function drawPicture(pictures, previous, answersOf) {
  let picture = null;
  while (!picture || picture.emoji === previous) picture = pick(pictures);
  const answers = answersOf(picture);
  const choices = [answers[0]];
  while (choices.length < CHOICES) {
    const decoy = pick(ALPHABET);
    if (!answers.includes(decoy) && !choices.includes(decoy)) {
      choices.push(decoy);
    }
  }
  choices.sort();
  return { char: picture.emoji, answers, word: picture.word, choices };
}

/** The sign each sum game puts between its numbers, and how it is said. */
const SUM_SIGNS = {
  add: ["+", "plus"],
  minus: ["−", "minus"],
  times: ["×", "times"],
  percent: ["% of", "percent of"],
};

/** The biggest number a percentage is taken of. */
const PERCENT_OF_MAX = 16;

/**
 * Every "p% of n" that comes out whole: p a whole percentage from 1 to 100,
 * n from 1 to PERCENT_OF_MAX — 25% of 12, 30% of 10, 100% of 7.
 */
const PERCENTAGES = [];
for (let n = 1; n <= PERCENT_OF_MAX; n++) {
  for (let p = 1; p <= 100; p++) {
    if ((n * p) % 100 === 0) PERCENTAGES.push([p, n]);
  }
}

/** Whether a game asks for a number rather than a letter. */
const isSumGame = (game) => game in SUM_SIGNS;

/**
 * Every multiplication whose numbers, the answer included, are no bigger
 * than SUM_MAX: 0 × 0 to 15 × 0, 1 × 15, 3 × 5, 5 × 3 — both ways round.
 */
const TIMES_TABLE = [];
for (let a = 0; a <= SUM_MAX; a++) {
  for (let b = 0; b <= SUM_MAX; b++) {
    if (a * b <= SUM_MAX) TIMES_TABLE.push([a, b]);
  }
}
/** The ones not yet asked this time through. */
let timesPack = [];

/** A whole number from `from` to `to`, either end included. */
const between = (from, to) =>
  from + Math.floor(Math.random() * (to - from + 1));

/**
 * Two numbers for a sum whose answer — and every number in it — is no bigger
 * than SUM_MAX. Adding and multiplying may start from zero; taking away never
 * goes below it. A percentage is its own list, and goes one higher.
 */
function drawNumbers(game) {
  if (game === "minus") {
    const a = between(1, SUM_MAX);
    return [a, between(1, a), (x, y) => x - y];
  }
  if (game === "times") {
    // Dealt like a pack of cards, so every one comes up once before any
    // comes up twice.
    if (!timesPack.length) {
      timesPack = [...TIMES_TABLE];
      for (let i = timesPack.length - 1; i > 0; i--) {
        const j = between(0, i);
        [timesPack[i], timesPack[j]] = [timesPack[j], timesPack[i]];
      }
    }
    return [...timesPack.pop(), (x, y) => x * y];
  }
  if (game === "percent") {
    // All of something is the easy one, and a third of the list: roll again.
    let drawn = pick(PERCENTAGES);
    if (drawn[0] === 100) drawn = pick(PERCENTAGES);
    return [...drawn, (p, n) => (p * n) / 100];
  }
  // Zero is allowed, but as an occasional surprise: it gets a second roll.
  let a;
  let b;
  for (let roll = 0; roll < 2; roll++) {
    a = between(0, SUM_MAX);
    b = between(0, SUM_MAX - a);
    if (a && b) break;
  }
  return [a, b, (x, y) => x + y];
}

/**
 * A sum, its answer as the digits to type, and — for a touch screen — a few
 * numbers to choose from. The wrong ones are the near misses a kid actually
 * makes: a count or two off, or a row of the times table too far.
 */
function drawSum(game, previous) {
  const [sign, said] = SUM_SIGNS[game];
  let a;
  let b;
  let work;
  let char = previous;
  while (char === previous) {
    [a, b, work] = drawNumbers(game);
    char = `${a}${sign === "% of" ? "" : " "}${sign} ${b}`;
  }
  const answer = work(a, b);
  const near = [-1, 1, -2, 2, -3, 3].map((d) => answer + d);
  if (game === "times") near.push(answer - a, answer + a, answer - b, answer + b);
  const decoys = [...new Set(near)].filter((n) => n >= 0 && n !== answer);
  const choices = [answer];
  while (choices.length < CHOICES) {
    const decoy = pick(decoys);
    if (!choices.includes(decoy)) choices.push(decoy);
  }
  choices.sort((x, y) => x - y);
  return {
    char,
    answers: [String(answer)],
    word: `${char} = ${answer}`,
    spoken: `${a} ${said} ${b}`,
    choices: choices.map(String),
  };
}

/** The letters a picture's names start with — D or P for a 🐶. */
const firstLetters = (picture) => picture.answers;

/**
 * The one letter the name on the caterpillar ends with. The list already
 * holds a single answer per picture; reading it off the word anyway means the
 * empty segment and the key that fills it can never be two different letters.
 */
const lastLetterOfWord = (picture) => [picture.word.at(-1).toUpperCase()];

/** The next thing to find: what shows, what answers it, and its colour. */
function drawTarget(game, previous) {
  const drawn = isSumGame(game)
    ? drawSum(game, previous)
    : game === "picture"
      ? drawPicture(WAITING_PICTURES, previous, firstLetters)
      : game === "last"
        ? drawPicture(LAST_LETTER_WAITING_PICTURES, previous, lastLetterOfWord)
        : drawLetter(previous);
  return { id: nextId++, color: pick(COLORS), sparks: drawSparks(), ...drawn };
}

/** Somewhere a letter key means a letter, not a guess. */
function isTyping(el) {
  if (!el) return false;
  return (
    el.isContentEditable ||
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT"
  );
}

/** A target on its way out: the glyph blowing up, and the burst behind it. */
function Poof({ target, kind, text = target.char }) {
  return (
    <span className="waiting-letter-poof" aria-hidden="true">
      <span
        className={`waiting-letter-glyph is-poofing${kind}`}
        style={{ color: target.color }}
      >
        {text}
      </span>
      {target.sparks.map((s, i) => (
        <i
          key={i}
          style={{ "--dx": s.dx, "--dy": s.dy, background: s.color }}
        />
      ))}
    </span>
  );
}

/**
 * The word under the picture in the last-letter game, spelled out along a
 * caterpillar: a face, then a segment per letter, in rainbow order from the
 * target's own colour. The tail segment is the one being asked for — empty
 * and waiting until the right key fills it in.
 *
 * @param filled  the word has been answered: show the last letter too
 * @param missed  …but by running out of guesses, not by the right key
 * @param wrong   a wrong key was just pressed: the empty segment shakes
 */
function Caterpillar({ word, color, filled, missed, wrong }) {
  const letters = word.toUpperCase().split("");
  const first = Math.max(0, COLORS.indexOf(color));
  return (
    <span
      className={`waiting-caterpillar${wrong ? " is-wrong" : ""}`}
      aria-hidden="true"
    >
      <i
        className="waiting-caterpillar-head"
        style={{ backgroundColor: COLORS[first] }}
      />
      {letters.map((letter, i) => {
        const last = i === letters.length - 1;
        const background = COLORS[(first + i + 1) % COLORS.length];
        return (
          <b
            key={i}
            className={`waiting-caterpillar-segment${
              last
                ? filled
                  ? missed
                    ? " is-filled is-missed"
                    : " is-filled"
                  : " is-asked"
                : ""
            }`}
            style={
              last && !filled
                ? { color: background, borderColor: background }
                : { background }
            }
          >
            {last && !filled ? "?" : letter}
          </b>
        );
      })}
    </span>
  );
}

/**
 * @param game      "letter", "picture", "last", "add", "minus", "times" or "percent" —
 *                  which game to play. The first target
 *                  is dealt on mount, so a switch mid-wait wants a new `key`.
 * @param freePlay  nothing is being made: the ✕ ends the game rather than
 *                  hiding it until the next picture
 */
export default function WaitingGame({
  game = "letter",
  visible,
  leaving,
  freePlay = false,
  onHide,
  onClose,
}) {
  const picture = game === "picture" || game === "last";
  // The last-letter game spells the name out, so nothing about it is a secret
  // but the one letter asked for.
  const spelled = game === "last";
  const ends = spelled ? "end" : "start";
  const sum = isSumGame(game);
  const kind = picture ? " is-picture" : sum ? " is-sum" : "";
  const [target, setTarget] = useState(() => drawTarget(game, null));
  const [poof, setPoof] = useState(null);
  const [found, setFound] = useState(0);
  const [wrong, setWrong] = useState(false);
  const [misses, setMisses] = useState(0);
  // A last letter guessed wrong too often: its answer, shown before moving on.
  const [failed, setFailed] = useState(null);
  // The digits of a sum's answer typed so far.
  const [typed, setTyped] = useState("");
  // No keyboard to type on, so the answer has to be something to tap instead.
  const [tappable] = useState(
    () => !!window.matchMedia?.("(pointer: coarse)").matches
  );

  const targetRef = useRef(target);
  const timers = useRef([]);
  const closeRef = useRef(onClose);
  const hideRef = useRef(onHide);
  const gameRef = useRef(game);
  const missesRef = useRef(misses);
  const typedRef = useRef(typed);
  useEffect(() => {
    missesRef.current = misses;
    targetRef.current = target;
    closeRef.current = onClose;
    hideRef.current = onHide;
    gameRef.current = game;
  });

  const later = useCallback((fn, ms) => {
    const id = setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    },
    []
  );

  const guess = useCallback(
    (char) => {
      const current = targetRef.current;
      if (!current) return; // mid-poof: the target is already gone

      if (!current.answers.includes(char)) {
        // In the last-letter game and the sums the third wrong answer is a
        // miss: the answer shows itself, quietly, and the next one comes along.
        if (
          (gameRef.current === "last" || isSumGame(gameRef.current)) &&
          missesRef.current + 1 >= FAIL_AFTER
        ) {
          targetRef.current = null;
          setTarget(null);
          setWrong(false);
          setMisses(0);
          setFailed(current);
          later(() => {
            const next = drawTarget(gameRef.current, current.char);
            targetRef.current = next;
            setTarget(next);
            setFailed(null);
          }, FAIL_MS);
          return;
        }
        // Otherwise wrong keys cost nothing. The target just shakes its head.
        setWrong(true);
        setMisses((n) => n + 1);
        later(() => setWrong(false), 420);
        return;
      }

      targetRef.current = null; // a second press must not score twice
      setTarget(null);
      setWrong(false);
      setMisses(0);
      setPoof(current);
      setFound((n) => n + 1);
      later(() => {
        const next = drawTarget(gameRef.current, current.char);
        targetRef.current = next;
        setTarget(next);
        setPoof(null);
      }, gameRef.current === "letter" || gameRef.current === "picture" ? POOF_MS : WON_MS);
    },
    [later]
  );

  /*
   * The keyboard, borrowed rather than taken: nothing is prevented, and a
   * letter typed into a caption is a letter in the caption.
   */
  useEffect(() => {
    if (!visible || leaving) return undefined;

    const onKeyDown = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // Escape works even mid-caption — it is the way to make this go away.
      if (e.key === "Escape") {
        hideRef.current();
        return;
      }
      if (isTyping(document.activeElement)) return;
      if (isSumGame(gameRef.current)) {
        const answer = targetRef.current?.answers[0];
        if (!answer) return;
        if (e.key === "Backspace") {
          typedRef.current = typedRef.current.slice(0, -1);
        } else if (e.key >= "0" && e.key <= "9" && e.key.length === 1) {
          // The last box filling is the answer being given.
          const digits = typedRef.current + e.key;
          typedRef.current = digits.length < answer.length ? digits : "";
          if (digits.length >= answer.length) guess(digits);
        } else {
          return;
        }
        setTyped(typedRef.current);
        return;
      }
      if (e.key.length !== 1) return;
      const char = e.key.toUpperCase();
      if (char >= "A" && char <= "Z") guess(char);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [guess, leaving, visible]);

  // The picture has landed: wave the last target off, then go.
  useEffect(() => {
    if (!leaving) return undefined;
    const id = setTimeout(() => closeRef.current(), POOF_MS + 60);
    return () => clearTimeout(id);
  }, [leaving]);

  const prompt = sum
    ? tappable
      ? "Tap the answer!"
      : "Type the answer!"
    : picture
    ? `What letter does it ${ends} with?`
    : tappable
      ? "Tap the letter!"
      : "Type the letter!";
  // A picture nobody can name is no fun: after a couple of misses, say its
  // name — unless it is already spelled out underneath.
  const hint =
    picture && !spelled && target && misses >= HINT_AFTER ? target.word : null;
  const label = sum
    ? `What is ${target?.spoken}?`
    : spelled
    ? `A ${target?.word}, spelled ${target?.word
        .slice(0, -1)
        .toUpperCase()
        .split("")
        .join(", ")}, and one more. What letter does it end with?`
    : picture
      ? `A ${target?.word}. What letter does it ${ends} with?`
      : `Find the letter ${target?.char}`;
  // The caterpillar stays while the answered word poofs, filled in at last.
  // A missed one stays too, with its answer shown.
  const spelling = spelled && !leaving ? (target ?? poof ?? failed) : null;

  return (
    <div
      className={`waiting-letter${visible ? "" : " is-away"}`}
      aria-hidden={!visible}
    >
      <div className="waiting-letter-stack">
        {poof && (
          <Poof
            key={`poof-${poof.id}`}
            target={poof}
            kind={sum ? " is-answer" : kind}
            text={sum ? poof.answers[0] : poof.char}
          />
        )}

        {poof && (spelled || sum) && (
          <span
            key={`won-ring-${poof.id}`}
            className="waiting-letter-ring is-won"
            aria-hidden="true"
          >
            {RING_TWINKLES.map((t, i) => (
              <i key={i} style={t} />
            ))}
          </span>
        )}

        {failed && !leaving && !sum && (
          <span
            key={`missed-ring-${failed.id}`}
            className="waiting-letter-ring is-missed"
            aria-hidden="true"
          />
        )}

        {failed && !leaving && (
          <span
            key={`missed-${failed.id}`}
            className={`waiting-letter-glyph is-missed${kind}`}
            role="img"
            aria-label={
              sum
                ? `${failed.spoken} is ${failed.answers[0]}.`
                : `It was a ${failed.word}, ending in ${failed.answers[0]}.`
            }
          >
            {sum ? failed.word : failed.char}
          </span>
        )}

        {target &&
          (leaving ? (
            <Poof key={`bye-${target.id}`} target={target} kind={kind} />
          ) : (
            <span
              key={target.id}
              className={`waiting-letter-glyph${wrong ? " is-wrong" : ""}${kind}${
                tappable && !picture && !sum ? " is-tappable" : ""
              }`}
              style={{ color: target.color }}
              role="img"
              aria-label={label}
              onClick={
                tappable && !picture && !sum
                  ? () => guess(target.char)
                  : undefined
              }
            >
              {target.char}
            </span>
          ))}
      </div>

      {spelling && (
        <Caterpillar
          key={spelling.id}
          word={spelling.word}
          color={spelling.color}
          filled={!target}
          missed={spelling === failed}
          wrong={wrong}
        />
      )}

      {sum && target && !tappable && !leaving && (
        <span
          key={`boxes-${target.id}`}
          className={`waiting-sum-answer${wrong ? " is-wrong" : ""}`}
          style={{ color: target.color }}
          aria-hidden="true"
        >
          <b>=</b>
          {target.answers[0].split("").map((unused, i) => (
            <i key={i} className={typed[i] ? "is-filled" : ""}>
              {typed[i] ?? ""}
            </i>
          ))}
        </span>
      )}

      {!leaving && (
        <p className="waiting-letter-pill">
          <span>
            {failed
              ? sum
                ? `It's ${failed.answers[0]}!`
                : `It ends with ${failed.answers[0]}!`
              : hint
                ? `It's a ${hint}!`
                : prompt}
          </span>
          {tappable && (picture || sum) && target && (
            <span className="waiting-letter-choices">
              {target.choices.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`waiting-letter-choice${sum ? " is-number" : ""}`}
                  onClick={() => guess(c)}
                  aria-label={sum ? c : `The letter ${c}`}
                >
                  {c}
                </button>
              ))}
            </span>
          )}
          {found > 0 && <strong>⭐ {found}</strong>}
          <button
            type="button"
            className="waiting-letter-hide"
            onClick={onHide}
            title={
              freePlay
                ? "Stop playing (Esc)"
                : "Hide this until the next picture (Esc)"
            }
            aria-label={freePlay ? "Stop playing" : "Hide the waiting game"}
          >
            ✕
          </button>
        </p>
      )}
    </div>
  );
}
