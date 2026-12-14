import { Download } from "lucide-react";
import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let available: InstallEvent | undefined;
function update() {
  window.dispatchEvent(new Event("primer-install"));
}
// Listen at bootstrap. The reader route may mount long after browser eligibility.
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  available = event as InstallEvent;
  update();
});
window.addEventListener("appinstalled", () => {
  available = undefined;
  update();
});
export function Install() {
  const [prompt, setPrompt] = useState(available);
  const [installed, setInstalled] = useState(() => matchMedia("(display-mode: standalone)").matches);
  const [show, explain] = useState(false);
  useEffect(() => {
    const refresh = () => setPrompt(available);
    const done = () => setInstalled(true);
    window.addEventListener("primer-install", refresh);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("primer-install", refresh);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  if (installed) return null;
  return (
    <div className="install">
      <button
        type="button"
        className="under"
        onClick={async () => {
          if (!prompt) {
            explain(!show);
            return;
          }
          available = undefined;
          update();
          try {
            await prompt.prompt();
            if ((await prompt.userChoice).outcome === "accepted") setInstalled(true);
          } catch {
            explain(true);
          }
        }}
      >
        <Download /> Install Primer
      </button>
      {show && (
        <small>
          Open Primer in your phone’s browser and sign in. In Chrome, open the menu and choose Add to Home screen, then
          Install. In Safari use Share, then Add to Home Screen. If you’re in another app, open the link in your browser
          first.
        </small>
      )}
    </div>
  );
}
