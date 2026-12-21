import { useState } from "react";

export default function ApiKeyInput({ apiKey, onApiKeyChange, onSaveKey, saved }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="api-key-section">
      <label htmlFor="api-key">Gemini API Key</label>
      <div className="api-key-row">
        <input
          id="api-key"
          // Never type="password": a password box makes the browser's
          // password manager treat the page as a login, take the nearest
          // text box (the story filter) for the username, and offer to save
          // the pair. The dots are drawn with CSS instead.
          type="text"
          className={visible ? undefined : "is-masked"}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
          value={apiKey}
          onChange={(e) => onApiKeyChange(e.target.value)}
          placeholder="Paste your Gemini API key here"
        />
        <button
          type="button"
          className="btn-small"
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? "Hide" : "Show"}
        </button>
        <button
          type="button"
          className="btn-small btn-save-key"
          onClick={onSaveKey}
          disabled={!apiKey.trim()}
        >
          {saved ? "✓ Saved" : "💾 Save Key"}
        </button>
      </div>
      <p className="hint">
        Get a free key at{" "}
        <a
          href="https://aistudio.google.com/app/apikey"
          target="_blank"
          rel="noopener noreferrer"
        >
          Google AI Studio
        </a>
        . Click &ldquo;Save Key&rdquo; to persist it in your browser.
      </p>
    </div>
  );
}
