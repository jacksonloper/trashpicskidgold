import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import AgeGate from "./components/AgeGate";
import { hasRecentAgreement } from "./ageGateStore";
import Navbar from "./components/Navbar";
import ApiKeyInput from "./components/ApiKeyInput";
import StyleEditor from "./components/StyleEditor";
import VoiceActingEditor from "./components/VoiceActingEditor";
import VoiceButton from "./components/VoiceButton";
import { mostRecentStory, stampEditedSections, stampSection } from "./editedAt";
import { loadVoiceActing, saveVoiceActing } from "./voiceActingStore";
import ReferenceGraphic from "./components/ReferenceGraphics";
import Illustration from "./components/Illustration";
import IllustrationPlanModal from "./components/IllustrationPlanModal";
import MarkdownSection from "./components/MarkdownSection";
import SectionIndex from "./components/SectionIndex";
import ExportButtons from "./components/ExportButtons";
import ConfirmDialog from "./components/ConfirmDialog";
import UndoToast from "./components/UndoToast";
import TrashBin from "./components/TrashBin";
import WaitingGame from "./components/WaitingGame";
import ErrorDetailsModal from "./components/ErrorDetailsModal";
import SettingsDialog from "./components/SettingsDialog";
import VoiceSandbox from "./components/VoiceSandbox";
import UploadDropzone from "./components/UploadDropzone";
import { loadSettings, saveSettings } from "./settingsStore";
import useDriveBackup from "./driveBackup/useDriveBackup";
import {
  planIllustration,
  planReferenceGraphic,
  generateImageWithReferences,
} from "./gemini";
import {
  getApiKey,
  saveApiKey as persistApiKey,
  listStories,
  getStory,
  saveStory,
  saveStoryWithImages,
  deleteStory as deleteStoryDb,
  restoreStory,
  getImage,
  saveImage,
  newStoryId,
  newImageId,
  newSectionId,
  createBlankStory,
  migrateStory,
  trashImage,
  untrashImage,
  listTrash,
  countTrash,
  deleteTrashedImage,
  emptyTrash,
} from "./db";
import { loadExampleStory } from "./exampleStory";
import useSectionShortcuts from "./useSectionShortcuts";
import useReadAloud, { spokenText } from "./useReadAloud";
import useWaitingGame from "./useWaitingGame";
import scrollIntoViewFully from "./scrollIntoViewFully";
import {
  readStoryBundle,
  prepareForImport,
  collectImageIds,
} from "./storyBundle";
import "./App.css";

/** Heading a section shows on its card, used in undo/confirm copy. */
function sectionTitle(sec, index) {
  return sec.type === "illustration"
    ? `Page ${index + 1}`
    : `Text Block ${index + 1}`;
}

/** How a reference picture is named in dialogs, when it has no name yet. */
function refGraphicTitle(rg) {
  return rg.label?.trim() || "Unnamed reference";
}

/** Warning shown above a plan the model didn't deliver cleanly. */
function planNotice(plan) {
  return plan.partial
    ? "The planner's reply arrived damaged, so this prompt was recovered from " +
        "the part that did come through. Read it over — and re-check the " +
        "reference images — before generating."
    : null;
}

/**
 * Dialog copy for a pending destructive action.
 *
 * Deleting a story is the big one — it takes every image with it and there is
 * no server copy — so it asks the user to type the title back. Removing a
 * single panel is a far smaller loss, so it only interrupts when there is
 * artwork to lose, and never asks anyone to type anything.
 *
 * Emptying the trash is the only action here that actually destroys a
 * picture, so it asks for typing too.
 */
function confirmProps(pending) {
  if (pending.kind === "story") {
    const title = pending.title || "Untitled";
    return {
      title: "Delete this story?",
      confirmLabel: "🗑️ Delete story",
      confirmPhrase: title,
      phraseLabel: (
        <>
          Type the story title —{" "}
          <code className="confirm-phrase">{title}</code> — to confirm
        </>
      ),
      message: (
        <>
          <p>
            <strong>{title}</strong> will be removed from this browser
            {pending.imageCount > 0 && (
              <>
                , along with{" "}
                <strong>
                  {pending.imageCount} generated image
                  {pending.imageCount === 1 ? "" : "s"}
                </strong>
              </>
            )}
            .
          </p>
          <p className="confirm-note">
            Stories live only in this browser, so there is no copy on a server
            to fall back on. You will get a short window to undo — after that
            the story itself is gone for good, though its pictures wait in the
            trash until you empty it. Export first if you want to keep it.
          </p>
        </>
      ),
    };
  }

  if (pending.kind === "section") {
    return {
      title: "Remove this page?",
      confirmLabel: "🗑️ Remove page",
      message: (
        <>
          <p>
            <strong>{pending.title}</strong> has an illustration you generated.
            Removing the page takes the picture out of the story with it.
          </p>
          <p className="confirm-note">
            You will get a few seconds to undo. After that the picture waits in
            the trash, where you can put it back or throw it away for good.
          </p>
        </>
      ),
    };
  }

  if (pending.kind === "refGraphic") {
    return {
      title: "Remove this reference graphic?",
      confirmLabel: "🗑️ Remove reference",
      message: (
        <>
          <p>
            <strong>{pending.label}</strong> has an image. Removing it means new
            illustrations will no longer use it to keep characters and scenes
            looking consistent.
          </p>
          <p className="confirm-note">
            You will get a few seconds to undo. After that the image waits in
            the trash, where you can put it back or throw it away for good.
          </p>
        </>
      ),
    };
  }

  if (pending.kind === "trashItem") {
    return {
      title: "Throw this picture away for good?",
      confirmLabel: "✕ Delete forever",
      message: (
        <>
          <p>
            <strong>{pending.label || "This picture"}</strong> will be gone from
            this browser for good. Nothing puts it back.
          </p>
          <p className="confirm-note">
            The rest of the trash is untouched.
          </p>
        </>
      ),
    };
  }

  const count = pending.count ?? 0;
  return {
    title: "Empty the trash?",
    confirmLabel: "🧹 Empty trash",
    confirmPhrase: "empty",
    phraseLabel: (
      <>
        Type <code className="confirm-phrase">empty</code> to confirm
      </>
    ),
    message: (
      <>
        <p>
          All{" "}
          <strong>
            {count} picture{count === 1 ? "" : "s"}
          </strong>{" "}
          in the trash will be gone from this browser for good. Each one is a
          generation you paid for, and nothing puts them back.
        </p>
        <p className="confirm-note">
          Any undo still on offer goes with them. Put back anything you want to
          keep before emptying.
        </p>
      </>
    ),
  };
}

/**
 * What the error banner holds: a line to read, and the detail behind it.
 *
 * Most failures here are their own explanation — a file that wouldn't open,
 * a picture that is no longer in the trash — and bring no detail at all. A
 * failure from Gemini is the other kind: the line is all that fits on the
 * banner and the reply behind it is what actually says what went wrong, so it
 * travels on the error (see GeminiError) and the banner offers it behind a
 * click rather than dropping it.
 *
 * @param {Error|string} e – what went wrong
 * @param {string} [prefix] – said before it, e.g. "Could not open the trash: "
 */
/** How long to wait before trying a refused save again. */
const SAVE_RETRY_MS = 5000;

function asSnack(e, prefix = "") {
  if (typeof e === "string") return { message: prefix + e, details: null };
  return {
    message: prefix + (e?.message ?? "Something went wrong."),
    details: e?.details ?? null,
  };
}

/** A File as the data URL the images store keeps. */
function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () =>
      reject(reader.error ?? new Error("The browser could not read the file."));
    reader.readAsDataURL(file);
  });
}

export default function App() {
  /* ---- top-level state ---- */
  const [apiKey, setApiKey] = useState("");
  const [apiKeySaved, setApiKeySaved] = useState(false);
  const [storyList, setStoryList] = useState([]); // [{id, title, updatedAt?}]
  const [activeStoryId, setActiveStoryId] = useState(null);
  const [activeSectionId, setActiveSectionId] = useState(null); // section on screen
  const [story, setStory] = useState(null); // full story record or null
  const [allImages, setAllImages] = useState({}); // imageId → dataUrl
  const [generatingRefIds, setGeneratingRefIds] = useState({});
  const [planningRefIds, setPlanningRefIds] = useState({});
  const [generatingSections, setGeneratingSections] = useState({});
  const [planningSections, setPlanningSections] = useState({});
  // A plan under review: { sectionId } or { rgId }, plus prompt,
  // referenceImageIds, and the notice to show above it.
  const [illustrationPlan, setIllustrationPlan] = useState(null);
  const [error, setError] = useState(null); // { message, details } | null
  const [errorDetailsOpen, setErrorDetailsOpen] = useState(false);

  /* ---- the grown-up's settings: which waiting game is played ---- */
  const [settings, setSettings] = useState(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const handleChangeSettings = useCallback((next) => {
    setSettings(next);
    saveSettings(next);
  }, []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  // The voice sandbox: a box for trying voices on any words.
  const [voiceSandboxOpen, setVoiceSandboxOpen] = useState(false);
  const handleOpenVoiceSandbox = useCallback(
    () => setVoiceSandboxOpen(true),
    []
  );
  const handleCloseVoiceSandbox = useCallback(
    () => setVoiceSandboxOpen(false),
    []
  );
  // The waiting game with nothing to wait for: on until the player waves it off.
  const [freePlay, setFreePlay] = useState(false);
  const handleFreePlay = useCallback(() => {
    setSettingsOpen(false);
    setFreePlay(true);
  }, []);
  const [ready, setReady] = useState(false);
  const [loadingExample, setLoadingExample] = useState(false);
  const [importing, setImporting] = useState(false);
  /*
   * Where the next file put into the app should go, while the upload box is
   * open: a story ZIP for Import, a picture for a reference graphic, a
   * picture for a page. One box serves all three; this says which.
   *   { kind: "import" } | { kind: "ref", id } | { kind: "page", sectionId }
   */
  const [uploadRequest, setUploadRequest] = useState(null);
  const [importNote, setImportNote] = useState(null);
  const [confirm, setConfirm] = useState(null); // pending destructive action
  const [undo, setUndo] = useState(null); // last reversible deletion
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashItems, setTrashItems] = useState([]);
  const [trashLoading, setTrashLoading] = useState(false);
  const [trashCount, setTrashCount] = useState(0); // badge on the navbar
  const [trashBusyId, setTrashBusyId] = useState(null); // one item mid-action
  // The trash as a picker: { sectionId } or { rgId } wanting a picture.
  const [trashPick, setTrashPick] = useState(null);
  const [ageAgreed, setAgeAgreed] = useState(() => hasRecentAgreement());
  const [revealRequest, setRevealRequest] = useState(null); // { id } to show
  // A story the browser refused to save: { id, title, message, since }.
  // Worse than "not backed up", and shown so until a save goes through.
  const [unsaved, setUnsaved] = useState(null);

  const dirtyStoryRef = useRef(null);
  const saveTimerRef = useRef(null);
  const navbarHeightRef = useRef(0); // how much of the top the sticky bar covers
  const editorRef = useRef(null); // the one open section, on screen
  const revealedRef = useRef(null); // section the last page turn aimed at

  /* ---- helpers ---- */

  /**
   * Ask for the open section to be shown after this render.
   *
   * A fresh object every time, so asking twice for the same section — clicking
   * the row you are already on — still counts as asking.
   */
  const requestReveal = useCallback((id) => setRevealRequest({ id }), []);

  const style = useMemo(() => story?.jsonblob?.style ?? "", [story]);
  const sections = useMemo(() => story?.jsonblob?.sections ?? [], [story]);
  const referenceGraphics = useMemo(
    () => story?.jsonblob?.referenceGraphics ?? [],
    [story]
  );

  /**
   * The section being edited.
   *
   * Only this one is rendered — a story can run to seventy pages, and mounting
   * all of them means every keystroke re-renders every card and every
   * illustration sits decoded in memory at once. Falls back to the first
   * section whenever the selection points at something that is no longer
   * there (a removal, a story switch, an import).
   */
  const activeIndex = useMemo(() => {
    if (referenceGraphics.some((rg) => rg.id === activeSectionId)) return -1;
    const i = sections.findIndex((sec) => sec.id === activeSectionId);
    return i === -1 ? (sections.length > 0 ? 0 : -1) : i;
  }, [activeSectionId, referenceGraphics, sections]);
  const activeSection = activeIndex === -1 ? null : sections[activeIndex];

  /**
   * The reference picture being edited, when the selection is on one of those
   * instead: they sit in the index ahead of the pages and open the same way,
   * one at a time. A story with characters but no pages yet opens on the
   * first character.
   */
  const activeRefIndex = useMemo(() => {
    const i = referenceGraphics.findIndex((rg) => rg.id === activeSectionId);
    if (i !== -1) return i;
    return sections.length === 0 && referenceGraphics.length > 0 ? 0 : -1;
  }, [activeSectionId, referenceGraphics, sections]);
  const activeRef =
    activeRefIndex === -1 ? null : referenceGraphics[activeRefIndex];
  // Where the selection stands in the index as a whole: characters, then pages.
  const entryCount = referenceGraphics.length + sections.length;
  const activePosition = activeRef
    ? activeRefIndex
    : activeIndex === -1
      ? -1
      : referenceGraphics.length + activeIndex;

  /**
   * Immediately persist whatever is in dirtyStoryRef and clear it.
   * Safe to call even when nothing is dirty.
   */
  const flushSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const s = dirtyStoryRef.current;
    if (!s) return;
    dirtyStoryRef.current = null;
    try {
      const saved = await saveStory(s);
      // The list carries the save stamp too, so the backup glyph beside the
      // title can turn to "waiting" the moment a story is edited.
      setStoryList((prev) =>
        prev.map((x) =>
          x.id === s.id ? { ...x, title: s.title, updatedAt: saved.updatedAt } : x
        )
      );
      // The stamp the browser kept is what the next save builds on, so a
      // clock put back can never make an edit look older than the last.
      setStory((prev) =>
        prev && prev.id === s.id ? { ...prev, updatedAt: saved.updatedAt } : prev
      );
      setUnsaved((u) => (u && u.id === s.id ? null : u));
    } catch (err) {
      // The browser would not take it: storage full, a database that would
      // not open, a transaction aborted. The words are still on screen and
      // nowhere else, so this is said loudly and for as long as it lasts,
      // and the save is tried again — unless a newer version is already
      // waiting, in which case that one carries these words too.
      console.error("auto-save failed", err);
      if (!dirtyStoryRef.current) dirtyStoryRef.current = s;
      setUnsaved((u) => ({
        id: s.id,
        title: s.title,
        message: err?.message || String(err),
        since: u && u.id === s.id ? u.since : Date.now(),
      }));
      if (!saveTimerRef.current) {
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          flushSave();
        }, SAVE_RETRY_MS);
      }
    }
  }, []);

  /** Mark story dirty and schedule a deferred persist (500 ms). */
  const scheduleSave = useCallback(
    (s) => {
      dirtyStoryRef.current = s;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        flushSave();
      }, 500);
    },
    [flushSave]
  );

  /** Update in-memory story and schedule persist. */
  const updateStory = useCallback(
    (fn) => {
      setStory((prev) => {
        if (!prev) return prev;
        const next = stampEditedSections(
          prev,
          typeof fn === "function" ? fn(prev) : { ...prev, ...fn }
        );
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  /* ---- bootstrap ---- */

  useEffect(() => {
    (async () => {
      try {
        const key = await getApiKey();
        if (key) {
          setApiKey(key);
          setApiKeySaved(true);
        }
        const list = await listStories();
        setStoryList(list);
        // Open on the story worked on last.
        setActiveStoryId(mostRecentStory(list)?.id ?? null);
        setTrashCount(await countTrash());
      } catch (e) {
        console.error("IndexedDB init error", e);
      }
      setReady(true);
    })();
  }, []);

  /* ---- flush on tab hide / page unload / blur ---- */

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flushSave();
    };
    const handleBlur = () => flushSave();
    const handleBeforeUnload = () => {
      // Best-effort fire-and-forget; visibilitychange (hidden) fires first
      // in most browsers, so this is a safety net.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const s = dirtyStoryRef.current;
      if (s) {
        dirtyStoryRef.current = null;
        saveStory(s).catch(() => {});
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      // Best-effort flush on unmount (async, may not complete if React
      // tears down synchronously, but the beforeunload/visibility handlers
      // cover the tab-close path).
      flushSave();
    };
  }, [flushSave]);

  /* ---- Google Drive backup ---- */

  // Write-only: whatever has changed goes up every few minutes. Nothing is
  // ever read back, so no backup can touch a story in this browser.
  const drive = useDriveBackup({ flushSave });

  /* ---- load active story ---- */

  useEffect(() => {
    // A panel-level undo only makes sense while its own story is on screen.
    // A story-level undo has to outlive the switch away from the deleted story.
    setUndo((prev) => (prev && prev.kind !== "story" ? null : prev));

    if (!activeStoryId) {
      setStory(null);
      setAllImages({});
      return;
    }
    let cancelled = false;
    (async () => {
      let s = await getStory(activeStoryId);
      if (cancelled || !s) return;

      // Migrate legacy stories
      s = migrateStory(s);

      setStory(s);
      setActiveSectionId(s.jsonblob.sections[0]?.id ?? null);

      // Only the reference graphics are loaded up front: they are few, every
      // generation needs them, and they are what the plan modal offers as
      // visual context. Page illustrations are megabytes each and only the
      // open page needs one, so those load on demand — see below.
      const imgMap = {};
      for (const rg of s.jsonblob.referenceGraphics ?? []) {
        if (rg.imageId) {
          const rec = await getImage(rg.imageId);
          if (rec) imgMap[rg.imageId] = rec.data;
        }
      }
      if (!cancelled) setAllImages(imgMap);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeStoryId]);

  /* ---- the open section's illustration, loaded on demand ---- */

  useEffect(() => {
    const sec = sections.find((x) => x.id === activeSectionId);
    const imageId = sec?.type === "illustration" ? sec.imageId : null;
    if (!imageId || allImages[imageId]) return;
    let cancelled = false;
    // Settle first: holding the navigation keys down walks past pages several
    // times a second, and each one of those is a megabyte off the disk.
    const timer = setTimeout(async () => {
      const rec = await getImage(imageId);
      if (cancelled || !rec) return;
      setAllImages((prev) =>
        prev[imageId] ? prev : { ...prev, [imageId]: rec.data }
      );
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeSectionId, sections, allImages]);

  /**
   * Pull in every illustration the story has that isn't in memory yet.
   *
   * The plan modal lets you pick any existing illustration as visual context,
   * so before that modal opens the pictures have to actually be here — which
   * is the one place the on-demand loading above isn't enough.
   */
  const loadAllStoryImages = useCallback(async (storyRec, known) => {
    if (!storyRec) return;
    const missing = collectImageIds(storyRec).filter((id) => !known[id]);
    if (missing.length === 0) return;
    const loaded = {};
    for (const id of missing) {
      const rec = await getImage(id);
      if (rec) loaded[id] = rec.data;
    }
    // Anything that arrived while this ran wins over what was read here.
    setAllImages((prev) => ({ ...loaded, ...prev }));
  }, []);

  /* ---- trash ---- */

  /**
   * Take a picture out of the story and put it in the trash.
   *
   * Every path that drops a picture goes through here, so a generation can
   * only ever leave the story by way of the trash — never straight to gone.
   * Failing to file it is not worth interrupting anyone over: the removal the
   * user asked for has already happened either way.
   */
  const trashPicture = useCallback(async (imageId, origin, storyTitle) => {
    if (!imageId) return;
    try {
      const entry = await trashImage(imageId, { origin, storyTitle });
      if (entry) setTrashCount((n) => n + 1);
    } catch (err) {
      console.error("could not move the picture to the trash", err);
    }
  }, []);

  /** Read the trash out of the database — the window's only source of truth. */
  const loadTrash = useCallback(async () => {
    setTrashLoading(true);
    try {
      const items = await listTrash();
      setTrashItems(items);
      setTrashCount(items.length);
    } catch (err) {
      setError(asSnack(err, "Could not open the trash: "));
    } finally {
      setTrashLoading(false);
    }
  }, []);

  /** The navbar bin: everything in the trash, with the ways to clear it. */
  const handleOpenTrash = useCallback(() => {
    setTrashPick(null);
    setTrashOpen(true);
    loadTrash();
  }, [loadTrash]);

  /**
   * The same window as a picker, opened by a page or a reference picture
   * wanting a picture: `target` is { sectionId } or { rgId }.
   */
  const handleTakeFromTrash = useCallback(
    (target) => {
      setTrashPick(target);
      setTrashOpen(true);
      loadTrash();
    },
    [loadTrash]
  );

  const handleCloseTrash = useCallback(() => {
    setTrashOpen(false);
    setTrashPick(null);
  }, []);

  /* ---- story CRUD ---- */

  /** Flush pending save before switching to a different story. */
  const handleSelectStory = useCallback(
    async (id) => {
      await flushSave();
      setActiveStoryId(id);
    },
    [flushSave]
  );

  const handleNewStory = useCallback(async () => {
    await flushSave();
    const id = newStoryId();
    const blank = createBlankStory(id);
    const saved = await saveStory(blank);
    setStoryList((prev) => [
      ...prev,
      { id, title: blank.title, updatedAt: saved.updatedAt },
    ]);
    setActiveStoryId(id);
  }, [flushSave]);

  /** Ask for confirmation before deleting — deletion wipes images too. */
  const handleRequestDeleteStory = useCallback(() => {
    if (!activeStoryId) return;
    const entry = storyList.find((s) => s.id === activeStoryId);
    setConfirm({
      kind: "story",
      id: activeStoryId,
      title: entry?.title || story?.title || "Untitled",
      // Counted off the story itself: with images loading on demand, what is
      // in memory is no longer what deletion would destroy.
      imageCount: story ? collectImageIds(story).length : 0,
    });
  }, [activeStoryId, story, storyList]);

  const deleteStoryNow = useCallback(
    async (id, title) => {
      // Discard any pending save for the story we are about to delete
      if (dirtyStoryRef.current?.id === id) {
        dirtyStoryRef.current = null;
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
      }
      const index = storyList.findIndex((s) => s.id === id);
      // deleteStory moves the story's pictures into the trash rather than
      // destroying them, so the badge has to grow by however many it took.
      const snapshot = await deleteStoryDb(id);
      setTrashCount((n) => n + (snapshot.images?.length ?? 0));
      const remaining = storyList.filter((s) => s.id !== id);
      setStoryList(remaining);
      setUndo({
        undoId: crypto.randomUUID(),
        kind: "story",
        message: `Deleted "${title || "Untitled"}"`,
        snapshot,
        index: index === -1 ? remaining.length : index,
      });
      if (activeStoryId === id) {
        setStory(null);
        setAllImages({});
        setActiveStoryId(mostRecentStory(remaining)?.id ?? null);
      }
    },
    [activeStoryId, storyList]
  );

  const handleLoadExample = useCallback(async () => {
    await flushSave();
    setLoadingExample(true);
    setError(null);
    try {
      const { storyId, story: newStory } = await loadExampleStory();
      setStoryList((prev) => [
        ...prev,
        { id: storyId, title: newStory.title, updatedAt: newStory.updatedAt },
      ]);
      setActiveStoryId(storyId);
    } catch (err) {
      setError(asSnack(err, "Failed to load example story: "));
    } finally {
      setLoadingExample(false);
    }
  }, [flushSave]);

  /**
   * Import one or more story ZIPs.
   *
   * Each file is handled independently so one bad archive cannot abort the
   * rest of a batch — useful when restoring a whole shelf of stories at once.
   * A bundle whose story id is already present is imported as a copy under
   * fresh ids rather than overwriting what is here.
   */
  const handleImport = useCallback(
    async (files) => {
      await flushSave();
      setImporting(true);
      setError(null);
      setImportNote(null);
      try {
        const existingIds = (await listStories()).map((s) => s.id);
        const added = [];
        const failures = [];
        let copies = 0;
        let droppedImages = 0;

        for (const file of files) {
          try {
            const bundle = await readStoryBundle(file);
            const prepared = prepareForImport(bundle, existingIds);
            const saved = await saveStoryWithImages(prepared.story, prepared.images);
            existingIds.push(prepared.story.id);
            added.push({
              id: prepared.story.id,
              title: prepared.story.title,
              updatedAt: saved.updatedAt,
            });
            if (prepared.remapped) copies++;
            droppedImages += prepared.droppedImageRefs;
          } catch (err) {
            failures.push(`${file.name}: ${err.message}`);
          }
        }

        if (added.length > 0) {
          setStoryList((prev) => [...prev, ...added]);
          setActiveStoryId(added[added.length - 1].id);
          const bits = [
            `Imported ${added.length} ${added.length === 1 ? "story" : "stories"}`,
          ];
          if (copies > 0) {
            bits.push(
              `${copies} already existed and came in as ${copies === 1 ? "a copy" : "copies"}`
            );
          }
          if (droppedImages > 0) {
            bits.push(
              `${droppedImages} ${droppedImages === 1 ? "picture was" : "pictures were"} missing from the archive and can be generated again`
            );
          }
          setImportNote(bits.join(" — ") + ".");
        }
        if (failures.length > 0) {
          setError(asSnack(`Could not import: ${failures.join("; ")}`));
        }
      } catch (err) {
        setError(asSnack(err, "Import failed: "));
      } finally {
        setImporting(false);
      }
    },
    [flushSave]
  );

  /* ---- API key ---- */

  const handleSaveApiKey = useCallback(async () => {
    try {
      await persistApiKey(apiKey);
      setApiKeySaved(true);
    } catch (e) {
      setError(asSnack(e, "Failed to save API key: "));
    }
  }, [apiKey]);

  const handleApiKeyChange = useCallback((val) => {
    setApiKey(val);
    setApiKeySaved(false);
  }, []);

  /* ---- title ---- */

  const handleTitleChange = useCallback(
    (val) => updateStory((s) => ({ ...s, title: val })),
    [updateStory]
  );

  /* ---- style ---- */

  const handleStyleChange = useCallback(
    (val) =>
      updateStory((s) => ({
        ...s,
        jsonblob: { ...s.jsonblob, style: val },
      })),
    [updateStory]
  );

  /* ---- voice acting: kept on this computer, outside the story ---- */

  const [voiceActing, setVoiceActing] = useState(() => ({
    storyId: null,
    ...loadVoiceActing(null),
  }));
  const storyIdForVoice = story?.id ?? null;
  // Each story has its own; load it when the story changes (during render, so
  // the first P on a newly opened story already uses the right voice).
  if (voiceActing.storyId !== storyIdForVoice) {
    setVoiceActing({
      storyId: storyIdForVoice,
      ...loadVoiceActing(storyIdForVoice),
    });
  }
  const acting = useMemo(
    () => ({ voice: voiceActing.voice, direction: voiceActing.direction }),
    [voiceActing.voice, voiceActing.direction]
  );
  const handleVoiceActingChange = useCallback(
    (next) => {
      setVoiceActing({ storyId: storyIdForVoice, ...next });
      saveVoiceActing(storyIdForVoice, next);
    },
    [storyIdForVoice]
  );

  /* ---- reference graphics ---- */

  const handleAddRefGraphic = useCallback(() => {
    const id = crypto.randomUUID();
    updateStory((s) => ({
      ...s,
      jsonblob: {
        ...s.jsonblob,
        referenceGraphics: [
          ...s.jsonblob.referenceGraphics,
          { id, label: "", kind: "character", imageId: null, caption: "" },
        ],
      },
    }));
    setActiveSectionId(id);
    requestReveal(id);
  }, [requestReveal, updateStory]);

  /** Remove a reference graphic, keeping a snapshot the toast can put back. */
  const removeRefGraphicNow = useCallback(
    (rgId) => {
      const index = referenceGraphics.findIndex((rg) => rg.id === rgId);
      if (index === -1 || !story) return;
      const removed = referenceGraphics[index];
      trashPicture(removed.imageId, "reference", story.title);
      updateStory((s) => ({
        ...s,
        jsonblob: {
          ...s.jsonblob,
          referenceGraphics: s.jsonblob.referenceGraphics.filter(
            (rg) => rg.id !== rgId
          ),
        },
      }));
      setUndo({
        undoId: crypto.randomUUID(),
        kind: "refGraphic",
        storyId: story.id,
        message: `Removed reference "${removed.label || "unlabeled"}"`,
        refGraphic: removed,
        index,
      });
      // The one you were looking at just went away: land on its neighbour,
      // or on the first page when it was the last of them.
      if (removed.id === activeRef?.id) {
        const next =
          referenceGraphics[index + 1] ?? referenceGraphics[index - 1] ?? null;
        setActiveSectionId(next?.id ?? null);
      }
    },
    [activeRef, referenceGraphics, story, trashPicture, updateStory]
  );

  /** ✕ on a reference graphic: ask first when there is an image to lose. */
  const handleRemoveRefGraphic = useCallback(
    (rgId) => {
      const rg = referenceGraphics.find((x) => x.id === rgId);
      if (!rg) return;
      if (rg.imageId) {
        setConfirm({
          kind: "refGraphic",
          rgId,
          label: rg.label || "This reference graphic",
        });
      } else {
        removeRefGraphicNow(rgId);
      }
    },
    [referenceGraphics, removeRefGraphicNow]
  );

  /** Change some fields of one reference graphic, through the autosave. */
  const updateRefGraphic = useCallback(
    (rgId, patch) =>
      updateStory((s) => ({
        ...s,
        jsonblob: {
          ...s.jsonblob,
          referenceGraphics: s.jsonblob.referenceGraphics.map((rg) =>
            rg.id === rgId ? { ...rg, ...patch } : rg
          ),
        },
      })),
    [updateStory]
  );

  const handleUpdateRefLabel = useCallback(
    (rgId, label) => updateRefGraphic(rgId, { label }),
    [updateRefGraphic]
  );

  const handleUpdateRefKind = useCallback(
    (rgId, kind) => updateRefGraphic(rgId, { kind }),
    [updateRefGraphic]
  );

  // Saved as it is typed, like a page's caption: it is the words the picture
  // is planned from, and they are the grown-up's to keep whether or not a
  // picture is ever generated from them.
  const handleUpdateRefCaption = useCallback(
    (rgId, caption) => updateRefGraphic(rgId, { caption }),
    [updateRefGraphic]
  );

  /* ---- putting a finished picture where it belongs ---- */

  // The story on screen, readable from inside a wait that started long ago.
  const storyRef = useRef(null);
  useEffect(() => {
    storyRef.current = story;
  }, [story]);

  /**
   * Put a finished picture on the page, or the reference graphic, that asked
   * for it — in whichever story that is.
   *
   * A picture takes a minute to come back, and turning to another story in
   * the meantime does not mean "never mind". So the result is addressed to
   * the story by id: the one on screen takes it through the usual autosave;
   * one the grown-up has turned away from is read from the database, given
   * the picture, and written straight back. Either way the old picture goes
   * to the trash only after the new reference is on disk, so a crash in
   * between can never leave a page pointing at the trash.
   *
   * `where` is { sectionId } or { rgId }. Returns
   *   { placed: true, replaced, title }   the picture is on its page
   *   { placed: false, title }            the page or reference is gone
   *   { placed: false, gone: true }       the whole story is gone
   */
  const placePicture = useCallback(
    async (storyId, imgId, where) => {
      const patch = (s) => {
        const blob = s.jsonblob;
        if (where.sectionId) {
          const sec = blob.sections.find((x) => x.id === where.sectionId);
          if (!sec) return { found: false };
          return {
            found: true,
            replaced: sec.imageId ?? null,
            next: {
              ...s,
              jsonblob: {
                ...blob,
                sections: blob.sections.map((x) =>
                  x.id === where.sectionId
                    ? stampSection({ ...x, imageId: imgId })
                    : x
                ),
              },
            },
          };
        }
        const rg = (blob.referenceGraphics ?? []).find((x) => x.id === where.rgId);
        if (!rg) return { found: false };
        return {
          found: true,
          replaced: rg.imageId ?? null,
          next: {
            ...s,
            jsonblob: {
              ...blob,
              referenceGraphics: blob.referenceGraphics.map((x) =>
                x.id === where.rgId ? { ...x, imageId: imgId } : x
              ),
            },
          },
        };
      };

      const onScreen = storyRef.current;
      if (onScreen?.id === storyId) {
        const r = patch(onScreen);
        if (!r.found) return { placed: false, title: onScreen.title };
        updateStory((prev) => patch(prev).next ?? prev);
        // Let React apply the update and mark the story dirty, then write
        // it, so the old picture is not trashed ahead of its replacement.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await flushSave();
        return { placed: true, replaced: r.replaced, title: onScreen.title };
      }

      const stored = await getStory(storyId);
      if (!stored) return { placed: false, gone: true };
      const current = migrateStory(stored);
      const r = patch(current);
      if (!r.found) return { placed: false, title: current.title };
      const saved = await saveStory(r.next);
      setStoryList((prev) =>
        prev.map((x) =>
          x.id === storyId ? { ...x, updatedAt: saved.updatedAt } : x
        )
      );
      return { placed: true, replaced: r.replaced, title: current.title };
    },
    [flushSave, updateStory]
  );

  /**
   * After `placePicture`: the old picture to the trash, or — when the page
   * or story it was for no longer exists — the new one, so that a paid
   * picture is never left in the database attached to nothing.
   */
  const settlePicture = useCallback(
    async (result, imgId, fallbackTitle) => {
      if (result.placed) {
        await trashPicture(result.replaced, "replaced", result.title);
      } else {
        await trashPicture(
          imgId,
          result.gone ? "story" : "page",
          result.title ?? fallbackTitle
        );
      }
    },
    [trashPicture]
  );

  const handleUploadRefGraphic = useCallback(
    async (rgId, dataUrl) => {
      if (!story) return;
      setError(null);
      const owner = { id: story.id, title: story.title };
      try {
        const imgId = newImageId();
        const rg = referenceGraphics.find((x) => x.id === rgId);
        await saveImage({
          id: imgId,
          storyId: owner.id,
          caption: rg?.caption || rg?.label || "Uploaded reference",
          data: dataUrl,
        });
        setAllImages((prev) => ({ ...prev, [imgId]: dataUrl }));
        const result = await placePicture(owner.id, imgId, { rgId });
        await settlePicture(result, imgId, owner.title);
      } catch (err) {
        setError(asSnack(err));
      }
    },
    [placePicture, referenceGraphics, settlePicture, story]
  );

  /* ---- keeping the open section in view ---- */

  /*
   * Turning a page should land on the page, not somewhere above it.
   *
   * Only the open section is mounted, so a page turn doesn't scroll anything by
   * itself: the new page is drawn wherever the old one was, which is off screen
   * as soon as the story cards above it are taller than the window.
   * `revealActiveSection` below is the correction — and since the point of a
   * page is its picture, it aims at the illustration when the whole card is
   * too tall to fit in the window.
   */

  /*
   * Measure the sticky navbar.
   *
   * That band is on screen but not visible, so nothing should be scrolled
   * underneath it — and the sidebar has to start below it. A ref callback
   * rather than an effect because the navbar isn't mounted for the whole life
   * of the app: the age gate stands in front of it, and it wraps to two rows
   * on a narrow window.
   */
  const measureNavbar = useCallback((nav) => {
    if (!nav) return undefined;
    const measure = () => {
      navbarHeightRef.current = nav.offsetHeight;
      document.documentElement.style.setProperty(
        "--navbar-height",
        `${nav.offsetHeight}px`
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    return () => observer.disconnect();
  }, []);

  /** Scroll the open section — or at least its picture — fully into view. */
  const revealActiveSection = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const topInset = navbarHeightRef.current;
    const room = window.innerHeight - topInset;
    const image = editor.querySelector(".image-preview img");
    // The whole card when it fits; otherwise the illustration, which is the
    // part that is worth having all of.
    const fits = editor.getBoundingClientRect().height <= room;
    scrollIntoViewFully(fits || !image ? editor : image, { topInset });
  }, []);

  // Deliberate page turns only: switching stories or loading one shouldn't
  // yank the view down past the title and style cards.
  useEffect(() => {
    if (!revealRequest) return;
    revealedRef.current = revealRequest.id;
    revealActiveSection();
  }, [revealRequest, revealActiveSection]);

  /**
   * A picture finished decoding.
   *
   * Until then it had no height, so a page turn that aimed at this section
   * aimed at a card that has since grown. Aim again — but only for a section
   * the user actually turned to, so an image arriving on its own doesn't move
   * the page underneath them.
   */
  const handleImageShown = useCallback(
    (sectionId) => {
      if (revealedRef.current !== sectionId) return;
      revealActiveSection();
    },
    [revealActiveSection]
  );

  /* ---- sections ---- */

  const addSection = useCallback(
    (type) => {
      const id = newSectionId();
      const sec =
        type === "markdown"
          ? { id, type: "markdown", content: "" }
          : { id, type: "illustration", caption: "", imageId: null };
      updateStory((s) => ({
        ...s,
        jsonblob: { ...s.jsonblob, sections: [...s.jsonblob.sections, sec] },
      }));
      setActiveSectionId(id);
      requestReveal(id);
    },
    [requestReveal, updateStory]
  );

  const addMarkdownSection = useCallback(
    () => addSection("markdown"),
    [addSection]
  );
  const addIllustrationSection = useCallback(
    () => addSection("illustration"),
    [addSection]
  );

  /** Remove a section, keeping a snapshot the toast can put back. */
  const removeSectionNow = useCallback(
    (sectionId) => {
      const index = sections.findIndex((sec) => sec.id === sectionId);
      if (index === -1 || !story) return;
      const removed = sections[index];
      if (removed.type === "illustration") {
        trashPicture(removed.imageId, "page", story.title);
      }
      updateStory((s) => ({
        ...s,
        jsonblob: {
          ...s.jsonblob,
          sections: s.jsonblob.sections.filter((sec) => sec.id !== sectionId),
        },
      }));
      setUndo({
        undoId: crypto.randomUUID(),
        kind: "section",
        storyId: story.id,
        message: `Removed ${sectionTitle(removed, index)}`,
        section: removed,
        index,
      });
      // The page you were looking at just went away: land on its neighbour.
      if (removed.id === activeSectionId) {
        const next = sections[index + 1] ?? sections[index - 1] ?? null;
        setActiveSectionId(next?.id ?? null);
      }
    },
    [activeSectionId, sections, story, trashPicture, updateStory]
  );

  /** ✕ on a section: ask first when there is a generated illustration to lose. */
  const handleRemoveSection = useCallback(
    (sectionId) => {
      const index = sections.findIndex((sec) => sec.id === sectionId);
      if (index === -1) return;
      const sec = sections[index];
      if (sec.type === "illustration" && sec.imageId) {
        setConfirm({
          kind: "section",
          sectionId,
          title: sectionTitle(sec, index),
        });
      } else {
        removeSectionNow(sectionId);
      }
    },
    [removeSectionNow, sections]
  );

  /**
   * Sections are addressed by id, never by position, so an update that was
   * kicked off before a removal or reorder can never land on a different panel.
   * When the target is gone the update is simply dropped.
   */
  const updateSectionField = useCallback(
    (sectionId, field, value) =>
      updateStory((s) => {
        if (!s.jsonblob.sections.some((sec) => sec.id === sectionId)) return s;
        return {
          ...s,
          jsonblob: {
            ...s.jsonblob,
            sections: s.jsonblob.sections.map((sec) =>
              sec.id === sectionId ? { ...sec, [field]: value } : sec
            ),
          },
        };
      }),
    [updateStory]
  );

  const moveSection = useCallback(
    (sectionId, direction) => {
      updateStory((s) => {
        const secs = [...s.jsonblob.sections];
        const idx = secs.findIndex((sec) => sec.id === sectionId);
        if (idx === -1) return s;
        const target = idx + direction;
        if (target < 0 || target >= secs.length) return s;
        [secs[idx], secs[target]] = [secs[target], secs[idx]];
        return { ...s, jsonblob: { ...s.jsonblob, sections: secs } };
      });
    },
    [updateStory]
  );

  /**
   * Put a picture from the user's own computer on a page.
   *
   * Same swap as generating one, minus the API call — a scan, a photo, a
   * picture from somewhere else. Whatever the page held goes to the trash.
   */
  const handleUploadIllustration = useCallback(
    async (sectionId, dataUrl) => {
      const sec = sections.find((x) => x.id === sectionId);
      if (!sec || !story) return;
      setError(null);
      const owner = { id: story.id, title: story.title };
      try {
        const imgId = newImageId();
        await saveImage({
          id: imgId,
          storyId: owner.id,
          caption: sec.caption ?? "",
          data: dataUrl,
        });
        setAllImages((prev) => ({ ...prev, [imgId]: dataUrl }));
        const result = await placePicture(owner.id, imgId, { sectionId });
        await settlePicture(result, imgId, owner.title);
      } catch (err) {
        setError(asSnack(err, "Could not put that picture on the page: "));
      }
    },
    [placePicture, sections, settlePicture, story]
  );

  /* ---- the upload box ---- */

  const closeUpload = useCallback(() => setUploadRequest(null), []);

  /**
   * Files out of the upload box, sent wherever it was opened for.
   *
   * Import takes the whole batch; a picture slot takes the first file, read
   * into a data URL the way the old hidden picker did.
   */
  const handleUploadFiles = useCallback(
    async (files) => {
      const request = uploadRequest;
      setUploadRequest(null);
      if (!request || files.length === 0) return;
      if (request.kind === "import") {
        handleImport(files);
        return;
      }
      let dataUrl;
      try {
        dataUrl = await readAsDataUrl(files[0]);
      } catch (err) {
        setError(asSnack(err, "Could not read that picture: "));
        return;
      }
      if (request.kind === "ref") handleUploadRefGraphic(request.id, dataUrl);
      else if (request.kind === "page")
        handleUploadIllustration(request.sectionId, dataUrl);
    },
    [handleImport, handleUploadIllustration, handleUploadRefGraphic, uploadRequest]
  );

  /** What the box says and takes, for the slot it was opened for. */
  const uploadBoxProps = useMemo(() => {
    if (!uploadRequest) return null;
    if (uploadRequest.kind === "import") {
      return {
        title: "📥 Import stories",
        accept: ".zip,application/zip",
        multiple: true,
        noun: "a story ZIP",
      };
    }
    if (uploadRequest.kind === "ref") {
      const rg = referenceGraphics.find((x) => x.id === uploadRequest.id);
      const name = rg?.label?.trim();
      return {
        title: name
          ? `🖼️ Picture for ${name}`
          : "🖼️ Picture for this reference graphic",
        accept: "image/*",
        noun: "a picture",
      };
    }
    const idx = sections.findIndex((x) => x.id === uploadRequest.sectionId);
    return {
      title: idx === -1 ? "🖼️ Picture for this page" : `🖼️ Picture for page ${idx + 1}`,
      accept: "image/*",
      noun: "a picture",
    };
  }, [referenceGraphics, sections, uploadRequest]);

  /* ---- section navigation ---- */

  const handleSelectSection = useCallback(
    (id) => {
      setActiveSectionId(id);
      requestReveal(id);
    },
    [requestReveal]
  );

  /**
   * Move the selection: "prev" | "next" | "first" | "last". The characters
   * and the pages are one run, in the order the index shows them.
   */
  const navigateSections = useCallback(
    (direction) => {
      if (entryCount === 0) return;
      const target =
        direction === "first"
          ? 0
          : direction === "last"
            ? entryCount - 1
            : activePosition + (direction === "next" ? 1 : -1);
      if (target < 0 || target >= entryCount) return;
      const refs = referenceGraphics.length;
      const id =
        target < refs ? referenceGraphics[target].id : sections[target - refs].id;
      setActiveSectionId(id);
      requestReveal(id);
    },
    [activePosition, entryCount, referenceGraphics, requestReveal, sections]
  );

  const handlePrevSection = useCallback(
    () => navigateSections("prev"),
    [navigateSections]
  );
  const handleNextSection = useCallback(
    () => navigateSections("next"),
    [navigateSections]
  );

  /* ---- something to do while a picture is made ---- */

  /**
   * Whether anything is being made right now.
   *
   * Reference art and page illustrations are the same wait to the kid sitting
   * there. So is planning: "Generate Illustration" spends its first several
   * seconds there before an image is ever requested, and a wait that started
   * only at the image would leave that part bare.
   */
  const makingArt = useMemo(
    () =>
      Object.values(generatingRefIds).some(Boolean) ||
      Object.values(planningRefIds).some(Boolean) ||
      Object.values(generatingSections).some(Boolean) ||
      Object.values(planningSections).some(Boolean),
    [generatingRefIds, generatingSections, planningRefIds, planningSections]
  );

  /*
   * The detail dialog belongs to the failure that is on the banner. Dismiss
   * that failure, or hit a different one, and a dialog left open would be
   * explaining something that is no longer on screen.
   */
  useEffect(() => setErrorDetailsOpen(false), [error]);

  const waitGame = useWaitingGame({
    active: makingArt || freePlay,
    // A dialog is a grown-up talking: the letter steps aside for one and comes
    // back afterwards if the picture is still on its way.
    suspended:
      !!illustrationPlan ||
      !!confirm ||
      trashOpen ||
      errorDetailsOpen ||
      settingsOpen ||
      voiceSandboxOpen ||
      !!uploadRequest,
  });

  // Waving the game off is also how free play ends.
  const hideWaitGame = waitGame.hide;
  const handleHideWaitGame = useCallback(() => {
    setFreePlay(false);
    hideWaitGame();
  }, [hideWaitGame]);

  // Off while a dialog owns the keyboard, so Escape-and-arrow habits inside
  // the plan or confirm dialogs don't move the story underneath them. The
  // waiting letter is not a dialog and doesn't take the page, so it doesn't
  // take these either.
  useSectionShortcuts(
    !!story &&
      !illustrationPlan &&
      !confirm &&
      !trashOpen &&
      !settingsOpen &&
      !voiceSandboxOpen &&
      !uploadRequest &&
      entryCount > 0,
    navigateSections
  );

  // P reads the page on screen aloud from the same spot, under the same
  // rules; turning the page (or losing the story) cuts it short.
  useReadAloud(
    !!story &&
      !illustrationPlan &&
      !confirm &&
      !trashOpen &&
      !settingsOpen &&
      !voiceSandboxOpen &&
      !uploadRequest &&
      !!activeSection,
    activeSection,
    settings.geminiVoice ? apiKey : "",
    acting
  );

  /* ---- acting on what is in the trash ---- */

  /**
   * Put a picture from the trash onto the page, or the reference picture,
   * that asked for it.
   *
   * It may have come from another story, so the record is re-stamped on the
   * way out: the images store is indexed by story, and a picture still
   * carrying its old story's id would be swept up when that story is deleted.
   */
  const handleUseTrashedPicture = useCallback(
    async (entry) => {
      const target = trashPick;
      if (!target || !story) return;
      const sec = target.sectionId
        ? sections.find((x) => x.id === target.sectionId)
        : null;
      const rg = target.rgId
        ? referenceGraphics.find((x) => x.id === target.rgId)
        : null;
      const slot = sec ?? rg;
      if (!slot) return;
      setTrashBusyId(entry.id);
      setError(null);
      try {
        await flushSave();
        const replaced = slot.imageId;
        const picture = await untrashImage(entry.id, {
          storyId: story.id,
          caption: slot.caption || slot.label || entry.caption || "",
        });
        if (!picture) {
          setError(asSnack("That picture is no longer in the trash."));
          return;
        }
        setAllImages((prev) => ({ ...prev, [picture.id]: picture.data }));
        if (sec) updateSectionField(sec.id, "imageId", picture.id);
        else updateRefGraphic(rg.id, { imageId: picture.id });
        // A straight swap: what was on the page takes the picture's place.
        await trashPicture(replaced, "replaced", story.title);
        setTrashOpen(false);
        setTrashPick(null);
        requestReveal(slot.id);
      } catch (err) {
        setError(asSnack(err, "Could not take that picture out of the trash: "));
      } finally {
        setTrashBusyId(null);
        await loadTrash();
      }
    },
    [
      flushSave,
      loadTrash,
      referenceGraphics,
      requestReveal,
      sections,
      story,
      trashPick,
      trashPicture,
      updateRefGraphic,
      updateSectionField,
    ]
  );

  /** The one place a picture is actually destroyed, one at a time. */
  const destroyTrashedNow = useCallback(
    async (imageId) => {
      setTrashBusyId(imageId);
      try {
        await deleteTrashedImage(imageId);
      } catch (err) {
        setError(asSnack(err, "Could not empty that out of the trash: "));
      } finally {
        setTrashBusyId(null);
        await loadTrash();
      }
    },
    [loadTrash]
  );

  /** …and the one place every picture in the trash is destroyed at once. */
  const emptyTrashNow = useCallback(async () => {
    try {
      await emptyTrash();
      // An undo toast still on screen offers to put back a picture that no
      // longer exists; the panel would come back bare. Close the offer.
      setUndo(null);
    } catch (err) {
      setError(asSnack(err, "Could not empty the trash: "));
    } finally {
      await loadTrash();
    }
  }, [loadTrash]);

  const handleRequestDestroyTrashed = useCallback(
    (entry) =>
      setConfirm({
        kind: "trashItem",
        id: entry.id,
        label: entry.caption || "This picture",
      }),
    []
  );

  const handleRequestEmptyTrash = useCallback(
    () => setConfirm({ kind: "emptyTrash", count: trashItems.length }),
    [trashItems.length]
  );

  /* ---- confirm / undo dispatch ---- */

  const handleCancelConfirm = useCallback(() => setConfirm(null), []);

  const handleAcceptConfirm = useCallback(() => {
    if (!confirm) return;
    const pending = confirm;
    setConfirm(null);
    if (pending.kind === "story") deleteStoryNow(pending.id, pending.title);
    else if (pending.kind === "section") removeSectionNow(pending.sectionId);
    else if (pending.kind === "refGraphic") removeRefGraphicNow(pending.rgId);
    else if (pending.kind === "trashItem") destroyTrashedNow(pending.id);
    else if (pending.kind === "emptyTrash") emptyTrashNow();
  }, [
    confirm,
    deleteStoryNow,
    destroyTrashedNow,
    emptyTrashNow,
    removeRefGraphicNow,
    removeSectionNow,
  ]);

  const handleDismissUndo = useCallback(() => setUndo(null), []);

  /** Put back whatever the last deletion took, at the position it held. */
  const handleUndo = useCallback(async () => {
    if (!undo) return;
    const pending = undo;
    setUndo(null);

    if (pending.kind === "story") {
      if (!pending.snapshot?.story) return;
      // restoreStory takes the story's pictures back out of the trash too.
      await restoreStory(pending.snapshot);
      setTrashCount((n) =>
        Math.max(0, n - (pending.snapshot.images?.length ?? 0))
      );
      const entry = {
        id: pending.snapshot.story.id,
        title: pending.snapshot.story.title,
      };
      setStoryList((prev) => {
        if (prev.some((s) => s.id === entry.id)) return prev;
        const next = [...prev];
        next.splice(Math.min(pending.index, next.length), 0, entry);
        return next;
      });
      await flushSave();
      setActiveStoryId(entry.id);
      return;
    }

    const key = pending.kind === "section" ? "sections" : "referenceGraphics";
    const item =
      pending.kind === "section" ? pending.section : pending.refGraphic;

    // The picture went to the trash when its panel did, so it comes back with
    // it. Null when the trash was emptied inside the undo window — the panel
    // still returns, just without its artwork.
    const picture = await untrashImage(item.imageId);
    if (picture) {
      setTrashCount((n) => Math.max(0, n - 1));
      setAllImages((prev) => ({ ...prev, [picture.id]: picture.data }));
    }

    updateStory((s) => {
      // Guard against the story having been switched out from under the toast.
      if (s.id !== pending.storyId) return s;
      const list = s.jsonblob[key];
      if (list.some((x) => x.id === item.id)) return s;
      const next = [...list];
      next.splice(Math.min(pending.index, next.length), 0, item);
      return { ...s, jsonblob: { ...s.jsonblob, [key]: next } };
    });

    setActiveSectionId(item.id);
    requestReveal(item.id);
  }, [flushSave, requestReveal, undo, updateStory]);

  /* ---- illustration plan → generate ---- */

  /**
   * Ask the model to plan the illustration for a section.
   * Returns the plan, or null if planning failed (error is surfaced).
   */
  const runPlan = useCallback(
    async (sectionId, textModel) => {
      const sec = sections.find((x) => x.id === sectionId);
      if (!sec) return null;
      // A caption typed a moment ago is still sitting in the 500 ms debounce.
      // Planning takes seconds and can fail, so put the edit on disk first —
      // whatever the model does, the user's own words are already saved.
      await flushSave();
      setError(null);
      setPlanningSections((prev) => ({ ...prev, [sectionId]: true }));
      try {
        // The picker in the review modal offers every existing illustration,
        // so fetch the ones that aren't in memory while the model thinks.
        const [plan] = await Promise.all([
          planIllustration(
            apiKey,
            style,
            referenceGraphics,
            sections,
            sec.caption,
            allImages,
            textModel
          ),
          loadAllStoryImages(story, allImages),
        ]);
        return plan;
      } catch (err) {
        setError(asSnack(err));
        return null;
      } finally {
        setPlanningSections((prev) => ({ ...prev, [sectionId]: false }));
      }
    },
    [
      apiKey,
      allImages,
      flushSave,
      loadAllStoryImages,
      story,
      style,
      referenceGraphics,
      sections,
    ]
  );

  /**
   * The pictures a plan wants the generator shown, as the API takes them.
   * One may be an illustration from a page this session never opened.
   */
  const collectReferenceImages = useCallback(
    async (imageIds) => {
      const refImgs = [];
      for (const imgId of imageIds) {
        const dataUrl = allImages[imgId] ?? (await getImage(imgId))?.data;
        if (dataUrl) {
          const base64 = dataUrl.split(",")[1];
          const mimeType = dataUrl.split(";")[0].split(":")[1];
          refImgs.push({ base64, mimeType });
        }
      }
      return refImgs;
    },
    [allImages]
  );

  /**
   * Generate + persist the image for a section from a finished plan.
   * Returns { ok, error } so a caller holding the plan can decide what to do
   * with it rather than having to watch the error banner.
   */
  const runGenerate = useCallback(
    async (sectionId, plan) => {
      if (!story) return { ok: false, error: null };
      await flushSave();
      setError(null);
      // The story that asked, held by id. Turning to another story while
      // the picture is drawn does not mean "never mind": it lands on this
      // page wherever the grown-up has got to.
      const owner = { id: story.id, title: story.title };
      setGeneratingSections((prev) => ({ ...prev, [sectionId]: true }));

      try {
        const refImgs = await collectReferenceImages(plan.referenceImageIds);
        const dataUrl = await generateImageWithReferences(
          apiKey,
          plan.prompt,
          refImgs,
          plan.imageModel
        );

        const imgId = newImageId();
        const previous = sections.find((x) => x.id === sectionId);
        await saveImage({
          id: imgId,
          storyId: owner.id,
          caption: previous?.caption,
          data: dataUrl,
        });

        setAllImages((prev) => ({ ...prev, [imgId]: dataUrl }));
        // Re-generating a page is the quietest way to lose a picture: no
        // dialog, no toast, the old one simply stops being shown. It goes to
        // the trash like any other removal, once the new one is on disk; and
        // if the page itself was removed mid-flight, the new picture goes to
        // the trash instead of lying in the database attached to nothing.
        const result = await placePicture(owner.id, imgId, { sectionId });
        await settlePicture(result, imgId, owner.title);
        return { ok: true, error: null };
      } catch (err) {
        setError(asSnack(err));
        return { ok: false, error: err.message };
      } finally {
        setGeneratingSections((prev) => ({ ...prev, [sectionId]: false }));
      }
    },
    [
      apiKey,
      collectReferenceImages,
      flushSave,
      placePicture,
      sections,
      settlePicture,
      story,
    ]
  );

  /** Plan only, then open the review modal. */
  const handlePlanIllustration = useCallback(
    async (sectionId, textModel) => {
      if (!story) return;
      const plan = await runPlan(sectionId, textModel);
      if (plan) {
        setIllustrationPlan({ sectionId, ...plan, notice: planNotice(plan) });
      }
    },
    [runPlan, story]
  );

  /**
   * One-shot: plan and immediately generate, skipping the review modal.
   *
   * A plan that had to be salvaged from a damaged reply stops at the modal
   * instead — better to have the user look at a half-recovered prompt than to
   * spend a generation on it and replace the panel's artwork with the result.
   */
  const handleGenerateIllustration = useCallback(
    async (sectionId, textModel, imageModel) => {
      if (!story) return;
      const plan = await runPlan(sectionId, textModel);
      if (!plan) return;
      if (plan.partial) {
        setIllustrationPlan({
          sectionId,
          ...plan,
          imageModel,
          notice: planNotice(plan),
        });
        return;
      }
      await runGenerate(sectionId, { ...plan, imageModel });
    },
    [runGenerate, runPlan, story]
  );

  /* ---- reference picture plan → generate ----
   *
   * The same two steps as a page, aimed at one of the meet-the-characters
   * pictures: the planner writes the prompt from the caption and picks which
   * of the other reference pictures the generator should see, then the
   * picture is drawn with them attached.
   */

  const runRefPlan = useCallback(
    async (rgId, textModel) => {
      const rg = referenceGraphics.find((x) => x.id === rgId);
      if (!rg) return null;
      // Like a page: the caption typed a moment ago is on disk before the
      // model, which can fail, is asked anything about it.
      await flushSave();
      setError(null);
      setPlanningRefIds((prev) => ({ ...prev, [rgId]: true }));
      try {
        return await planReferenceGraphic(
          apiKey,
          style,
          referenceGraphics,
          rg,
          sections,
          allImages,
          textModel
        );
      } catch (err) {
        setError(asSnack(err));
        return null;
      } finally {
        setPlanningRefIds((prev) => ({ ...prev, [rgId]: false }));
      }
    },
    [apiKey, allImages, flushSave, referenceGraphics, sections, style]
  );

  const runRefGenerate = useCallback(
    async (rgId, plan) => {
      if (!story) return { ok: false, error: null };
      await flushSave();
      setError(null);
      const owner = { id: story.id, title: story.title };
      setGeneratingRefIds((prev) => ({ ...prev, [rgId]: true }));
      try {
        const refImgs = await collectReferenceImages(plan.referenceImageIds);
        const dataUrl = await generateImageWithReferences(
          apiKey,
          plan.prompt,
          refImgs,
          plan.imageModel
        );
        const imgId = newImageId();
        const rg = referenceGraphics.find((x) => x.id === rgId);
        await saveImage({
          id: imgId,
          storyId: owner.id,
          caption: rg?.caption || rg?.label || "",
          data: dataUrl,
        });
        setAllImages((prev) => ({ ...prev, [imgId]: dataUrl }));
        const result = await placePicture(owner.id, imgId, { rgId });
        await settlePicture(result, imgId, owner.title);
        return { ok: true, error: null };
      } catch (err) {
        setError(asSnack(err));
        return { ok: false, error: err.message };
      } finally {
        setGeneratingRefIds((prev) => ({ ...prev, [rgId]: false }));
      }
    },
    [
      apiKey,
      collectReferenceImages,
      flushSave,
      placePicture,
      referenceGraphics,
      settlePicture,
      story,
    ]
  );

  /** Plan a reference picture only, then open the review modal. */
  const handlePlanRefGraphic = useCallback(
    async (rgId, textModel) => {
      if (!story) return;
      const plan = await runRefPlan(rgId, textModel);
      if (plan) {
        setIllustrationPlan({ rgId, ...plan, notice: planNotice(plan) });
      }
    },
    [runRefPlan, story]
  );

  /** Plan and draw a reference picture in one go, as a page's button does. */
  const handleGenerateRefGraphic = useCallback(
    async (rgId, textModel, imageModel) => {
      if (!story) return;
      const plan = await runRefPlan(rgId, textModel);
      if (!plan) return;
      if (plan.partial) {
        setIllustrationPlan({
          rgId,
          ...plan,
          imageModel,
          notice: planNotice(plan),
        });
        return;
      }
      await runRefGenerate(rgId, { ...plan, imageModel });
    },
    [runRefGenerate, runRefPlan, story]
  );

  /**
   * The modal closes as generation starts, but a failed generation would
   * otherwise take the reviewed prompt with it — so put it back on failure.
   * The plan says which kind of picture it is for.
   */
  const handleApprovePlan = useCallback(
    async (approvedPlan) => {
      const { sectionId, rgId } = illustrationPlan;
      setIllustrationPlan(null);
      const { ok, error: failure } = rgId
        ? await runRefGenerate(rgId, approvedPlan)
        : await runGenerate(sectionId, approvedPlan);
      if (!ok) {
        setIllustrationPlan({
          ...(rgId ? { rgId } : { sectionId }),
          ...approvedPlan,
          notice:
            (failure ? `That generation failed — ${failure} ` : "") +
            "Your prompt and reference picks are still here, so you can " +
            "adjust them and try again.",
        });
      }
    },
    [illustrationPlan, runGenerate, runRefGenerate]
  );

  const handleCancelPlan = useCallback(() => setIllustrationPlan(null), []);

  /**
   * Which page an open plan belongs to.
   *
   * Planning takes seconds, and with one section on screen at a time the
   * modal can easily open over a different page than the one it is for.
   */
  /**
   * The page or reference picture the trash picker was opened from, named
   * the way its card is.
   */
  const trashPickLabel = useMemo(() => {
    if (!trashPick) return null;
    if (trashPick.rgId) {
      const rg = referenceGraphics.find((x) => x.id === trashPick.rgId);
      return rg ? refGraphicTitle(rg) : null;
    }
    const idx = sections.findIndex((sec) => sec.id === trashPick.sectionId);
    return idx === -1 ? null : sectionTitle(sections[idx], idx);
  }, [referenceGraphics, sections, trashPick]);

  const planTargetLabel = useMemo(() => {
    if (!illustrationPlan) return null;
    if (illustrationPlan.rgId) {
      const rg = referenceGraphics.find((x) => x.id === illustrationPlan.rgId);
      return rg ? refGraphicTitle(rg) : null;
    }
    const idx = sections.findIndex(
      (sec) => sec.id === illustrationPlan.sectionId
    );
    return idx === -1 ? null : sectionTitle(sections[idx], idx);
  }, [illustrationPlan, referenceGraphics, sections]);

  /**
   * What the review modal offers as reference pictures.
   *
   * A page may be drawn from any reference picture and any earlier page. A
   * reference picture is drawn from the other reference pictures only — not
   * from pages, which are drawn from it, and not from its own current
   * picture, which asking again means is not right.
   */
  const planCandidates = useMemo(() => {
    if (!illustrationPlan) return [];
    const out = [];
    for (const rg of referenceGraphics) {
      if (rg.id === illustrationPlan.rgId) continue;
      if (rg.imageId && allImages[rg.imageId]) {
        out.push({
          imageId: rg.imageId,
          label: `Ref: ${rg.label || "(unlabeled)"}`,
          url: allImages[rg.imageId],
        });
      }
    }
    if (illustrationPlan.rgId) return out;
    for (const sec of sections) {
      if (sec.type === "illustration" && sec.imageId && allImages[sec.imageId]) {
        out.push({
          imageId: sec.imageId,
          label: `Illustration: ${sec.caption || "(no caption)"}`,
          url: allImages[sec.imageId],
        });
      }
    }
    return out;
  }, [allImages, illustrationPlan, referenceGraphics, sections]);

  /* ---- render ---- */

  if (!ready) return null; // waiting for DB

  if (!ageAgreed) {
    return <AgeGate onAccept={() => setAgeAgreed(true)} />;
  }

  return (
    <div className="app-shell">
      <Navbar
        ref={measureNavbar}
        stories={storyList}
        activeStoryId={activeStoryId}
        onSelectStory={handleSelectStory}
        onNewStory={handleNewStory}
        onDeleteStory={handleRequestDeleteStory}
        onLoadExample={handleLoadExample}
        loadingExample={loadingExample}
        onRequestImport={() => setUploadRequest({ kind: "import" })}
        importing={importing}
        onOpenTrash={handleOpenTrash}
        trashCount={trashCount}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenVoiceSandbox={handleOpenVoiceSandbox}
        driveStatus={drive.status}
        driveRecords={drive.enabled ? drive.recordsByStoryId : null}
        unsavedStoryId={unsaved?.id ?? null}
      />

      {/* The browser refused to save. No Dismiss: the words on screen are
          the only copy there is, and that stays true until a save lands,
          which is when this goes away on its own. */}
      {unsaved && (
        <div className="unsaved-banner" role="alert">
          <strong>Not saved.</strong> This browser would not save
          &ldquo;{unsaved.title || "Untitled"}&rdquo;
          {unsaved.message ? ` (${unsaved.message})` : ""}. Your words are
          on screen only &mdash; do not close this tab. Trying again every
          few seconds; meanwhile, <strong>Export → Download ZIP</strong>{" "}
          keeps a copy, and freeing storage (empty the trash, delete an old
          story) may let the save through.
        </div>
      )}

      <div className="app">
        {/* The story index: a left-hand sidebar on a wide screen, and the
            first thing under the navbar on a narrow one. It leads <main> in
            the markup either way, so Tab reaches it in one stop. */}
        {story && (
          <aside className="story-nav" aria-label="Story sections">
            <SectionIndex
              sections={sections}
              referenceGraphics={referenceGraphics}
              generatingRefIds={generatingRefIds}
              planningRefIds={planningRefIds}
              activeId={activeRef?.id ?? activeSection?.id ?? null}
              generatingSections={generatingSections}
              planningSections={planningSections}
              onSelect={handleSelectSection}
              onAddMarkdown={addMarkdownSection}
              onAddIllustration={addIllustrationSection}
              onAddReference={handleAddRefGraphic}
              acting={acting}
              voiceOff={!settings.geminiVoice}
              storyUpdatedAt={story.updatedAt}
            />
          </aside>
        )}

        <main>
          <ApiKeyInput
            apiKey={apiKey}
            onApiKeyChange={handleApiKeyChange}
            onSaveKey={handleSaveApiKey}
            saved={apiKeySaved}
          />

          {!story && (
            <div className="card" style={{ textAlign: "center" }}>
              <p>Create or select a story to get started.</p>
              <button
                type="button"
                className="btn-primary"
                onClick={handleNewStory}
              >
                + New Story
              </button>
            </div>
          )}

          {story && (
            <>
              {/* Story title */}
              <section className="card">
                <label htmlFor="story-title" style={{ fontWeight: 600 }}>
                  Story Title
                </label>
                <input
                  id="story-title"
                  type="text"
                  className="caption-input"
                  value={story.title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="Give your story a title"
                />
              </section>

              {/* Style editor */}
              <StyleEditor
                style={style}
                onStyleChange={handleStyleChange}
              />

              <VoiceActingEditor
                acting={acting}
                onChange={handleVoiceActingChange}
                disabled={!settings.geminiVoice}
                onOpenSandbox={handleOpenVoiceSandbox}
              />

              {/* The one open section, the one the index points at */}
              {(activeSection || activeRef) && (
                <div className="section-editor" ref={editorRef}>
                  <div className="section-pager">
                    <button
                      type="button"
                      className="btn-small"
                      onClick={handlePrevSection}
                      disabled={activePosition <= 0}
                      title="Previous section (Alt+↑, hold to go faster)"
                      aria-keyshortcuts="Alt+ArrowUp"
                    >
                      ← Previous
                    </button>
                    <span className="section-pager-middle">
                      <span className="section-pager-label">
                        {activeRef
                          ? `Character ${activeRefIndex + 1} of ${referenceGraphics.length}`
                          : `${activeIndex + 1} of ${sections.length}`}
                      </span>
                      {activeSection && (
                        <VoiceButton
                          section={activeSection}
                          apiKey={apiKey}
                          acting={acting}
                          voiceOff={!settings.geminiVoice}
                        />
                      )}
                    </span>
                    <button
                      type="button"
                      className="btn-small"
                      onClick={handleNextSection}
                      disabled={activePosition >= entryCount - 1}
                      title="Next section (Alt+↓, hold to go faster)"
                      aria-keyshortcuts="Alt+ArrowDown"
                    >
                      Next →
                    </button>
                  </div>

                  {activeRef ? (
                    <ReferenceGraphic
                      key={activeRef.id}
                      rg={activeRef}
                      position={activeRefIndex + 1}
                      total={referenceGraphics.length}
                      imageUrl={
                        activeRef.imageId
                          ? allImages[activeRef.imageId] ?? null
                          : null
                      }
                      generating={!!generatingRefIds[activeRef.id]}
                      planning={!!planningRefIds[activeRef.id]}
                      trashCount={trashCount}
                      disabled={!apiKey.trim()}
                      onRemove={handleRemoveRefGraphic}
                      onUpdateLabel={handleUpdateRefLabel}
                      onUpdateKind={handleUpdateRefKind}
                      onUpdateCaption={handleUpdateRefCaption}
                      onGenerate={handleGenerateRefGraphic}
                      onPlan={handlePlanRefGraphic}
                      onRequestUpload={(id) =>
                        setUploadRequest({ kind: "ref", id })
                      }
                      onTakeFromTrash={(id) =>
                        handleTakeFromTrash({ rgId: id })
                      }
                      onImageShown={handleImageShown}
                    />
                  ) : activeSection.type === "markdown" ? (
                    <MarkdownSection
                      key={activeSection.id}
                      index={activeIndex}
                      editedAt={activeSection.editedAt}
                      content={activeSection.content}
                      onContentChange={(val) =>
                        updateSectionField(activeSection.id, "content", val)
                      }
                      onRemove={() => handleRemoveSection(activeSection.id)}
                      onMoveUp={
                        activeIndex > 0
                          ? () => moveSection(activeSection.id, -1)
                          : null
                      }
                      onMoveDown={
                        activeIndex < sections.length - 1
                          ? () => moveSection(activeSection.id, 1)
                          : null
                      }
                    />
                  ) : (
                    <Illustration
                      key={activeSection.id}
                      index={activeIndex}
                      editedAt={activeSection.editedAt}
                      caption={activeSection.caption}
                      imageUrl={
                        activeSection.imageId
                          ? allImages[activeSection.imageId] ?? null
                          : null
                      }
                      generating={!!generatingSections[activeSection.id]}
                      planning={!!planningSections[activeSection.id]}
                      onCaptionChange={(val) =>
                        updateSectionField(activeSection.id, "caption", val)
                      }
                      onGenerateIllustration={(textModel, imageModel) =>
                        handleGenerateIllustration(
                          activeSection.id,
                          textModel,
                          imageModel
                        )
                      }
                      onPlanIllustration={(textModel) =>
                        handlePlanIllustration(activeSection.id, textModel)
                      }
                      onRequestUpload={() =>
                        setUploadRequest({
                          kind: "page",
                          sectionId: activeSection.id,
                        })
                      }
                      onTakeFromTrash={() =>
                        handleTakeFromTrash({ sectionId: activeSection.id })
                      }
                      trashCount={trashCount}
                      onImageShown={() => handleImageShown(activeSection.id)}
                      onRemove={() => handleRemoveSection(activeSection.id)}
                      onMoveUp={
                        activeIndex > 0
                          ? () => moveSection(activeSection.id, -1)
                          : null
                      }
                      onMoveDown={
                        activeIndex < sections.length - 1
                          ? () => moveSection(activeSection.id, 1)
                          : null
                      }
                    />
                  )}
                </div>
              )}

              {/* Export */}
              <ExportButtons story={story} />
            </>
          )}

          {importNote && (
            <div className="import-banner" role="status">
              {importNote}
              <button
                type="button"
                className="btn-small"
                onClick={() => setImportNote(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          {error && (
            <div className="error-banner" role="alert">
              <strong>Error:</strong> {error.message}
              {/* A one-line failure that has more to it says so, rather than
                  leaving the grown-up to guess what Gemini meant by it. */}
              {error.details && (
                <button
                  type="button"
                  className="btn-small"
                  onClick={() => setErrorDetailsOpen(true)}
                >
                  What happened?
                </button>
              )}
              <button
                type="button"
                className="btn-small"
                onClick={() => setError(null)}
              >
                Dismiss
              </button>
            </div>
          )}
        </main>
      </div>

      {/* A letter to find while the model draws. It floats over the page
          rather than covering it: the story stays readable and usable, and
          the picture can be watched as it lands. */}
      {waitGame.on && (
        <WaitingGame
          key={settings.waitingGame}
          game={settings.waitingGame}
          countSteps={settings.countSteps}
          visible={waitGame.visible}
          leaving={waitGame.leaving}
          freePlay={freePlay}
          onHide={handleHideWaitGame}
          onClose={waitGame.close}
        />
      )}

      {/* Which game the wait plays, and anything else a grown-up can change */}
      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          onChange={handleChangeSettings}
          onPlay={handleFreePlay}
          onClose={handleCloseSettings}
          drive={drive}
          stories={storyList}
        />
      )}

      {/* Trying voices out, on any words */}
      {voiceSandboxOpen && (
        <VoiceSandbox
          apiKey={apiKey}
          acting={acting}
          pageText={activeSection ? spokenText(activeSection) : ""}
          storyTitle={story?.title}
          onUse={story ? handleVoiceActingChange : null}
          onClose={handleCloseVoiceSandbox}
        />
      )}

      {/* A file from outside: dropped, pasted, or picked */}
      {uploadBoxProps && (
        <UploadDropzone
          {...uploadBoxProps}
          onFiles={handleUploadFiles}
          onClose={closeUpload}
        />
      )}

      {/* The reply behind a failure, for whoever wants to know why */}
      {error?.details && errorDetailsOpen && (
        <ErrorDetailsModal
          details={error.details}
          onClose={() => setErrorDetailsOpen(false)}
        />
      )}

      {/* Plan approval modal, for a page or a reference picture */}
      {illustrationPlan && (
        <IllustrationPlanModal
          plan={illustrationPlan}
          title={
            illustrationPlan.rgId
              ? "Review Reference Plan"
              : "Review Illustration Plan"
          }
          targetLabel={planTargetLabel}
          notice={illustrationPlan.notice}
          candidates={planCandidates}
          onApprove={handleApprovePlan}
          onCancel={handleCancelPlan}
        />
      )}

      {/* Pictures taken out of a story, waiting to be put back or emptied */}
      {trashOpen && (
        <TrashBin
          items={trashItems}
          loading={trashLoading}
          busyId={trashBusyId}
          dialogOpen={!!confirm}
          pickLabel={trashPickLabel}
          onUse={handleUseTrashedPicture}
          onDeleteForever={handleRequestDestroyTrashed}
          onEmpty={handleRequestEmptyTrash}
          onClose={handleCloseTrash}
        />
      )}

      {/* Confirmation for the destructive actions that can actually lose work */}
      {confirm && (
        <ConfirmDialog
          {...confirmProps(confirm)}
          onConfirm={handleAcceptConfirm}
          onCancel={handleCancelConfirm}
        />
      )}

      {/* Undo window after a deletion */}
      {undo && (
        <UndoToast
          key={undo.undoId}
          message={undo.message}
          onUndo={handleUndo}
          onDismiss={handleDismissUndo}
        />
      )}
    </div>
  );
}
