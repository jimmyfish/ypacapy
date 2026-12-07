  // Elasticsearch tree: hidden and system indices (a leading dot, or index.hidden: true) stay out until Show hidden.
  // The first _cat/indices asked for open, visible indices; Show hidden asks once more with expand_wildcards=all.
  // It runs after the shared tree layout (filter typing, group clicks), so the two combine.
  {
    const btn = $("#el-hidden"), filter = $("#tree-filter"), hid = $$("#tree .row[data-hidden-index]");
    const on = () => btn.getAttribute("aria-pressed") === "true";
    const apply = () => {
      if (on()) return;
      hid.forEach((r) => { r.hidden = true; });
      const q = filter.value.trim();
      if (q) $("#tree-empty").hidden = $$("#tree .row[data-path]").some((r) => !r.hidden && !$(".row-main", r).hasAttribute("aria-expanded"));
    };
    window.elHidden = (v) => {
      btn.setAttribute("aria-pressed", String(v));
      btn.title = btn.ariaLabel = v ? "Hide hidden and system indices" : "Show hidden and system indices";
      $("use", btn).setAttribute("href", v ? "#i-eye" : "#i-eye-off");
      filter.dispatchEvent(new Event("input"));
    };
    btn.addEventListener("click", () => window.elHidden(!on()));
    filter.addEventListener("input", apply);
    $$("#tree [data-group]").forEach((g) => g.addEventListener("click", apply));
  }
