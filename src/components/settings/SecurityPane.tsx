import "./SecurityPane.css";
import { useStore } from "../../store";
import { api } from "../../lib/api";
import { when } from "../../lib/time";
import { COPY } from "../../lib/platform";
import { DEFAULT_LEVEL } from "../../types";
import { LevelSelect } from "../LevelPicker";
import { useLowerLevel, type PassKind } from "../AuthDialog";
import { SetItem, WARNINGS } from "../ConnFields";

/** Settings › Security: the default level for new connections, the passphrase, the app-wide warnings */
export function SecurityPane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  const passSet = useStore((st) => st.pass.set);
  const level = s.defaultLevel ?? DEFAULT_LEVEL;
  // lowering the default from Strict asks for the passphrase, as lowering a connection does
  const lower = useLowerLevel();

  return (
    <div className="set-pane">
      <h3>Security</h3>
      <div className="set-list">
        <SetItem label="Default security level for new connections" desc="Existing connections keep their own" htmlFor="sec-level">
          <LevelSelect
            id="sec-level"
            value={level}
            passHint="Set a passphrase below first"
            onChange={(v) => (level === "strict" && v !== "strict" && passSet ? lower({ defaults: true, to: v, submit: (a) => set({ defaultLevel: v }, a) }) : void set({ defaultLevel: v }))}
          />
        </SetItem>
      </div>
      <PassphraseManager />
      <h3 className="cx-h">
        Warnings <span className="cx-h-note">For every connection that does not set its own</span>
      </h3>
      <div className="set-list">
        {WARNINGS.map(([k, key, label, desc]) => (
          <SetItem key={k} label={label} desc={desc} htmlFor={`sec-warn-${k}`}>
            <input id={`sec-warn-${k}`} className="switch" type="checkbox" role="switch" checked={s[key] !== false} onChange={(e) => void set({ [key]: e.target.checked ? undefined : false })} />
          </SetItem>
        ))}
      </div>
    </div>
  );
}

/** The passphrase, one for the whole app: set, change, disable, or reset with macOS authentication. Managed only here. */
function PassphraseManager() {
  const s = useStore((st) => st.settings);
  const pass = useStore((st) => st.pass);
  const set = useStore((st) => st.setSettings);
  // each opens over Settings; once it worked, the store and the passphrase's state are read again
  const openPass = (kind: PassKind) =>
    useStore.getState().pushModal({
      kind: "passphrase",
      pass: kind,
      onDone: async (k) => {
        if (k === "reset") await set({ passphraseResetAt: Date.now() });
        if (k === "disable") {
          // the backend turned every connection's protection off
          await set({ passphraseResetAt: undefined });
          await useStore.getState().refreshConns();
        }
        await refreshPass();
      },
    });
  const refreshPass = async () => useStore.setState({ pass: await api.passphraseStatus() });
  // only macOS can reset a forgotten passphrase in the app; elsewhere the row says where to remove it instead
  const canReset = pass.resetAvailable || !COPY.forgotNote;

  return (
    <>
      <div className="set-list">
        <div className="set-item set-item--pass">
          <div className="set-text">
            <span className="set-label">Passphrase</span>
            <span className="desc">
              {pass.set ? `Set, in ${COPY.store}` : "Not set. With one, the statements you pick ask for it before they run"}
              {/* a reset cannot be prevented (the Mac's owner can always do it), so it is never silent */}
              {pass.set && canReset && s.passphraseResetAt && <span className="pass-reset"> Reset with Touch ID or your login password {when(s.passphraseResetAt)}.</span>}
            </span>
            {pass.set &&
              (canReset ? (
                <button type="button" className="pass-forgot" onClick={() => openPass("reset")}>
                  Forgot passphrase?
                </button>
              ) : (
                <span className="pass-forgot-note" title={COPY.forgotNoteTitle ?? undefined}>
                  {COPY.forgotNote}
                </span>
              ))}
          </div>
          {pass.set ? (
            <div className="set-ctl" data-pass="set">
              <button type="button" className="btn" onClick={() => openPass("change")}>
                Change passphrase
              </button>
              <button type="button" className="btn btn--danger" onClick={() => openPass("disable")}>
                Disable passphrase
              </button>
            </div>
          ) : (
            <div className="set-ctl" data-pass="none">
              <button type="button" className="btn" onClick={() => openPass("new")}>
                Set passphrase
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
