import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fileLimit } from "../../../shared/reader-sources";
import { fileTypes, localText, readFile, takeShare, textTypes } from "./files";

type InputRef = React.RefObject<HTMLInputElement | null>;
type Props = {
  fileInput: InputRef;
  camera: InputRef;
  shared: string;
  canConvert: boolean;
  text: string;
  busy: boolean;
  setBusy: (message: string) => void;
  onRead: (text: string) => void;
};

export function FilePicker({ fileInput, camera, shared, canConvert, text, busy, setBusy, onRead }: Props) {
  const [file, setFile] = useState<File>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const loaded = useRef(false);
  const selectFile = useCallback(
    (chosen?: File) => {
      if (!chosen) return;
      if (!chosen.size || chosen.size > fileLimit) {
        setError("Choose a nonempty file up to 8 MB.");
        return;
      }
      if (!localText(chosen) && !canConvert) {
        setError("This edition accepts plain text files. You can paste an excerpt too.");
        return;
      }
      setStatus("");
      setFile(chosen);
      setError("");
    },
    [canConvert],
  );
  useEffect(() => {
    if (!shared || loaded.current) return;
    loaded.current = true;
    const values = new URLSearchParams(shared.slice(1));
    const id = values.get("attachment");
    if (values.has("shareError")) setError("Couldn’t open the shared file. Choose Upload to add a file up to 8 MB.");
    if (id)
      void takeShare(id)
        .then((f) => {
          selectFile(f);
          if (values.has("multiple")) setStatus("Only the first attachment was selected.");
        })
        .catch(() => setError("That shared file expired. Choose Upload to select it again."));
  }, [shared, selectFile]);
  async function convert() {
    if (!file) return;
    if (
      text.trim() &&
      text !== new URLSearchParams(shared.slice(1)).get("inbox") &&
      !window.confirm("Replace this draft with text from the file?")
    )
      return;
    setError("");
    setStatus("");
    setBusy("Reading your file…");
    try {
      const data = await readFile(file);
      if (!data.text?.trim()) throw Error();
      onRead(data.text);
      setStatus(
        (data.truncated ? "Showing the first 80,000 characters. " : "") +
          "Check the text from " +
          file.name +
          " before saving. Conversions can contain errors.",
      );
      setFile(undefined);
    } catch (e) {
      setError(
        String(e).includes("429")
          ? "Cloud AI is paused or at its limit. You can paste an excerpt."
          : "Couldn’t read that file. For scans, try a clear photo of one page.",
      );
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <input
        aria-label="Choose a file"
        hidden
        type="file"
        ref={fileInput}
        accept={canConvert ? fileTypes : textTypes}
        onChange={(e) => {
          selectFile(e.currentTarget.files?.[0]);
          e.currentTarget.value = "";
        }}
      />
      <input
        aria-label="Take a photo"
        hidden
        type="file"
        ref={camera}
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          selectFile(e.currentTarget.files?.[0]);
          e.currentTarget.value = "";
        }}
      />
      {file && (
        <div className="source-inset">
          <div className="spread">
            <strong>{file.name}</strong>
            <button type="button" disabled={!!busy} aria-label="Remove file" onClick={() => setFile(undefined)}>
              <X />
            </button>
          </div>
          <small>
            {localText(file)
              ? "This text file opens on your device."
              : "Cloudflare will process this file. Check the result before saving. Primer keeps only the passage you save."}
          </small>
          <button type="button" className="under" disabled={!!busy} onClick={convert}>
            {file.type.startsWith("audio/") ? "Transcribe recording" : "Read file"}
          </button>
        </div>
      )}
      {status && <small role="status">{status}</small>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
