import { useStore, type Modal } from "../store";
import { SettingsModal } from "./SettingsModal";
import { CollInfoModal, KeyInfoModal } from "./InfoModals";
import { AboutModal } from "./AboutModal";
import { AuthDialog, PassphraseDialog } from "./AuthDialog";
import { ConfirmAsk, GuardAsk, PromptAsk, SaveQueryAsk } from "./Ask";
import { TaskManagerModal } from "./TaskManager";
import { ConnectModal } from "./ConnectModal";
import { ImportModal } from "./ImportModal";
import { QuickOpen } from "./QuickOpen";
import { DdlDialog } from "./DdlDialog";
import { CsvImport } from "./CsvImport";
import { ExportConns } from "./ExportConns";
import { ImportConns } from "./ImportConns";

/**
 * The store's open dialogs, the last on top (an ask over Settings or the connection dialog). Each is keyed by its seq,
 * so one opened again (Read again, Import from clipboard in the form) starts over. Escape closes the top one (Dialog).
 */
export function Modals() {
  const modals = useStore((s) => s.modals);
  return (
    <>
      {modals.map(({ seq, m }) => (
        // a guard's ask closed this way was not approved: closeModal tells whoever waits on its answer
        <One key={seq} m={m} onClose={() => useStore.getState().closeModal(seq)} />
      ))}
    </>
  );
}

function One({ m, onClose }: { m: Modal; onClose: () => void }) {
  switch (m.kind) {
    case "confirm":
      return <ConfirmAsk m={m} onClose={onClose} />;
    case "prompt":
      return <PromptAsk m={m} onClose={onClose} />;
    case "saveQuery":
      return <SaveQueryAsk tabId={m.tabId} onClose={onClose} />;
    case "connect":
      return <ConnectModal conn={m.conn} group={m.group} imported={m.imported} onClose={onClose} />;
    case "settings":
      return <SettingsModal section={m.section} onClose={onClose} />;
    case "guard":
      return <GuardAsk m={m} onClose={onClose} />;
    case "lower":
    case "lowerDefault":
    case "unlock":
      return <AuthDialog ask={m} onClose={onClose} />;
    case "passphrase":
      return (
        <PassphraseDialog
          kind={m.pass}
          onClose={onClose}
          onDone={(k) => {
            onClose();
            m.onDone(k);
          }}
        />
      );
    case "about":
      return <AboutModal onClose={onClose} />;
    case "collInfo":
      return <CollInfoModal m={m} onClose={onClose} />;
    case "keyInfo":
      return <KeyInfoModal m={m} onClose={onClose} />;
    case "tasks":
      return <TaskManagerModal onClose={onClose} />;
    case "import":
      return <ImportModal result={m.result} onClose={onClose} />;
    case "quickopen":
      return <QuickOpen actions={m.actions} onClose={onClose} />;
    case "ddl":
      return <DdlDialog m={m} onClose={onClose} />;
    case "csvImport":
      return <CsvImport m={m} onClose={onClose} />;
    case "exportConns":
      return <ExportConns ids={m.ids} title={m.title} onClose={onClose} />;
    case "importConns":
      return <ImportConns path={m.path} read={m.read} onClose={onClose} />;
  }
}
