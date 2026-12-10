  // Import from the clipboard (proposal): one block per state. Ticks count into Save; an eye shows one secret (a row's
  // password) or every secret in the clipboard text; Clipboard text folds open. Save and Review go on in the app.
  const blocks = $$("[data-imp-st]");
  const eyeSet = (b, on) => {
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", b.getAttribute("aria-label").replace(on ? /^Show/ : /^Hide/, on ? "Hide" : "Show"));
    b.querySelector("use").setAttribute("href", on ? "#i-eye-off" : "#i-eye");
    const scope = b.closest(".imp-pass, .imp-raw");
    scope.querySelectorAll(".imp-sec").forEach((s) => { s.textContent = on ? s.dataset.secret : "••••••••"; s.classList.toggle("shown", on); });
  };
  const rawSet = (b, open) => {
    b.setAttribute("aria-expanded", String(open));
    document.getElementById(b.getAttribute("aria-controls")).hidden = !open;
  };
  const count = (blk) => {
    const save = $(".imp-save", blk); if (!save) return;
    const n = $$(".imp-check:checked", blk).length;
    save.disabled = !n;
    $(".imp-save-l", blk).textContent = n ? `Save ${n} connection${n > 1 ? "s" : ""}` : "Save";
  };
  blocks.forEach((blk) => {
    $$("[data-imp-eye]", blk).forEach((b) => b.addEventListener("click", () => eyeSet(b, b.getAttribute("aria-pressed") !== "true")));
    $$(".imp-raw-btn", blk).forEach((b) => b.addEventListener("click", () => rawSet(b, b.getAttribute("aria-expanded") !== "true")));
    $$(".imp-check", blk).forEach((c) => c.addEventListener("change", () => count(blk)));
  });
  window.pvShow = (k) => {
    blocks.forEach((blk) => {
      const on = blk.dataset.impSt === k;
      blk.hidden = !on; if (!on) return;
      $$("[data-imp-eye]", blk).forEach((b) => eyeSet(b, false));
      $$(".imp-raw-btn", blk).forEach((b) => rawSet(b, k === "raw" || k === "tsv"));
      $$(".imp-check", blk).forEach((c) => { c.checked = !c.disabled && !c.closest('[data-flag="dupe"]'); });
      count(blk);
      if (k === "pass") eyeSet($(".imp-pass [data-imp-eye]", blk), true);
      $(".dialog.imp").setAttribute("aria-labelledby", `imp-t-${k}`);
    });
  };
