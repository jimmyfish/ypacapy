import { useEffect } from "react";
import { useStore } from "../store";
import { SettingsModal } from "./SettingsModal";
import { CollInfoModal, KeyInfoModal } from "./InfoModals";
import { AboutModal } from "./AboutModal";
import { AuthDialog } from "./AuthDialog";
import { ConfirmAsk, GuardAsk, PromptAsk, SaveQueryAsk } from "./Ask";
import { AlterColumnsAsk } from "./ColumnEditor";
import { TaskManagerModal } from "./TaskManager";
import { ConnectModal } from "./ConnectModal";
import { ImportModal } from "./ImportModal";

/** The one modal open at a time, by its kind; Escape closes it. */
export function Modals() {
  const modal = useStore((s) => s.modal);
  // a guard's ask closed this way was not approved: openModal tells whoever waits on its answer
  const close = () => useStore.getState().openModal(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!modal) return null;
  switch (modal.kind) {
    case "confirm":
      return <ConfirmAsk m={modal} onClose={close} />;
    case "prompt":
      return <PromptAsk m={modal} onClose={close} />;
    case "saveQuery":
      return <SaveQueryAsk tabId={modal.tabId} onClose={close} />;
    case "connect":
      return <ConnectModal conn={modal.conn} group={modal.group} imported={modal.imported} onClose={close} />;
    case "settings":
      return <SettingsModal section={modal.section} onClose={close} />;
    case "guard":
      return <GuardAsk m={modal} onClose={close} />;
    case "alterColumns":
      return <AlterColumnsAsk m={modal} onClose={close} />;
    case "lower":
      return <AuthDialog kind="lower" connName={modal.connName} engine={modal.engine} to={modal.to} touch={modal.touch} submit={modal.submit} onClose={close} />;
    case "about":
      return <AboutModal onClose={close} />;
    case "collInfo":
      return <CollInfoModal m={modal} onClose={close} />;
    case "keyInfo":
      return <KeyInfoModal m={modal} onClose={close} />;
    case "tasks":
      return <TaskManagerModal onClose={close} />;
    case "import":
      return <ImportModal result={modal.result} onClose={close} />;
  }
}

