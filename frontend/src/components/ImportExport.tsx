import { useRef, useState } from "react";
import { api, type ImportResult } from "../api";

/** Hands a Blob to the browser as a download, then releases the object URL. */
function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function ImportExport({ onImported }: { onImported: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportCsv() {
    setBusy("export");
    setError(null);
    try {
      const { blob, filename } = await api.exportCsv();
      saveBlob(blob, filename);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not export");
    } finally {
      setBusy(null);
    }
  }

  async function importCsv(file: File) {
    setBusy("import");
    setError(null);
    setResult(null);
    try {
      setResult(await api.importCsv(await file.text()));
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import that file");
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = ""; // let the same file be picked again
    }
  }

  return (
    <div className="import-export">
      <div className="row">
        <button onClick={() => void exportCsv()} disabled={busy !== null}>
          {busy === "export" ? "Exporting…" : "Export CSV"}
        </button>
        <button onClick={() => fileInput.current?.click()} disabled={busy !== null}>
          {busy === "import" ? "Importing…" : "Import CSV"}
        </button>
        <input ref={fileInput} type="file" accept=".csv,text/csv" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCsv(f); }} />
      </div>

      {error && <p className="error small">{error}</p>}

      {result && (
        <div className="import-result small">
          <p>
            <strong>Imported {result.imported}</strong>
            {result.skipped > 0 && <> · skipped {result.skipped}</>}
          </p>
          {result.errors.length > 0 && (
            <details>
              <summary>What was wrong ({result.errors.length})</summary>
              <ul>
                {result.errors.slice(0, 20).map((e, i) => (
                  <li key={i}>Line {e.row}{e.field && <> · <code>{e.field}</code></>} · {e.message}</li>
                ))}
                {result.errors.length > 20 && <li className="muted">…and {result.errors.length - 20} more</li>}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
