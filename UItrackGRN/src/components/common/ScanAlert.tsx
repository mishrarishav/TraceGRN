import { AlertTriangle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface ScanProblem {
  title: string;
  message: string;
  label?: string;
  skipped?: number;
}

export function ScanAlert({
  problem,
  onContinue,
  onClosed,
}: {
  problem: ScanProblem | null;
  onContinue: () => void;
  onClosed?: () => void;
}) {
  return (
    <AlertDialog open={!!problem}>
      <AlertDialogContent
        className="w-[calc(100%-2rem)] max-w-sm gap-4 rounded-2xl p-6 text-center data-[state=closed]:animate-none"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          // A trailing scanner Enter must not acknowledge a warning.
          event.preventDefault();
          (event.target as HTMLElement).focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed?.();
        }}
      >
        <div className="mx-auto rounded-full bg-destructive/10 p-3 text-destructive">
          <AlertTriangle className="size-7" />
        </div>
        <div className="space-y-2">
          <AlertDialogTitle className="text-xl">{problem?.title}</AlertDialogTitle>
          <AlertDialogDescription className="text-base text-foreground">
            {problem?.message}
          </AlertDialogDescription>
          {problem?.label && (
            <p className="break-all rounded-md bg-muted px-2 py-2 font-mono text-xs">
              {problem.label}
            </p>
          )}
          {!!problem?.skipped && (
            <p className="text-sm font-medium text-destructive">
              {problem.skipped} {problem.skipped === 1 ? "later scan was" : "later scans were"}{" "}
              skipped. Rescan after Continue.
            </p>
          )}
        </div>
        <AlertDialogAction className="h-12 text-base" onClick={onContinue}>
          Continue
        </AlertDialogAction>
      </AlertDialogContent>
    </AlertDialog>
  );
}
