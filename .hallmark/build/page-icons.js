// Engine icons: Capy style or Previous swaps every icon on the page; the pick rides in the URL as ?v=cur
{
  const set = (v) => {
    $$("[data-ver]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ver === v)));
    $$(".ic-v").forEach((s) => { s.hidden = s.dataset.v !== v; });
    const u = new URL(location);
    if (v === "cur") u.searchParams.set("v", "cur"); else u.searchParams.delete("v");
    history.replaceState(null, "", u);
  };
  $$("[data-ver]").forEach((b) => b.addEventListener("click", () => set(b.dataset.ver)));
  if (new URLSearchParams(location.search).get("v") === "cur") set("cur");
}
