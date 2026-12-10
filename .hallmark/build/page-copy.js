// Copy buttons (T01): Proposed answers every copy with a green check for 1.2 s (data-copied), Today does what each
// button does now (data-cp: toast only, doc's plain check, stick's Copied for good, about's green words for 1.4 s)
{
  let mode = "new";
  const toast = $("[data-cp-toast]");
  let toastT;
  const say = (text) => {
    toast.textContent = text; toast.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 1800);
  };
  const rest = new Map();
  const timers = new Map();
  const reset = (b) => {
    clearTimeout(timers.get(b));
    const r = rest.get(b);
    if (r) { b.innerHTML = r.html; if (r.title == null) b.removeAttribute("title"); else b.title = r.title; }
    b.removeAttribute("data-copied");
  };
  $$("[data-cp]").forEach((b) => rest.set(b, { html: b.innerHTML, title: b.getAttribute("title") }));
  const icon = (b, name) => { const u = $("use", b); if (u) u.setAttribute("href", `#i-${name}`); };
  const words = (b, text) => { const w = $("[data-cp-w]", b); if (w) w.textContent = text; };
  const later = (b, ms) => timers.set(b, setTimeout(() => reset(b), ms));

  const proposed = (b) => {
    reset(b);
    if (!$("use", b)) b.insertAdjacentHTML("afterbegin", `<svg aria-hidden="true" class="ico"><use href="#i-check"/></svg>`);
    icon(b, "check");
    words(b, "Copied");
    b.title = "Copied";
    b.setAttribute("data-copied", "");
    later(b, 1200);
  };
  const today = (b) => {
    const k = b.dataset.cp;
    if (k === "doc") { reset(b); icon(b, "check"); b.title = "Copied"; later(b, 1200); }
    else if (k === "stick") words(b, "Copied");
    else if (k === "about") { reset(b); words(b, "Copied"); b.setAttribute("data-copied", ""); later(b, 1400); }
  };
  $$("[data-cp]").forEach((b) => b.addEventListener("click", () => {
    (mode === "new" ? proposed : today)(b);
    say(`Copied ${b.dataset.what}`);
  }));
  $$("[data-cpv]").forEach((s) => s.addEventListener("click", () => {
    mode = s.dataset.cpv;
    $$("[data-cpv]").forEach((x) => x.setAttribute("aria-pressed", String(x === s)));
    document.body.toggleAttribute("data-cp-today", mode === "cur");
    rest.forEach((_, b) => reset(b));
  }));
}
