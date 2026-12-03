  // Info: a collection's "…" menu opens it. The app reads $collStats once on open and on Refresh; the preview shows
  // a short "reading" state, then the sample numbers.
  {
    const dlg = $("#info-dlg"), DEF = dlg.dataset.default || "orders";
    let timer;
    // Refresh says it's busy while reading (aria-busy, the passphrase asks' pattern): its icon spins, clicks wait
    const show = (st) => { $$("[data-info-state]", dlg).forEach((b) => { b.hidden = b.dataset.infoState !== st; }); $("#info-refresh").toggleAttribute("aria-busy", st === "loading"); };
    const read = () => { clearTimeout(timer); show("loading"); timer = setTimeout(() => show("ready"), 600); };
    const open = (name, loading) => {
      $("#info-name").textContent = name; $$("[data-info-name]", dlg).forEach((x) => { x.textContent = name; });
      dlg.hidden = false;
      if (loading) { clearTimeout(timer); show("loading"); } else read();
      $("[data-info-close]", dlg).focus();
    };
    const close = () => { clearTimeout(timer); dlg.hidden = true; };
    $("[data-info]")?.addEventListener("click", (e) => {
      const row = e.target.closest(".row"), m = $("#row-menu");
      m.hidden = true; row?.classList.remove("menu-open");
      open(row ? $(".name", row).textContent : DEF);
    });
    $("#info-refresh").addEventListener("click", (e) => { if (!e.currentTarget.hasAttribute("aria-busy")) read(); });
    $("[data-info-close]", dlg).addEventListener("click", close);
    dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !dlg.hidden) close(); });
    // preview states: Info open on orders, ready or still reading
    window.mInfo = (k) => {
      close();
      if (k === "info") { open(DEF); clearTimeout(timer); show("ready"); }
      if (k === "info-loading") open(DEF, true);
    };
  }
