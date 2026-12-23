import { useEffect, useState } from "react";
import { Outlet, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { AppLayout } from "@/components/layout/AppLayout";
import { ScanAlert } from "@/components/common/ScanAlert";
import { playScanSound } from "@/lib/scan-sound";
import { isAuthenticated, SESSION_EXPIRED, sessionId } from "@/services/api";

export const Route = createFileRoute("/_shell")({
  component: ShellLayout,
});

function ShellLayout() {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [allowed, setAllowed] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!isAuthenticated()) {
      void navigate({ to: "/login", replace: true });
      return;
    }
    const session = sessionId();
    const onExpired = () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SESSION_EXPIRED, onExpired);
      if (router.state.location.pathname.replace(/\/$/, "").endsWith("/issue")) {
        sessionStorage.setItem("trackgrn-return-to-issue", "1");
        playScanSound(false);
      }
      setExpired(true);
      queryClient.clear();
    };
    const onStorage = () => {
      if (!isAuthenticated() || sessionId() !== session) onExpired();
    };
    window.addEventListener(SESSION_EXPIRED, onExpired, { once: true });
    window.addEventListener("storage", onStorage);
    setAllowed(true);
    return () => {
      window.removeEventListener(SESSION_EXPIRED, onExpired);
      window.removeEventListener("storage", onStorage);
    };
  }, [navigate, queryClient, router]);

  if (expired) {
    return (
      <ScanAlert
        problem={{
          title: "Session expired",
          message:
            "Sign in again to continue. Check Issued Materials before rescanning any pending packs.",
        }}
        onContinue={() => void navigate({ to: "/login", replace: true })}
      />
    );
  }
  if (!allowed) return null;
  return (
    <AppLayout>
      <Outlet />
    </AppLayout>
  );
}
