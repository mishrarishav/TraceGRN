import { useEffect, useState, type ReactNode } from "react";
import { InstallContext } from "@/hooks/use-app-install";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    trackGrnInstallPrompt?: InstallPromptEvent;
  }
}

function installSteps() {
  const agent = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) {
    return [
      "Open TrackGRN in Safari and tap Share.",
      "Choose Add to Home Screen.",
      "Turn on Open as Web App if shown, then tap Add.",
    ];
  }
  if (/Android/i.test(agent)) {
    return [
      "Open TrackGRN in Chrome and tap the three-dot menu.",
      "Choose Add to Home screen or Install app.",
      "Tap Install to confirm.",
    ];
  }
  if (/Safari/.test(agent) && !/Chrome|Chromium/.test(agent)) {
    return ["In Safari, open the File menu.", "Choose Add to Dock, then click Add."];
  }
  return [
    "Open TrackGRN in Chrome or Edge and click the install icon in the address bar.",
    "You can also find Install TrackGRN under Apps or Cast, save, and share in the browser menu.",
    "Click Install to confirm.",
  ];
}

// Keep the browser's single-use prompt across sign-in and route changes.
export function AppInstallProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)");
    const onInstalled = () => {
      delete window.trackGrnInstallPrompt;
      setInstalled(true);
      setPrompt(null);
      setShowHelp(false);
    };
    const capture = (event: Event) => {
      event.preventDefault();
      delete window.trackGrnInstallPrompt;
      setPrompt(event as InstallPromptEvent);
    };
    if (window.trackGrnInstallPrompt) capture(window.trackGrnInstallPrompt);
    if (standalone.matches || ("standalone" in navigator && navigator.standalone)) onInstalled();
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (busy || installed) return;
    if (!prompt) {
      setShowHelp(true);
      return;
    }
    setPrompt(null);
    setShowHelp(false);
    setBusy(true);
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === "accepted") setInstalled(true);
    } catch {
      setShowHelp(true);
    } finally {
      setBusy(false);
    }
  }

  const canPrompt = !!prompt && !installed && !busy;
  return (
    <InstallContext.Provider value={{ installed, busy, canPrompt, install }}>
      {children}
      <Dialog open={showHelp && !installed} onOpenChange={setShowHelp}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-xl">
          <DialogHeader className="space-y-2 text-left">
            <DialogTitle>Install TrackGRN</DialogTitle>
            <DialogDescription>
              {canPrompt
                ? "TrackGRN is ready to install on this device."
                : "Use your browser to add TrackGRN to this device."}
            </DialogDescription>
          </DialogHeader>
          {canPrompt ? (
            <Button onClick={() => void install()}>Install App</Button>
          ) : showHelp ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed marker:text-primary">
              {installSteps().map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : null}
        </DialogContent>
      </Dialog>
    </InstallContext.Provider>
  );
}
