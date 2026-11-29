(() => {
  const DATA = window.NFT_DATA;
  if (!DATA) {
    console.error("NFT_DATA not found");
    return;
  }

  const cardByCode = Object.fromEntries(DATA.cards.map(c => [c.code, c]));

  // State
  const state = {
    tab: "overview",
    theme: localStorage.getItem("nft-theme") || "light",
    macroId: "g2c",
    layers: new Set(["L1", "L4"]),
    triggers: new Set(["Q2", "Q4", "Q6", "Q8"]),
    zeroTolerance: false,
    logAccess: false,
    depth: "express", // express | standard
    catalogGroup: "ALL",
    catalogSearch: "",
    pbKinds: new Set(), // empty = all kinds
    pbLevel: "ALL",
    pbSearch: "",
    toolStatus: "ALL",
    docsCat: "ALL",
    modalCode: null,
    modalTab: "business",
  };

  // Safe rich text formatter (escapes HTML first, then formats markdown inline & line breaks)
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatRich(str) {
    if (!str) return "";
    let out = escapeHtml(str);
    out = out.replace(/\[([^\]]+)\]\(([^)]+\.md)\)/g, (_, text, href) => {
      const fn = href.replace(/^\.\//, "").split("/").pop();
      return `<a href="#" class="doc-inline-link" data-doc-link="${fn}">${text}</a>`;
    });
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(/\n/g, "<br>");
    return out;
  }

  function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { t.hidden = true; }, 2400);
  }

  // Theme
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("nft-theme", theme);
  }
  applyTheme(state.theme);
  document.getElementById("themeToggle").addEventListener("click", () => {
    applyTheme(state.theme === "light" ? "dark" : "light");
  });
  document.getElementById("printBtn").addEventListener("click", () => window.print());

  // Total checks count in Hero
  const totalChecks = Object.values(DATA.playbooks).reduce((acc, pb) => acc + (pb.checks ? pb.checks.length : 0), 0);
  document.getElementById("totalChecksCount").textContent = totalChecks;

  // Tab navigation
  function switchTab(tabId) {
    state.tab = tabId;
    document.querySelectorAll(".nav-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tabId));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `tab-${tabId}`));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.getElementById("mainNav").addEventListener("click", (e) => {
    const btn = e.target.closest(".nav-tab");
    if (btn) switchTab(btn.dataset.tab);
  });
  document.getElementById("brandHome").addEventListener("click", () => switchTab("overview"));
  document.querySelectorAll("[data-goto]").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.goto));
  });

  // --- BUILDER LOGIC ---
  function selectMacro(macroId) {
    const m = DATA.macroTypes.find(x => x.id === macroId);
    if (!m) return;
    state.macroId = macroId;
    state.layers = new Set(m.layerIds);
    state.triggers = new Set(m.defaultTriggers);
    renderBuilderControls();
    renderBuilderResult();
  }

  function isKindCompatibleWithLayers(code) {
    const card = cardByCode[code];
    if (!card) return false;
    if (!card.allowedLayers || card.allowedLayers.length === 0) return true;
    return card.allowedLayers.some(l => state.layers.has(l));
  }

  const layerActivates = {
    L1: ["C1", "C3"],
    L2: ["C2", "C3", "R2"],
    L3: ["C4", "C2"],
    L4: ["R1", "S1"],
    L5: ["V1", "V3"],
  };

  const layerShortLabel = {
    L1: "Из-за технологии (Веб)",
    L2: "Из-за технологии (Мобайл)",
    L3: "Из-за технологии (Desktop)",
    L4: "Из-за технологии (API)",
    L5: "Из-за технологии (Данные)",
  };

  let prevScopeCodes = new Set();
  let lastActionHint = "";

  function pluralKinds(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return "вид";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "вида";
    return "видов";
  }

  // Which trigger questions govern specific testing kinds
  const triggerControlledKinds = new Set();
  DATA.triggers.forEach(t => t.activates.forEach(c => triggerControlledKinds.add(c)));

  function computeScope() {
    const macro = DATA.macroTypes.find(x => x.id === state.macroId);
    const reasons = new Map(); // code -> { type, label }
    const effectiveDepth = state.zeroTolerance ? "standard" : state.depth;

    if (state.layers.size === 0) {
      return { macro, items: [], effectiveDepth };
    }

    // Kinds explicitly activated by currently checked trigger questions
    const activeFromTriggers = new Set();
    state.triggers.forEach(qid => {
      const q = DATA.triggers.find(x => x.id === qid);
      if (q) q.activates.forEach(c => activeFromTriggers.add(c));
    });

    if (macro) {
      macro.priority.forEach(c => {
        if (triggerControlledKinds.has(c) && !activeFromTriggers.has(c)) return;
        if (isKindCompatibleWithLayers(c)) {
          reasons.set(c, { type: "prio", label: "База для этого типа системы" });
        }
      });
    }

    // Active technical layers ALWAYS add their characteristic testing kinds
    state.layers.forEach(lid => {
      (layerActivates[lid] || []).forEach(c => {
        if (isKindCompatibleWithLayers(c) && !reasons.has(c)) {
          reasons.set(c, { type: "layer", label: layerShortLabel[lid] || lid });
        }
      });
    });

    state.triggers.forEach(qid => {
      const q = DATA.triggers.find(x => x.id === qid);
      if (!q) return;
      q.activates.forEach(c => {
        if (isKindCompatibleWithLayers(c) && !reasons.has(c)) {
          reasons.set(c, { type: "trig", label: "По ответу на опросник" });
        }
      });
    });

    if (state.zeroTolerance) {
      ["U2", "C1", "C3"].forEach(c => {
        if (isKindCompatibleWithLayers(c) && !reasons.has(c)) {
          reasons.set(c, { type: "zt", label: "Требует «Нулевая терпимость»" });
        }
      });
    }

    if (state.logAccess && !reasons.has("O2")) {
      reasons.set("O2", { type: "log", label: "Доступ к логам (Gray-box)" });
    }

    const items = [];
    DATA.cards.forEach(card => {
      if (reasons.has(card.code)) {
        items.push({ card, reason: reasons.get(card.code) });
      }
    });

    return { macro, items, effectiveDepth };
  }

  function renderBuilderControls() {
    const macroBox = document.getElementById("macroSelector");
    macroBox.innerHTML = DATA.macroTypes.map(m => `
      <button class="macro-btn ${state.macroId === m.id ? "active" : ""}" data-macro="${m.id}">
        <div class="macro-btn-title">${escapeHtml(m.name)}</div>
        <div class="macro-btn-sub">${escapeHtml(m.examples)}</div>
      </button>
    `).join("");

    const layerBox = document.getElementById("layerSelector");
    layerBox.innerHTML = DATA.techLayers.map(l => `
      <button class="chip ${state.layers.has(l.id) ? "active" : ""}" data-layer="${l.id}">
        ${escapeHtml(l.name)}
      </button>
    `).join("");

    const trigBox = document.getElementById("triggerSelector");
    trigBox.innerHTML = DATA.triggers.map(t => `
      <label class="trigger-item">
        <input type="checkbox" data-trig="${t.id}" ${state.triggers.has(t.id) ? "checked" : ""} />
        <div>
          <div class="trigger-q">${escapeHtml(t.question)}</div>
          <div class="trigger-hint">${escapeHtml(t.hint)} → <code>${t.activates.join(", ")}</code></div>
        </div>
      </label>
    `).join("");

    document.getElementById("ztToggle").checked = state.zeroTolerance;
    const logToggleEl = document.getElementById("logAccessToggle");
    if (logToggleEl) logToggleEl.checked = state.logAccess;
  }

  function renderBuilderResult() {
    const { macro, items, effectiveDepth } = computeScope();

    document.getElementById("resultMacroName").textContent = macro ? macro.name : "Индивидуальный профиль";
    document.getElementById("resultZtBadge").hidden = !state.zeroTolerance;
    const logBadgeEl = document.getElementById("resultLogBadge");
    if (logBadgeEl) logBadgeEl.hidden = !state.logAccess;

    const minDays = items.length * (effectiveDepth === "standard" ? 3 : 1);
    const maxDays = items.length * (effectiveDepth === "standard" ? 5 : 2);

    document.getElementById("resCount").textContent = items.length;
    document.getElementById("resLevel").textContent = effectiveDepth === "standard" ? "Стандарт" : "Экспресс";
    document.getElementById("resDays").textContent = items.length ? `${minDays}–${maxDays} чел.-дн.` : "0 чел.-дн.";

    document.getElementById("openPitchBtn").disabled = items.length === 0;
    document.getElementById("copyOfferBtn").disabled = items.length === 0;
    document.getElementById("printOfferBtn").disabled = items.length === 0;

    renderRadarBox(items, effectiveDepth);

    document.querySelectorAll("#depthSegmented .seg-btn").forEach(btn => {
      btn.disabled = state.zeroTolerance;
      btn.classList.toggle("active", btn.dataset.depth === effectiveDepth);
    });

    const currentCodes = new Set(items.map(i => i.card.code));
    const added = items.filter(i => !prevScopeCodes.has(i.card.code)).map(i => i.card.code);
    const removed = [...prevScopeCodes].filter(c => !currentCodes.has(c));

    const deltaEl = document.getElementById("scopeDelta");
    if (lastActionHint) {
      const parts = [];
      if (added.length) parts.push(`добавлено: ${added.join(", ")}`);
      if (removed.length) parts.push(`убрано: ${removed.join(", ")}`);
      deltaEl.textContent = parts.length ? `${lastActionHint} → ${parts.join("; ")}` : `${lastActionHint} (состав не изменился: эти виды также нужны для других выбранных слоёв или ответов опросника)`;
      deltaEl.hidden = false;
    } else {
      deltaEl.hidden = true;
    }

    const listEl = document.getElementById("resultList");
    if (items.length === 0) {
      listEl.innerHTML = `<div class="kind-card-summary">Отметьте хотя бы один технологический слой и фактор риска слева.</div>`;
      prevScopeCodes = currentCodes;
      lastActionHint = "";
      return;
    }

    listEl.innerHTML = items.map(({ card, reason }) => {
      const cls = reason.type === "prio" ? "reason-prio" : reason.type === "layer" ? "reason-layer" : reason.type === "zt" ? "reason-zt" : reason.type === "log" ? "reason-log" : "reason-trig";
      const isNew = prevScopeCodes.size > 0 && !prevScopeCodes.has(card.code) ? "is-new" : "";
      const hasLogBoost = state.logAccess && DATA.playbooks[card.code]?.logBoost;
      return `
        <div class="res-row ${isNew}" data-open-card="${card.code}">
          <div class="res-row-left">
            <span class="badge ${card.groupClass}">${card.code}</span>
            <div>
              <span class="res-row-title" title="${escapeHtml(card.title)}">${escapeHtml(card.title)}</span>
              ${hasLogBoost ? `<div class="log-boost-inline">+ Gray-box усиление по логам</div>` : ""}
            </div>
          </div>
          <span class="res-reason ${cls}">${escapeHtml(reason.label)}</span>
        </div>
      `;
    }).join("");

    prevScopeCodes = currentCodes;
    lastActionHint = "";
  }

  // Builder events
  document.getElementById("macroSelector").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-macro]");
    if (btn) {
      lastActionHint = "";
      selectMacro(btn.dataset.macro);
    }
  });

  document.getElementById("layerSelector").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-layer]");
    if (!chip) return;
    const id = chip.dataset.layer;
    const layerObj = DATA.techLayers.find(l => l.id === id);
    const layerName = layerObj ? layerObj.name : id;
    if (state.layers.has(id)) {
      state.layers.delete(id);
      lastActionHint = `Отключён слой «${layerName}»`;
    } else {
      state.layers.add(id);
      lastActionHint = `Включён слой «${layerName}»`;
    }
    renderBuilderControls();
    renderBuilderResult();
  });

  document.getElementById("triggerSelector").addEventListener("change", (e) => {
    const cb = e.target.closest("[data-trig]");
    if (!cb) return;
    if (cb.checked) state.triggers.add(cb.dataset.trig);
    else state.triggers.delete(cb.dataset.trig);
    lastActionHint = cb.checked ? "Включён фактор риска" : "Снят фактор риска";
    renderBuilderResult();
  });

  document.getElementById("ztToggle").addEventListener("change", (e) => {
    state.zeroTolerance = e.target.checked;
    renderBuilderResult();
  });

  document.getElementById("logAccessToggle")?.addEventListener("change", (e) => {
    state.logAccess = e.target.checked;
    lastActionHint = state.logAccess ? "Включён доступ к логам (Gray-box)" : "Отключён доступ к логам (Black-box)";
    renderBuilderResult();
  });

  document.getElementById("depthSegmented").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-depth]");
    if (!btn || btn.disabled) return;
    state.depth = btn.dataset.depth;
    renderBuilderResult();
  });

  document.getElementById("resetBuilderBtn").addEventListener("click", () => {
    state.zeroTolerance = false;
    state.logAccess = false;
    state.depth = "express";
    prevScopeCodes = new Set();
    lastActionHint = "";
    selectMacro("g2c");
  });

  document.getElementById("resultList").addEventListener("click", (e) => {
    const row = e.target.closest("[data-open-card]");
    if (row) openModal(row.dataset.openCard, "business");
  });

  document.getElementById("copyOfferBtn").addEventListener("click", async () => {
    const { macro, items, effectiveDepth } = computeScope();
    const minDays = items.length * (effectiveDepth === "standard" ? 3 : 1);
    const maxDays = items.length * (effectiveDepth === "standard" ? 5 : 2);
    const depthLabel = effectiveDepth === "standard" ? "Стандарт (3–5 дн./вид)" : "Экспресс (1–2 дн./вид)";
    const layersNames = DATA.techLayers.filter(l => state.layers.has(l.id)).map(l => l.name).join(", ");

    const lines = [
      `ПРЕДЛОЖЕНИЕ ПО ДОПОЛНИТЕЛЬНОМУ ТЕСТИРОВАНИЮ`,
      `Профиль системы: ${macro ? macro.name : "Индивидуальный"}`,
      `Слои: ${layersNames || "не выбраны"}`,
      `Режим критичности: ${state.zeroTolerance ? "Нулевая терпимость к дефектам (повышенные критерии приёмки)" : "Стандартный"}`,
      `Режим работы: ${state.logAccess ? "Black-box + Gray-box доступ к логам (стенд / прод read-only)" : "Снаружи (Black-box) + инсталляция (при выборе O1)"}`,
      `Глубина проверок: ${depthLabel}`,
      `Ориентир совокупного объёма: ${minDays}–${maxDays} чел.-дней (${items.length} ${pluralKinds(items.length)})`,
      ``,
      `Предлагаемый состав работ:`
    ];
    items.forEach(({ card, reason }, idx) => {
      lines.push(`${idx + 1}. [${card.code}] ${card.title} (${reason.label})`);
      lines.push(`   Риск без проверки: ${card.incident}`);
      if (state.logAccess && DATA.playbooks[card.code]?.logBoost) {
        lines.push(`   Gray-box по логам: ${DATA.playbooks[card.code].logBoost}`);
      }
    });

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showToast("Предложение скопировано в буфер обмена");
    } catch {
      showToast("Не удалось скопировать автоматически — используйте Печать / PDF");
    }
  });

  document.getElementById("printOfferBtn").addEventListener("click", () => window.print());

  // --- CATALOG ---
  function renderCatalog() {
    const grid = document.getElementById("cardsGrid");
    const q = state.catalogSearch.trim().toLowerCase();
    const filtered = DATA.cards.filter(c => {
      if (state.catalogGroup !== "ALL" && c.groupLetter !== state.catalogGroup) return false;
      if (!q) return true;
      const hay = `${c.code} ${c.title} ${c.summary} ${c.incident} ${c.when} ${c.outcome}`.toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="panel">Ничего не найдено по вашему запросу.</div>`;
      return;
    }

    grid.innerHTML = filtered.map(c => {
      const pbCount = (DATA.playbooks[c.code]?.checks || []).length;
      const firstLine = c.summary.split("\n")[0];
      const previewSummary = firstLine.length < c.summary.length
        ? `${firstLine} …`
        : c.summary;
      return `
        <article class="kind-card" data-code="${c.code}">
          <div class="kind-card-head">
            <span class="badge ${c.groupClass}">${c.code}</span>
            <div>
              <div class="kind-card-group">${escapeHtml(c.groupName)}</div>
              <h3 class="kind-card-title">${escapeHtml(c.title)}</h3>
            </div>
          </div>
          <p class="kind-card-summary">${formatRich(previewSummary)}</p>
          <div class="kind-card-incident"><div class="kind-card-incident-inner"><strong>Предотвращаемый инцидент:</strong> ${formatRich(c.incident)}</div></div>
          <div class="kind-card-foot">
            <span>Плейбук: ${pbCount} проверок</span>
            <span class="link-more">Карточка и чек-лист →</span>
          </div>
        </article>
      `;
    }).join("");
  }

  document.getElementById("catalogFilterPills").addEventListener("click", (e) => {
    const pill = e.target.closest("[data-group]");
    if (!pill) return;
    state.catalogGroup = pill.dataset.group;
    document.querySelectorAll("#catalogFilterPills .pill").forEach(p => p.classList.toggle("active", p === pill));
    renderCatalog();
  });
  document.getElementById("catalogSearch").addEventListener("input", (e) => {
    state.catalogSearch = e.target.value;
    renderCatalog();
  });
  document.getElementById("cardsGrid").addEventListener("click", (e) => {
    const card = e.target.closest("[data-code]");
    if (card) openModal(card.dataset.code, "business");
  });

  // --- PLAYBOOKS ---
  function shortKindTitle(title) {
    return String(title || "").replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  }

  function updatePbMultiLabel() {
    const lbl = document.getElementById("pbMsLabel");
    if (!lbl) return;
    const n = state.pbKinds.size;
    if (n === 0 || n === DATA.cards.length) {
      lbl.textContent = `Виды тестирования: Все (${DATA.cards.length})`;
    } else if (n === 1) {
      const code = [...state.pbKinds][0];
      const card = cardByCode[code];
      lbl.textContent = card ? shortKindTitle(card.title) : code;
    } else {
      lbl.textContent = `Выбрано видов: ${n} из ${DATA.cards.length}`;
    }
    document.querySelectorAll("#pbMsList input[data-kind]").forEach(cb => {
      cb.checked = state.pbKinds.size === 0 ? false : state.pbKinds.has(cb.dataset.kind);
    });
  }

  function initPlaybookFilters() {
    const list = document.getElementById("pbMsList");
    if (!list) return;
    list.innerHTML = DATA.cards.map(c => `
      <label class="ms-item">
        <input type="checkbox" data-kind="${c.code}" />
        <span class="ms-item-title">${escapeHtml(c.title)}</span>
        <span class="ms-code">${c.code}</span>
      </label>
    `).join("");
    updatePbMultiLabel();
  }

  function renderPbSpoilersHtml(pb) {
    const hasMeta = Boolean(pb.prep || pb.mechanics);
    const hasLog = Boolean(pb.logBoost);
    if (!hasMeta && !hasLog) return "";
    return `
      <div class="pb-spoilers">
        ${hasMeta ? `
          <details class="pb-spoiler">
            <summary>Подготовка и механика выполнения</summary>
            <div class="pb-spoiler-body">
              <div class="pb-meta" style="margin-bottom:0">
                ${pb.prep ? `<div class="pb-meta-box md-view"><h4>Подготовка</h4>${renderMarkdownDoc(pb.prep)}</div>` : ""}
                ${pb.mechanics ? `<div class="pb-meta-box md-view"><h4>Механика выполнения</h4>${renderMarkdownDoc(pb.mechanics)}</div>` : ""}
              </div>
            </div>
          </details>
        ` : ""}
        ${hasLog ? `
          <details class="pb-spoiler pb-spoiler-log">
            <summary>Если на проекте есть доступ к логам (усиление Gray-box)</summary>
            <div class="pb-spoiler-body">
              <div style="font-size:13px;">${formatRich(pb.logBoost)}</div>
            </div>
          </details>
        ` : ""}
      </div>
    `;
  }

  function renderChecksRowsHtml(checks) {
    const express = checks.filter(ch => ch.level === "Экспресс");
    const standard = checks.filter(ch => ch.level !== "Экспресс");
    const renderRow = (ch) => `
      <tr>
        <td class="pb-id-cell"><code>${escapeHtml(ch.id)}</code></td>
        <td>
          <span class="lvl-pill ${ch.level === "Экспресс" ? "lvl-express" : "lvl-standard"}">${escapeHtml(ch.level)}</span>
          ${ch.rbt ? `<div class="rbt-note">${escapeHtml(ch.rbt)}</div>` : ""}
        </td>
        <td>${formatRich(ch.check)}</td>
        <td>${formatRich(ch.oracle)}</td>
      </tr>
    `;
    const parts = [];
    if (express.length && standard.length) {
      parts.push(`<tr class="pb-group-row is-express"><td colspan="4">Контур «Экспресс» — обязательное ядро по рискам (${express.length} пров. · 1–2 дня)</td></tr>`);
      parts.push(...express.map(renderRow));
      parts.push(`<tr class="pb-group-row is-standard"><td colspan="4">Контур «Стандарт» — расширенный контур по рискам (${standard.length} пров. · от 3–5 дней)</td></tr>`);
      parts.push(...standard.map(renderRow));
    } else {
      parts.push(...checks.map(renderRow));
    }
    return parts.join("");
  }

  function renderPlaybooks() {
    const container = document.getElementById("playbooksContainer");
    const q = state.pbSearch.trim().toLowerCase();

    const matchedByKindAndSearch = DATA.cards
      .filter(c => state.pbKinds.size === 0 || state.pbKinds.has(c.code))
      .map(c => {
        const pb = DATA.playbooks[c.code] || { prep: "", mechanics: "", checks: [] };
        const matched = pb.checks.filter(ch => !q || `${ch.id} ${ch.check} ${ch.oracle} ${c.title}`.toLowerCase().includes(q));
        return { card: c, pb, allCount: pb.checks.length, matched };
      });

    const totalAll = matchedByKindAndSearch.reduce((s, x) => s + x.matched.length, 0);
    const totalExp = matchedByKindAndSearch.reduce((s, x) => s + x.matched.filter(ch => ch.level === "Экспресс").length, 0);
    const totalStd = matchedByKindAndSearch.reduce((s, x) => s + x.matched.filter(ch => ch.level !== "Экспресс").length, 0);

    document.querySelectorAll("#pbLevelFilter .seg-btn").forEach(btn => {
      const lvl = btn.dataset.level;
      if (lvl === "ALL") btn.textContent = `Все уровни (${totalAll})`;
      else if (lvl === "Экспресс") btn.textContent = `Только Экспресс (${totalExp})`;
      else btn.textContent = `Только Стандарт (${totalStd})`;
    });

    const blocks = matchedByKindAndSearch
      .map(item => ({
        card: item.card,
        pb: item.pb,
        allCount: item.allCount,
        checks: item.matched.filter(ch => state.pbLevel === "ALL" || ch.level === state.pbLevel),
      }))
      .filter(item => item.checks.length > 0);

    const shownChecks = blocks.reduce((s, b) => s + b.checks.length, 0);
    const summaryEl = document.getElementById("pbSummaryBar");
    if (summaryEl) {
      const levelLabel = state.pbLevel === "ALL" ? "Все уровни (Экспресс + Стандарт)" : state.pbLevel === "Экспресс" ? "Только Экспресс (обязательное ядро)" : "Только Стандарт (расширенный контур)";
      const hasFilters = state.pbKinds.size > 0 || state.pbLevel !== "ALL" || q.length > 0;
      summaryEl.innerHTML = `
        <div>Показано: <strong>${shownChecks}</strong> из <strong>${totalChecks}</strong> проверок · Видов: <strong>${blocks.length}</strong> · Контур: <strong>${levelLabel}</strong></div>
        ${hasFilters ? `<button type="button" class="btn btn-ghost btn-xs" id="pbResetAllFilters">Сбросить фильтры</button>` : ""}
      `;
    }

    if (!blocks.length) {
      container.innerHTML = `<div class="panel">Проверки по заданному фильтру не найдены.</div>`;
      return;
    }

    container.innerHTML = blocks.map(({ card, pb, allCount, checks }) => `
      <section class="pb-section">
        <div class="pb-header">
          <div class="pb-header-left">
            <span class="badge ${card.groupClass}">${card.code}</span>
            <h3>${escapeHtml(card.title)}</h3>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="pb-count-pill">Показано: ${checks.length} из ${allCount}</span>
            <button class="btn btn-outline btn-xs" data-open-pb-card="${card.code}">Открыть бизнес-карточку</button>
          </div>
        </div>
        ${renderPbSpoilersHtml(pb)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:88px;white-space:nowrap">ID</th>
                <th style="width:130px;white-space:nowrap">Уровень и риск</th>
                <th>Что проверяем и как делаем</th>
                <th>Порог / критерий дефекта (оракул)</th>
              </tr>
            </thead>
            <tbody>
              ${renderChecksRowsHtml(checks)}
            </tbody>
          </table>
        </div>
      </section>
    `).join("");
  }

  // Multi-select interactions
  const msBtn = document.getElementById("pbMsBtn");
  const msDrop = document.getElementById("pbMsDropdown");
  const msWrap = document.getElementById("pbMultiSelect");
  msBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = msDrop.hidden;
    msDrop.hidden = !open;
    msBtn.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", (e) => {
    if (msWrap && !msWrap.contains(e.target) && msDrop && !msDrop.hidden) {
      msDrop.hidden = true;
      msBtn.setAttribute("aria-expanded", "false");
    }
  });
  document.getElementById("pbMsList")?.addEventListener("change", (e) => {
    const cb = e.target.closest("input[data-kind]");
    if (!cb) return;
    if (cb.checked) state.pbKinds.add(cb.dataset.kind);
    else state.pbKinds.delete(cb.dataset.kind);
    updatePbMultiLabel();
    renderPlaybooks();
  });
  document.getElementById("pbMsSelectAll")?.addEventListener("click", () => {
    state.pbKinds = new Set(DATA.cards.map(c => c.code));
    updatePbMultiLabel();
    renderPlaybooks();
  });
  document.getElementById("pbMsClear")?.addEventListener("click", () => {
    state.pbKinds.clear();
    updatePbMultiLabel();
    renderPlaybooks();
  });
  document.getElementById("pbSummaryBar")?.addEventListener("click", (e) => {
    if (e.target.id === "pbResetAllFilters") {
      state.pbKinds.clear();
      state.pbLevel = "ALL";
      state.pbSearch = "";
      document.getElementById("pbSearch").value = "";
      document.querySelectorAll("#pbLevelFilter .seg-btn").forEach(b => b.classList.toggle("active", b.dataset.level === "ALL"));
      updatePbMultiLabel();
      renderPlaybooks();
    }
  });
  document.getElementById("pbLevelFilter").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-level]");
    if (!btn) return;
    state.pbLevel = btn.dataset.level;
    document.querySelectorAll("#pbLevelFilter .seg-btn").forEach(b => b.classList.toggle("active", b === btn));
    renderPlaybooks();
  });
  document.getElementById("pbSearch").addEventListener("input", (e) => {
    state.pbSearch = e.target.value;
    renderPlaybooks();
  });
  document.getElementById("playbooksContainer").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-open-pb-card]");
    if (btn) openModal(btn.dataset.openPbCard, "business");
  });

  // --- TOOLS & STANDARDS ---
  function renderTools() {
    const regBody = document.querySelector("#toolRegistryTable tbody");
    const filtered = DATA.toolRegistry.filter(t => {
      if (state.toolStatus === "ALL") return true;
      return t.status.toLowerCase().includes(state.toolStatus.toLowerCase());
    });
    regBody.innerHTML = filtered.map(t => `
      <tr>
        <td><strong>${formatRich(t.name)}</strong><div style="font-size:11.5px;color:var(--text-soft)">${escapeHtml(t.category)}</div></td>
        <td>${formatRich(t.desc)}</td>
        <td>${formatRich(t.kinds || "См. описание")}</td>
        <td>${formatRich(t.internet)}</td>
        <td>${formatRich(t.status)}</td>
      </tr>
    `).join("");

    const matBody = document.querySelector("#toolMatrixTable tbody");
    matBody.innerHTML = DATA.toolMatrix.map(r => `
      <tr>
        <td>${formatRich(r.kind)}</td>
        <td>${formatRich(r.express)}</td>
        <td>${formatRich(r.standard)}</td>
        <td>${formatRich(r.fallback)}</td>
      </tr>
    `).join("");
  }

  document.getElementById("toolStatusFilter").addEventListener("click", (e) => {
    const pill = e.target.closest("[data-status]");
    if (!pill) return;
    state.toolStatus = pill.dataset.status;
    document.querySelectorAll("#toolStatusFilter .pill").forEach(p => p.classList.toggle("active", p === pill));
    renderTools();
  });

  function renderStandards() {
    const body = document.querySelector("#standardsTable tbody");
    body.innerHTML = DATA.standardsMatrix.map(s => `
      <tr>
        <td>${formatRich(s.element)}</td>
        <td>${formatRich(s.source)}</td>
        <td>${formatRich(s.argument)}</td>
      </tr>
    `).join("");
  }

  // --- MODAL ---
  function openModal(code, tab = "business") {
    const card = cardByCode[code];
    if (!card) return;
    state.modalCode = code;
    state.modalTab = tab;

    const badge = document.getElementById("modalCodeBadge");
    badge.className = `badge ${card.groupClass}`;
    badge.textContent = card.code;

    document.getElementById("modalGroupName").textContent = card.groupName;
    document.getElementById("modalTitle").textContent = card.title;
    const checks = DATA.playbooks[code]?.checks || [];
    document.getElementById("modalChecksCount").textContent = checks.length;

    renderModalBody();
    document.getElementById("detailModal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    document.getElementById("detailModal").hidden = true;
    document.body.style.overflow = "";
    state.modalCode = null;
  }

  function renderModalBody() {
    const code = state.modalCode;
    const card = cardByCode[code];
    const pb = DATA.playbooks[code] || { prep: "", mechanics: "", checks: [] };
    const body = document.getElementById("modalBody");

    document.querySelectorAll(".modal-tab").forEach(t => t.classList.toggle("active", t.dataset.mtab === state.modalTab));

    if (state.modalTab === "business") {
      body.innerHTML = `
        <div class="modal-field"><div class="modal-field-label">Что проверяем простым языком</div><div class="modal-field-val md-view">${renderMarkdownDoc(card.summary)}</div></div>
        <div class="modal-field"><div class="modal-field-label">Какой инцидент предотвращаем</div><div class="modal-field-val">${formatRich(card.incident)}</div></div>
        <div class="modal-field"><div class="modal-field-label">Когда обязательно / рекомендуется</div><div class="modal-field-val md-view">${renderMarkdownDoc(card.when)}</div></div>
        <div class="modal-field"><div class="modal-field-label">Что получает заказчик</div><div class="modal-field-val">${formatRich(card.outcome)}</div></div>
        <div class="two-col" style="margin-bottom:14px;">
          <div class="pb-meta-box" style="${state.zeroTolerance ? "opacity:0.55;" : ""}"><h4>Уровень «Экспресс» (1–2 дня)</h4>${formatRich(card.express)}</div>
          <div class="pb-meta-box" style="${state.zeroTolerance ? "border-color:var(--danger);" : ""}"><h4>Уровень «Стандарт» (от 3–5 дней)${state.zeroTolerance ? " · Активен (Нулевая терпимость)" : ""}</h4>${formatRich(card.standard)}</div>
        </div>
        <div class="modal-field"><div class="modal-field-label">Что нужно от команды / стенда</div><div class="modal-field-val">${formatRich(card.prereq)}</div></div>
        <div class="modal-field"><div class="modal-field-label">Граница подхода</div><div class="modal-field-val">${formatRich(card.boundary)}</div></div>
      `;
    } else {
      body.innerHTML = `
        ${renderPbSpoilersHtml(pb)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th style="width:88px;white-space:nowrap">ID</th><th style="width:130px;white-space:nowrap">Уровень и риск</th><th>Что проверяем и как делаем</th><th>Порог / критерий дефекта</th></tr>
            </thead>
            <tbody>
              ${renderChecksRowsHtml(pb.checks)}
            </tbody>
          </table>
        </div>
      `;
    }
  }

  document.querySelector(".modal-tabs").addEventListener("click", (e) => {
    const t = e.target.closest("[data-mtab]");
    if (!t) return;
    state.modalTab = t.dataset.mtab;
    renderModalBody();
  });
  document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
  document.getElementById("detailModal").addEventListener("click", (e) => {
    if (e.target.id === "detailModal") closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.modalCode) closeModal();
      if (!document.getElementById("docModal").hidden) closeDocModal();
      if (!document.getElementById("pitchModal").hidden) closePitchModal();
      if (!document.getElementById("methodologyModal")?.hidden) closeMethodologyModal();
    }
  });

  // Overview 2-axis macro list
  function renderOverviewMacros() {
    const box = document.getElementById("overviewMacroList");
    if (!box) return;
    box.innerHTML = DATA.macroTypes.map(m => `
      <button class="axis-item axis-item-btn" data-overview-macro="${m.id}">
        <strong>${escapeHtml(m.name)}</strong>
        <span>${escapeHtml(m.examples)}</span>
      </button>
    `).join("");
    box.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-overview-macro]");
      if (!btn) return;
      selectMacro(btn.dataset.overviewMacro);
      switchTab("builder");
    });
  }

  // --- DOCS (.MD) & MARKDOWN VIEWER ---
  function renderMarkdownDoc(md) {
    const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
    const html = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const s = line.trim();
      if (!s) { i++; continue; }
      if (s === "---") { html.push("<hr>"); i++; continue; }
      if (s.startsWith("# ")) { html.push(`<h1>${formatRich(s.slice(2))}</h1>`); i++; continue; }
      if (s.startsWith("## ")) { html.push(`<h2>${formatRich(s.slice(3))}</h2>`); i++; continue; }
      if (s.startsWith("### ")) { html.push(`<h3>${formatRich(s.slice(4))}</h3>`); i++; continue; }
      if (s.startsWith("#### ")) { html.push(`<h4>${formatRich(s.slice(5))}</h4>`); i++; continue; }
      if (s.startsWith("##### ")) { html.push(`<h5>${formatRich(s.slice(6))}</h5>`); i++; continue; }
      if (s.startsWith("> ")) {
        const bq = [];
        while (i < lines.length && lines[i].trim().startsWith("> ")) {
          bq.push(lines[i].trim().slice(2));
          i++;
        }
        html.push(`<blockquote>${formatRich(bq.join("\n"))}</blockquote>`);
        continue;
      }
      if (s.startsWith("|")) {
        const tbl = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          tbl.push(lines[i].trim());
          i++;
        }
        const parsed = [];
        tbl.forEach(r => {
          const cells = r.replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
          if (!cells.every(c => /^:?-{2,}:?$/.test(c))) parsed.push(cells);
        });
        if (parsed.length >= 2) {
          html.push(`<div class="table-wrap"><table class="data-table"><thead><tr>${parsed[0].map(c => `<th>${formatRich(c)}</th>`).join("")}</tr></thead><tbody>${parsed.slice(1).map(row => `<tr>${row.map(c => `<td>${formatRich(c.replace(/<br>/g, "\n"))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
        }
        continue;
      }
      if (/^[-*]\s+/.test(s)) {
        const items = [];
        while (i < lines.length) {
          const curRaw = lines[i];
          const curTrim = curRaw.trim();
          if (/^\s{2,}[-*]\s+/.test(curRaw)) {
            items.push(`<li class="sub-li">${formatRich(curTrim.replace(/^[-*]\s+/, ""))}</li>`);
            i++;
          } else if (/^[-*]\s+/.test(curTrim)) {
            items.push(`<li>${formatRich(curTrim.replace(/^[-*]\s+/, ""))}</li>`);
            i++;
          } else {
            break;
          }
        }
        html.push(`<ul>${items.join("")}</ul>`);
        continue;
      }
      if (/^\d+\.\s+/.test(s)) {
        const items = [];
        while (i < lines.length) {
          const curRaw = lines[i];
          const curTrim = curRaw.trim();
          if (/^\s{2,}[-*]\s+/.test(curRaw)) {
            items.push(`<li class="sub-li">${formatRich(curTrim.replace(/^[-*]\s+/, ""))}</li>`);
            i++;
          } else if (/^\d+\.\s+/.test(curTrim)) {
            items.push(`<li>${formatRich(curTrim.replace(/^\d+\.\s+/, ""))}</li>`);
            i++;
          } else {
            break;
          }
        }
        html.push(`<ol>${items.join("")}</ol>`);
        continue;
      }
      const para = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (!cur || cur === "---" || cur.startsWith("#") || cur.startsWith("> ") || cur.startsWith("|") || /^[-*]\s+/.test(cur) || /^\d+\.\s+/.test(cur)) break;
        para.push(cur);
        i++;
      }
      html.push(`<p>${formatRich(para.join(" "))}</p>`);
    }
    return html.join("");
  }

  function renderDocs() {
    const grid = document.getElementById("docsGrid");
    if (!grid || !DATA.docs) return;
    const filtered = DATA.docs.filter(d => state.docsCat === "ALL" || d.category === state.docsCat);
    grid.innerHTML = filtered.map(d => `
      <article class="doc-card">
        <div class="doc-card-head">
          <span class="card-tag tag-accent" style="margin-bottom:0">${escapeHtml(d.category)}</span>
          <span class="doc-size">${d.sizeKb} КБ</span>
        </div>
        <h3>${escapeHtml(d.title)}</h3>
        <div class="doc-card-file" title="${escapeHtml(d.path)}">${escapeHtml(d.path)}</div>
        <p>${escapeHtml(d.desc)}</p>
        <div class="doc-card-actions">
          <button class="btn btn-primary btn-sm" data-view-doc="${escapeHtml(d.file)}">Просмотреть</button>
          <a class="btn btn-outline btn-sm" href="./${encodeURI(d.path)}" download="${escapeHtml(d.file)}">Скачать .md</a>
        </div>
      </article>
    `).join("");
  }

  function openDocModal(file) {
    const doc = (DATA.docs || []).find(d => d.file === file);
    if (!doc) return;
    document.getElementById("docModalCat").textContent = doc.category;
    document.getElementById("docModalFile").textContent = doc.path;
    document.getElementById("docModalTitle").textContent = doc.title;
    const dl = document.getElementById("docModalDownload");
    dl.href = `./${encodeURI(doc.path)}`;
    dl.download = doc.file;
    document.getElementById("docModalBody").innerHTML = renderMarkdownDoc(doc.content);
    document.getElementById("docModal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeDocModal() {
    document.getElementById("docModal").hidden = true;
    document.body.style.overflow = "";
  }

  document.getElementById("docsFilterPills")?.addEventListener("click", (e) => {
    const pill = e.target.closest("[data-cat]");
    if (!pill) return;
    state.docsCat = pill.dataset.cat;
    document.querySelectorAll("#docsFilterPills .pill").forEach(p => p.classList.toggle("active", p === pill));
    renderDocs();
  });
  document.getElementById("docsGrid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-view-doc]");
    if (btn) openDocModal(btn.dataset.viewDoc);
  });
  document.getElementById("docModalCloseBtn")?.addEventListener("click", closeDocModal);
  document.getElementById("docModal")?.addEventListener("click", (e) => {
    if (e.target.id === "docModal") closeDocModal();
  });
  document.getElementById("docModalBody")?.addEventListener("click", (e) => {
    const lnk = e.target.closest("[data-doc-link]");
    if (!lnk) return;
    e.preventDefault();
    openDocModal(lnk.dataset.docLink);
  });

  // --- METHODOLOGY MODAL ---
  function openMethodologyModal() {
    const m = document.getElementById("methodologyModal");
    if (!m) return;
    m.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeMethodologyModal() {
    const m = document.getElementById("methodologyModal");
    if (!m) return;
    m.hidden = true;
    document.body.style.overflow = "";
  }

  document.getElementById("openMethodologyBtn")?.addEventListener("click", openMethodologyModal);
  document.getElementById("methModalCloseBtn")?.addEventListener("click", closeMethodologyModal);
  document.getElementById("methodologyModal")?.addEventListener("click", (e) => {
    if (e.target.id === "methodologyModal") closeMethodologyModal();
  });
  document.getElementById("methOpenDocBtn")?.addEventListener("click", () => {
    closeMethodologyModal();
    openDocModal("07_Методика_проектирования_и_расширения_плейбуков.md");
  });

  // --- SVG RISK RADAR & PITCH SLIDE ---
  const radarAxes = [
    { label: "Объёмы и отчёты", codes: ["V1", "V2", "V3"], base: 0.22 },
    { label: "Конкуренция и сеть", codes: ["R1", "R2", "R3"], base: 0.2 },
    { label: "Скорость и клиент", codes: ["C1", "C2", "C3"], base: 0.25 },
    { label: "Отечественный стек", codes: ["C4"], base: 0.25 },
    { label: "Гигиена доступа", codes: ["S1"], base: 0.2 },
    { label: "Доступность, ЭД и логи", codes: ["U1", "U2", "O1", "O2"], base: 0.22 },
  ];

  function buildRadarSvg(items, effectiveDepth, size = 250) {
    const activeSet = new Set(items.map(i => i.card.code));
    const depthMult = effectiveDepth === "standard" ? 1.0 : 0.78;
    const cx = size / 2;
    const cy = size / 2;
    const rMax = size * 0.29;
    const n = radarAxes.length;

    const pt = (idx, ratio) => {
      const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
      return [cx + rMax * ratio * Math.cos(ang), cy + rMax * ratio * Math.sin(ang)];
    };

    const rings = [0.25, 0.5, 0.75, 1].map(lvl => {
      const pts = radarAxes.map((_, i) => pt(i, lvl).map(v => v.toFixed(1)).join(",")).join(" ");
      return `<polygon points="${pts}" fill="none" stroke="var(--border)" stroke-width="1" />`;
    }).join("");

    const spokes = radarAxes.map((_, i) => {
      const [x, y] = pt(i, 1);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" />`;
    }).join("");

    const basePts = radarAxes.map((ax, i) => pt(i, ax.base).map(v => v.toFixed(1)).join(",")).join(" ");
    const propPts = radarAxes.map((ax, i) => {
      const hit = ax.codes.filter(c => activeSet.has(c)).length;
      const ratio = hit === 0 ? ax.base : Math.max(ax.base, (0.45 + 0.55 * (hit / ax.codes.length)) * depthMult);
      return pt(i, Math.min(1, ratio)).map(v => v.toFixed(1)).join(",");
    }).join(" ");

    const propColor = state.zeroTolerance ? "var(--danger)" : "var(--primary)";
    const propFill = state.zeroTolerance ? "rgba(220, 38, 38, 0.18)" : "rgba(37, 99, 235, 0.18)";

    const labels = radarAxes.map((ax, i) => {
      const [x, y] = pt(i, 1.24);
      const anchor = Math.abs(x - cx) < 8 ? "middle" : (x > cx ? "start" : "end");
      return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${anchor}" fill="var(--text-muted)" font-size="10.5" font-weight="600" font-family="var(--font)">${escapeHtml(ax.label)}</text>`;
    }).join("");

    return `
      <svg class="radar-svg" width="${size + 190}" height="${size}" viewBox="-95 0 ${size + 190} ${size}" role="img" aria-label="Диаграмма покрытия рисков">
        ${rings}
        ${spokes}
        <polygon points="${basePts}" fill="rgba(100,116,139,0.12)" stroke="var(--text-soft)" stroke-width="1.5" stroke-dasharray="4 3" />
        <polygon points="${propPts}" fill="${propFill}" stroke="${propColor}" stroke-width="2.2" />
        ${labels}
      </svg>
    `;
  }

  function renderRadarBox(items, effectiveDepth) {
    const box = document.getElementById("builderRadarBox");
    if (!box) return;
    if (items.length === 0) {
      box.innerHTML = `<div class="radar-title">Покрытие рисков: не выбрано ни одного вида</div>`;
      return;
    }
    const propDot = state.zeroTolerance ? "leg-dot-zt" : "leg-dot-prop";
    box.innerHTML = `
      <div class="radar-title">Покрытие пограничных рисков (До и После)</div>
      ${buildRadarSvg(items, effectiveDepth, 220)}
      <div class="radar-legend">
        <span class="leg-item"><i class="leg-dot-base"></i> Базовый контур</span>
        <span class="leg-item"><i class="${propDot}"></i> С выбранным предложением</span>
      </div>
    `;
  }

  function openPitchModal() {
    const { macro, items, effectiveDepth } = computeScope();
    if (!items.length) return;
    const minDays = items.length * (effectiveDepth === "standard" ? 3 : 1);
    const maxDays = items.length * (effectiveDepth === "standard" ? 5 : 2);
    const depthLabel = effectiveDepth === "standard" ? "Стандарт (полный прогон)" : "Экспресс (1–2 дн./вид)";
    const layersNames = DATA.techLayers.filter(l => state.layers.has(l.id)).map(l => l.name).join(" · ");
    const propDot = state.zeroTolerance ? "leg-dot-zt" : "leg-dot-prop";

    document.getElementById("pitchTitle").textContent = macro ? macro.name : "Индивидуальное предложение";
    document.getElementById("pitchBody").innerHTML = `
      <div class="pitch-head-banner ${state.zeroTolerance ? "is-zt" : ""}">
        <div>
          <div style="font-size:12.5px;color:var(--text-soft)">Архитектура: ${escapeHtml(layersNames)}</div>
          <div style="font-weight:700;font-size:14.5px;margin-top:2px;">
            ${state.zeroTolerance ? "Особый режим приёмки: «Нулевая терпимость к дефектам»" : "Стандартный режим приёмки на стыках базового тестирования"}
          </div>
        </div>
        <div class="pitch-metrics-inline">
          <div><strong>${items.length}</strong><span>видов проверок</span></div>
          <div><strong>${effectiveDepth === "standard" ? "Стандарт" : "Экспресс"}</strong><span>${depthLabel}</span></div>
          <div><strong>${minDays}–${maxDays}</strong><span>чел.-дней (ориентир)</span></div>
        </div>
      </div>

      <div class="pitch-grid">
        <div>
          <div class="radar-box" style="padding:16px;">
            <div class="radar-title">Сравнение покрытия рисков</div>
            ${buildRadarSvg(items, effectiveDepth, 265)}
            <div class="radar-legend">
              <span class="leg-item"><i class="leg-dot-base"></i> Только базовый контур</span>
              <span class="leg-item"><i class="${propDot}"></i> С нашим предложением</span>
            </div>
          </div>
          <div class="pb-meta-box" style="margin-top:12px;">
            <h4>Честные границы подхода</h4>
            <p style="margin:0;">${state.logAccess ? "Работа ведётся снаружи + в режиме Gray-box через read-only доступ к логам (и при поставке — О1). Исходный код, прямое изменение прода и аттестация ФСТЭК не подменяются." : "Все проверки, кроме развёртывания с нуля, проводятся снаружи без доступа к исходному коду и спецсредств взлома. Работы по информационной безопасности (пентест, аттестация ФСТЭК) не подменяются."}</p>
          </div>
        </div>

        <div>
          <div class="modal-field-label" style="margin-bottom:8px;">Что включаем и какие инциденты предотвращаем</div>
          <div class="pitch-list">
            ${items.map(({ card, reason }) => `
              <div class="pitch-row">
                <div class="pitch-row-top">
                  <strong>${escapeHtml(card.title)}</strong>
                  <span class="res-reason ${reason.type === "prio" ? "reason-prio" : reason.type === "layer" ? "reason-layer" : reason.type === "zt" ? "reason-zt" : reason.type === "log" ? "reason-log" : "reason-trig"}">${escapeHtml(reason.label)}</span>
                </div>
                <div class="pitch-row-risk">${formatRich(card.incident)}</div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;
    document.getElementById("pitchModal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closePitchModal() {
    document.getElementById("pitchModal").hidden = true;
    document.body.style.overflow = "";
  }

  document.getElementById("openPitchBtn")?.addEventListener("click", openPitchModal);
  document.getElementById("pitchCloseBtn")?.addEventListener("click", closePitchModal);
  document.getElementById("pitchModal")?.addEventListener("click", (e) => {
    if (e.target.id === "pitchModal") closePitchModal();
  });
  document.getElementById("pitchCopyBtn")?.addEventListener("click", () => {
    document.getElementById("copyOfferBtn").click();
  });
  document.getElementById("pitchPrintBtn")?.addEventListener("click", () => {
    document.body.classList.add("printing-pitch");
    window.print();
    setTimeout(() => document.body.classList.remove("printing-pitch"), 500);
  });
  window.addEventListener("afterprint", () => document.body.classList.remove("printing-pitch"));

  // Init all views
  renderOverviewMacros();
  renderBuilderControls();
  renderBuilderResult();
  renderCatalog();
  initPlaybookFilters();
  renderPlaybooks();
  renderTools();
  renderStandards();
  renderDocs();
})();
