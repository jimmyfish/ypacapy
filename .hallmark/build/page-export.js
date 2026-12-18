  // Export and import connections (proposal): one block per state in one dialog. Buttons with data-xp-go step to the
  // state they lead to, as the app would; ticks count into Export and Import; a group's tick ticks its rows; the
  // switch shows the passphrase fields; eyes show a passphrase or an unlocked password.
  const xpBd = $(".exc-bd"), xpDlg = $(".dialog.exc"), xpToast = $("#exc-toast"), xpMenu = $("#exc-imp-menu");
  const xpToasts = JSON.parse($("#exc-toast-data").textContent);
  const xpBlocks = $$("[data-xp-st]");
  const xpCount = (blk) => {
    const go = $(".exc-go", blk);
    if (go) {
      const n = $$(".exc-row .exc-check:checked", blk).length, sw = $(".switch", blk);
      $$("[data-xp-gall]", blk).forEach((g) => {
        const rows = $$(`.exc-row [data-xp-g="${CSS.escape(g.dataset.xpGall)}"]`, blk), on = rows.filter((r) => r.checked).length;
        g.checked = on === rows.length; g.indeterminate = on > 0 && on < rows.length;
        $(`[data-xp-gn="${CSS.escape(g.dataset.xpGall)}"]`, blk).textContent = `${on} of ${rows.length}`;
      });
      const pass = $$(".exc-pass .field", blk), match = !sw.checked || (pass.length === 2 && pass[0].value && pass[0].value === pass[1].value);
      go.disabled = !n || !match;
      $(".exc-go-l", go).textContent = n ? `Export ${n} connection${n > 1 ? "s" : ""}…` : "Export…";
      sw.disabled = !n;
    }
    const save = $(".imp-save", blk);
    if (save && !save.closest(".exc-st").querySelector(".exc-unlock")) {
      const n = $$(".imp-check:checked", blk).length, l = $(".imp-save-l", blk);
      save.disabled = !n;
      l.textContent = n ? `Import ${n} connection${n > 1 ? "s" : ""}${l.dataset.xpSkip ? " without passwords" : ""}` : "Import";
    }
  };
  const xpEye = (b, on) => {
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", b.getAttribute("aria-label").replace(on ? /^Show/ : /^Hide/, on ? "Hide" : "Show"));
    $("use", b).setAttribute("href", on ? "#i-eye-off" : "#i-eye");
    if (b.matches("[data-auth-eye]")) { b.previousElementSibling.type = on ? "text" : "password"; return; }
    $$(".imp-sec", b.closest(".imp-pass")).forEach((s) => { s.textContent = on ? s.dataset.secret : "••••••••"; s.classList.toggle("shown", on); });
  };
  xpBlocks.forEach((blk) => {
    $$("[data-xp-gall]", blk).forEach((g) => g.addEventListener("change", () => {
      $$(`.exc-row [data-xp-g="${CSS.escape(g.dataset.xpGall)}"]`, blk).forEach((r) => { r.checked = g.checked; });
      xpCount(blk);
    }));
    $$(".imp-check", blk).forEach((c) => c.addEventListener("change", () => xpCount(blk)));
    $$(".exc-pass .field", blk).forEach((f) => f.addEventListener("input", () => xpCount(blk)));
    $$("[data-auth-eye], [data-imp-eye]", blk).forEach((b) => b.addEventListener("click", () => xpEye(b, b.getAttribute("aria-pressed") !== "true")));
    $$(".exc-what-btn", blk).forEach((b) => b.addEventListener("click", () => {
      const open = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", String(open)); $(`#${b.getAttribute("aria-controls")}`).hidden = !open;
    }));
    // the switch turns passwords on or off: the states for each are drawn, so it steps to the matching one
    $$(".exc-sw .switch", blk).forEach((s) => s.addEventListener("change", () => show(s.checked ? "x-pass" : "x-all")));
    $$(".exc-unlock", blk).forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); show($(".field", f).value === "correct-hose" ? "i-wrong" : "i-open"); }));
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-xp-go]"); if (!b || b.disabled) return;
    e.preventDefault(); show(b.dataset.xpGo);
  });
  window.pvShow = (k) => {
    const blk = xpBlocks.find((b) => b.dataset.xpSt === k);
    xpBd.hidden = !blk;
    xpBlocks.forEach((b) => { b.hidden = b !== blk; });
    if (blk) {
      xpDlg.setAttribute("aria-labelledby", `exc-t-${k}`);
      $$("[data-auth-eye], [data-imp-eye]", blk).forEach((b) => xpEye(b, false));
      $$(".imp-check", blk).forEach((c) => { c.checked = c.defaultChecked; });
      xpCount(blk);
    }
    xpMenu.hidden = k !== "entry";
    $('[data-menu="exc-imp-menu"]').setAttribute("aria-expanded", String(k === "entry"));
    xpToast.hidden = !xpToasts[k];
    xpToast.innerHTML = xpToasts[k] || "";
  };
