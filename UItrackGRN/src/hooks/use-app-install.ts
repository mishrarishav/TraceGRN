import { createContext, useContext } from "react";

export const InstallContext = createContext<{
  installed: boolean;
  busy: boolean;
  canPrompt: boolean;
  install: () => Promise<void>;
} | null>(null);

export function useAppInstall() {
  const value = useContext(InstallContext);
  if (!value) throw new Error("useAppInstall requires AppInstallProvider");
  return value;
}
