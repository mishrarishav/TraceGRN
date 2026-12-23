import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ScanProblem } from "@/components/common/ScanAlert";
import { completeLabel, extractLabelUid } from "@/lib/label-scan";
import { playScanSound, prepareScanSound } from "@/lib/scan-sound";
import {
  ApiError,
  isAuthenticated,
  issueMaterial,
  scanErrorMessage,
  scanLabel,
  sessionId,
} from "@/services/api";
import type { MaterialLabel } from "@/types";

interface IssuedConfirmation {
  label: MaterialLabel;
  station: string;
  quantity: number;
  remaining: number;
  uom: string;
}

type Scan = { code: string | null; station: string };

function failureProblem(error: unknown, posting: boolean): ScanProblem {
  const code = error instanceof ApiError ? error.problem?.code : undefined;
  if (code) {
    return {
      title: code === "ALREADY_ISSUED" ? "Duplicate Found" : "Scan rejected",
      message: scanErrorMessage[code] ?? "This label cannot be issued.",
    };
  }
  if (posting && (!(error instanceof ApiError) || error.status >= 500)) {
    return {
      title: "Issue not confirmed",
      message: "Check Issued Materials before rescanning. The server may have recorded this pack.",
    };
  }
  return {
    title: posting ? "Issue failed" : "Scan failed",
    message: error instanceof ApiError ? error.message : "Check your connection and scan again.",
  };
}

export function useIssueScanner(station: string) {
  const queryClient = useQueryClient();
  const scannerRef = useRef<HTMLTextAreaElement>(null);
  const [scanCode, setScanCode] = useState("");
  const [lastIssued, setLastIssued] = useState<IssuedConfirmation | null>(null);
  const [problem, setProblem] = useState<ScanProblem | null>(null);
  const [pending, setPending] = useState(0);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const queue = useRef<Scan[]>([]);
  const running = useRef(false);
  const paused = useRef(false);
  const mounted = useRef(false);
  const timeout = useRef<number | undefined>(undefined);
  const buffer = useRef("");
  const lastInput = useRef(0);
  const burst = useRef(0);
  const operator = useRef(sessionId());
  const lastConfirmed = useRef("");

  function focus() {
    scannerRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    mounted.current = true;
    focus();
    return () => {
      mounted.current = false;
      queue.current = [];
      window.clearTimeout(timeout.current);
    };
  }, []);

  function clearInput() {
    window.clearTimeout(timeout.current);
    buffer.current = "";
    burst.current = 0;
    setScanCode("");
  }

  function active() {
    return mounted.current && isAuthenticated() && sessionId() === operator.current;
  }

  function pause(failure: ScanProblem) {
    paused.current = true;
    const skipped = queue.current.length + Number(!!buffer.current.trim());
    queue.current = [];
    clearInput();
    setLastIssued(null);
    setProblem({ ...failure, skipped });
    setSoundBlocked(!playScanSound(false));
  }

  // Keep the scanner focused while the network is busy. Only one pack can be
  // committed at a time, and a rejected pack stops all subsequent work.
  async function processScans() {
    if (running.current) return;
    running.current = true;
    let changed = false;
    try {
      while (active() && queue.current.length) {
        const { code, station: issueStation } = queue.current.shift()!;
        if (!code) {
          pause({ title: "Invalid scan", message: "Label ID not found. Scan one complete label." });
          return;
        }
        if (lastConfirmed.current === code) {
          pause({
            title: "Duplicate Found",
            message: scanErrorMessage.ALREADY_ISSUED,
            label: code,
          });
          return;
        }
        let posting = false;
        try {
          const result = await scanLabel(code, "issue");
          if (!active()) return;
          if (!result.ok) {
            pause({
              title: result.error === "ALREADY_ISSUED" ? "Duplicate Found" : "Scan rejected",
              message: scanErrorMessage[result.error] ?? "This label cannot be issued.",
              label: code,
            });
            return;
          }
          if (result.label?.labelUid !== code) {
            pause({
              title: "Scan failed",
              message: "The returned label ID does not match.",
              label: code,
            });
            return;
          }
          posting = true;
          const issued = await issueMaterial(code, issueStation);
          if (!issued?.ok || !Number.isFinite(issued.remaining))
            throw new Error("Invalid issue result");
          changed = true;
          if (!active()) return;
          lastConfirmed.current = code;
          setLastIssued({ ...issued, label: result.label, station: issueStation });
          setSoundBlocked(!playScanSound(true));
          setPending(queue.current.length);
        } catch (failure) {
          if (posting) changed = true;
          if (active()) pause({ ...failureProblem(failure, posting), label: code });
          return;
        }
      }
    } finally {
      running.current = false;
      if (mounted.current) setPending(0);
      if (changed) {
        void queryClient.invalidateQueries({ queryKey: ["labels"] });
        void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      }
    }
  }

  function enqueue(code: string | null) {
    if (paused.current || !buffer.current.trim() || !active() || !station) return;
    prepareScanSound();
    clearInput();
    queue.current.push({ code, station });
    setPending(queue.current.length + Number(running.current));
    focus();
    void processScans();
  }

  function submitScan() {
    enqueue(extractLabelUid(buffer.current));
  }

  function onInput(value: string, composing: boolean) {
    if (paused.current) return;
    window.clearTimeout(timeout.current);
    prepareScanSound();
    const now = performance.now();
    const added = value.length - buffer.current.length;
    burst.current = added > 0 ? (now - lastInput.current < 85 ? burst.current : 0) + added : 0;
    lastInput.current = now;
    // Two suffix-free scanner bursts can arrive inside the same idle window.
    const adjacent = /^(LBL-[A-F0-9]{32})(LBL-.*)$/i.exec(value);
    if (!composing && adjacent && buffer.current.startsWith(adjacent[1]!)) {
      enqueue(adjacent[1]!.toUpperCase());
      value = adjacent[2]!;
    }
    buffer.current = value;
    setScanCode(value);
    if (composing || !value.trim()) return;
    if (completeLabel(value)) {
      timeout.current = window.setTimeout(submitScan, 140);
    } else if (burst.current >= 3 && !/^LBL-[0-9]{8}$/i.test(value.trim())) {
      // Invalid or truncated bursts never send a partial ID to the issue endpoint.
      timeout.current = window.setTimeout(() => enqueue(null), 900);
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Tab")) return;
    const value = buffer.current;
    if (!value.trim()) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    // Legacy QR codes contain multiple lines with the label ID at the end.
    if (
      !extractLabelUid(value) &&
      /^GRN Number\s*:/i.test(value.trim()) &&
      !/Label (ID|UID)\s*:/i.test(value)
    ) {
      if (event.key === "Tab") {
        event.preventDefault();
        onInput(value + "\n", false);
      }
      return;
    }
    event.preventDefault();
    submitScan();
  }

  function resume() {
    paused.current = false;
    focus();
  }

  return {
    scannerRef,
    scanCode,
    onInput,
    onKeyDown,
    submitScan,
    pending,
    lastIssued,
    problem,
    acknowledge: () => setProblem(null),
    resume,
    soundBlocked,
    enableSound: () => {
      prepareScanSound();
      setSoundBlocked(false);
      focus();
    },
  };
}
