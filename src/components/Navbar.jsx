import { backupState, BACKUP_GLYPH } from "../driveBackup/backupState";
import StoryPicker from "./StoryPicker";

export default function Navbar({
  ref,
  stories,
  activeStoryId,
  onSelectStory,
  onNewStory,
  onDeleteStory,
  onLoadExample,
  loadingExample,
  onRequestImport,
  importing,
  onOpenTrash,
  trashCount,
  onOpenSettings,
  onOpenVoiceSandbox,
  driveStatus,
  driveRecords,
  unsavedStoryId,
}) {
  return (
    // The ref is how App measures the sticky bar: everything that scrolls
    // something into view has to know how much of the top it covers.
    <nav className="navbar" ref={ref}>
      <span className="navbar-brand">📖 Story Maker</span>

      <div className="navbar-stories">
        {/* With the backup on, each title gets a glyph: ✅ on Drive and
            checked, ⏳ waiting to go up, ❌ a file on Drive differs. A story
            this browser refused to save gets ❗ whatever Drive says: what
            Drive holds is not what is on screen. */}
        <StoryPicker
          stories={stories}
          activeStoryId={activeStoryId}
          onSelect={onSelectStory}
          glyphFor={(s) =>
            s.id === unsavedStoryId
              ? "❗ "
              : driveRecords
                ? `${BACKUP_GLYPH[backupState(s, driveRecords[s.id])]} `
                : ""
          }
        />

        <button type="button" className="btn-small" onClick={onNewStory}>
          + New Story
        </button>

        <button
          type="button"
          className="btn-small"
          onClick={onLoadExample}
          disabled={loadingExample}
          title="Load a pre-made example story for testing"
        >
          {loadingExample ? "Loading…" : "📋 Example"}
        </button>

        <button
          type="button"
          className="btn-small"
          disabled={importing}
          onClick={onRequestImport}
          title="Load story ZIPs previously downloaded from Export — drop them in, paste them, or pick them"
        >
          {importing ? "Importing…" : "📥 Import"}
        </button>

        <button
          type="button"
          className="btn-small"
          onClick={onOpenTrash}
          title="Pictures removed from a story wait here until you empty the trash"
        >
          🗑️ Trash
          {trashCount > 0 && (
            <span className="trash-count-badge">{trashCount}</span>
          )}
        </button>

        {activeStoryId && (
          <button
            type="button"
            className="btn-small btn-danger"
            onClick={onDeleteStory}
          >
            🗑️ Delete story
          </button>
        )}

        <button
          type="button"
          className="btn-small"
          onClick={onOpenVoiceSandbox}
          title="Try Gemini's voices: pick one, say how it should read, and hear it"
        >
          🎛️ Voices
        </button>

        <button
          type="button"
          className="btn-small"
          onClick={onOpenSettings}
          title="Choose which game is played while a picture is being made, and whether stories are backed up to Google Drive"
        >
          ⚙️ Settings
          {/* A small cloud says the stories are being backed up to Drive, and goes
              amber or red when Google wants something from a grown-up. */}
          {driveStatus && driveStatus !== "off" && driveStatus !== "unconfigured" && (
            <span
              className={`drive-indicator drive-indicator-${driveStatus}`}
              aria-label={`Google Drive: ${driveStatus}`}
            >
              ☁️
            </span>
          )}
        </button>
      </div>
    </nav>
  );
}
