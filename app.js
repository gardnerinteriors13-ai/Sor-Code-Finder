const STORAGE_KEY = "sorTenantReportDraft.v2";
const CUSTOM_KEY = "sorTenantReportCustomBank.v2";
const AUTH_KEY = "sorCodeFinderUnlocked.v2.2";
// Prototype password is: healthyhomes
// This is a client-side gate for testing, not real security.
const AUTH_PASSWORD = atob("aGVhbHRoeWhvbWVz");
let appInitialised = false;

const baseItems = window.SOR_APP_DATA || [];
const codeBook = window.SOR_CODE_BOOK || [];
const visualSurveyData = window.VISUAL_SURVEY_DATA || { categories: [], rooms: [] };
let currentVisualCategory = "damp-mould";
let currentVisualRoom = "bedroom";
let currentVisualHotspot = null;
let currentVisualSymptom = null;
let customItems = loadJSON(CUSTOM_KEY, []);
let selectedIds = new Set();
let currentCategory = "All";
let currentCodeCategory = "All";

const $ = (id) => document.getElementById(id);
const fields = [
  "propertyAddress", "tenantName", "surveyDate", "surveyor", "roomsInspected",
  "urgency", "hhCategory", "photosTaken", "surveyNotes",
  "includeTenantAdvice", "includeNextSteps", "includeInternalCodes"
];

function allItems() {
  return [...baseItems, ...customItems];
}

function loadJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function saveJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function unlockScreen() {
  const gate = $("authGate");
  const shell = $("appShell");
  if (gate) gate.hidden = true;
  if (shell) shell.hidden = false;
  if (!appInitialised) initApp();
}

function lockScreen(message = "") {
  const gate = $("authGate");
  const shell = $("appShell");
  if (gate) gate.hidden = false;
  if (shell) shell.hidden = true;
  if ($("authMessage")) $("authMessage").textContent = message;
  setTimeout(() => $("appPassword")?.focus(), 0);
}

function tryUnlock() {
  const password = $("appPassword")?.value || "";
  const message = $("authMessage");
  if (!password.trim()) {
    if (message) message.textContent = "Password needed.";
    return;
  }

  if (password.trim() === AUTH_PASSWORD) {
    if ($("rememberUnlock")?.checked) localStorage.setItem(AUTH_KEY, "true");
    unlockScreen();
    return;
  }

  if (message) message.textContent = "Wrong password.";
  if ($("appPassword")) $("appPassword").value = "";
}

function wireAuth() {
  $("unlockApp")?.addEventListener("click", tryUnlock);
  $("appPassword")?.addEventListener("keydown", event => {
    if (event.key === "Enter") tryUnlock();
  });

  if (localStorage.getItem(AUTH_KEY) === "true") unlockScreen();
  else lockScreen();
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>'"]/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  }[char]));
}

function normalise(value = "") {
  return String(value).toLowerCase().trim();
}

function tokenMatches(haystack, word) {
  if (/^\d+$/.test(word)) return haystack.includes(word);
  if (word.length <= 2) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(haystack);
  }
  return haystack.includes(word);
}

function itemMatches(item, query) {
  if (!query) return true;
  const words = normalise(query).split(/\s+/).filter(Boolean);
  const haystack = normalise([
    item.title,
    item.category,
    item.section,
    item.subsection,
    item.trade,
    item.code,
    item.description,
    item.internalWording,
    item.tenantText,
    ...(item.tags || [])
  ].join(" "));
  return words.every(word => tokenMatches(haystack, word));
}

function allCodeItems() {
  const curated = allItems()
    .filter(item => item.code)
    .map(item => ({ ...item, source: "Common actions" }));

  const seen = new Set(curated.map(item => `${item.code || ""}|${item.description || item.title || ""}`));
  const book = codeBook
    .filter(item => item.code)
    .filter(item => {
      const key = `${item.code || ""}|${item.description || item.title || ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(item => ({ ...item, source: "Full SOR code book" }));

  return [...curated, ...book];
}

function getBuilderCategories() {
  return ["All", ...Array.from(new Set(allItems().map(item => item.category))).sort()];
}

function getCodeCategories() {
  return ["All", ...Array.from(new Set(allCodeItems().map(item => item.category || "SOR Code Book"))).sort()];
}

function populateFilters() {
  const builderCategories = getBuilderCategories();
  const codeCategories = getCodeCategories();

  const builderSelect = $("categoryFilter");
  if (builderSelect) {
    const current = builderSelect.value || currentCategory || "All";
    builderSelect.innerHTML = builderCategories.map(cat => `<option${cat === current ? " selected" : ""}>${escapeHTML(cat)}</option>`).join("");
  }

  const codeSelect = $("codeCategoryFilter");
  if (codeSelect) {
    const current = codeSelect.value || currentCodeCategory || "All";
    codeSelect.innerHTML = codeCategories.map(cat => `<option${cat === current ? " selected" : ""}>${escapeHTML(cat)}</option>`).join("");
  }

  renderChips(builderCategories);
}

function renderChips(categories) {
  const chipWrap = $("categoryChips");
  chipWrap.innerHTML = categories.map(cat => `<button class="chip ${cat === currentCategory ? "active" : ""}" data-category="${escapeHTML(cat)}">${escapeHTML(cat)}</button>`).join("");
  chipWrap.querySelectorAll(".chip").forEach(chip => chip.addEventListener("click", () => {
    currentCategory = chip.dataset.category;
    $("categoryFilter").value = currentCategory;
    renderOptions();
  }));
}

function renderOptions() {
  populateFilters();
  const query = normalise($("optionSearch").value);
  const items = allItems().filter(item => (currentCategory === "All" || item.category === currentCategory) && itemMatches(item, query));
  const list = $("optionList");
  if (!items.length) {
    list.innerHTML = `<div class="empty">No matching options. Apparently even the SOR has limits.</div>`;
    updateOutputs();
    return;
  }
  list.innerHTML = items.map(item => {
    const checked = selectedIds.has(item.id);
    const code = item.code ? ` · ${item.code}` : "";
    return `<label class="option-card ${checked ? "checked" : ""}">
      <input type="checkbox" data-id="${escapeHTML(item.id)}" ${checked ? "checked" : ""} />
      <span><strong>${escapeHTML(item.title)}</strong><small>${escapeHTML(item.category)}${escapeHTML(code)}<br>${escapeHTML(item.tenantText || item.internalWording || "")}</small></span>
    </label>`;
  }).join("");

  list.querySelectorAll("input[type='checkbox']").forEach(input => input.addEventListener("change", () => {
    if (input.checked) selectedIds.add(input.dataset.id);
    else selectedIds.delete(input.dataset.id);
    renderOptions();
  }));
  updateOutputs();
}

function selectedItems() {
  const map = new Map(allItems().map(item => [item.id, item]));
  return [...selectedIds].map(id => map.get(id)).filter(Boolean);
}

function getFieldValue(id) {
  const el = $(id);
  return el.type === "checkbox" ? el.checked : el.value.trim();
}

function getSurvey() {
  return Object.fromEntries(fields.map(id => [id, getFieldValue(id)]));
}

function buildReportHTML() {
  const survey = getSurvey();
  const items = selectedItems();
  const findings = items.filter(i => i.actionType === "finding");
  const causes = items.filter(i => i.actionType === "cause");
  const works = items.filter(i => i.actionType === "work");
  const advice = items.filter(i => i.actionType === "advice");

  if (!items.length && !survey.propertyAddress && !survey.roomsInspected) {
    return `<p class="blank">Start by entering survey details and selecting findings. The report will build here, because apparently paperwork now breeds its own paperwork.</p>`;
  }

  const addressLine = survey.propertyAddress ? `<p><strong>Property:</strong> ${escapeHTML(survey.propertyAddress)}</p>` : "";
  const tenantLine = survey.tenantName ? `<p><strong>Tenant:</strong> ${escapeHTML(survey.tenantName)}</p>` : "";
  const meta = `<p><strong>Survey date:</strong> ${escapeHTML(survey.surveyDate || "Not stated")}<br>
    <strong>Surveyor:</strong> ${escapeHTML(survey.surveyor || "Not stated")}<br>
    <strong>Rooms inspected:</strong> ${escapeHTML(survey.roomsInspected || "Not stated")}<br>
    <strong>Priority:</strong> ${escapeHTML(survey.urgency || "Routine")} · ${escapeHTML(survey.hhCategory || "Not assigned")}<br>
    <strong>Photos taken:</strong> ${escapeHTML(survey.photosTaken || "Not stated")}</p>`;

  let html = `<h3>Tenant Friendly Survey Summary</h3>${addressLine}${tenantLine}${meta}
    <p>Thank you for allowing us to inspect your home. We attended to review the reported damp, mould or condensation concerns and identify what repairs or improvements may be required.</p>`;

  if (survey.surveyNotes) {
    html += `<h3>Important notes</h3><p>${escapeHTML(survey.surveyNotes)}</p>`;
  }

  html += sectionList("What we found", findings);
  html += sectionList("Why this may be happening", causes);
  html += sectionList("Recommended works", works);

  if (survey.includeTenantAdvice) {
    const adviceItems = advice.length ? advice : [];
    html += sectionList("Helpful tenant notes", adviceItems);
  }

  if (survey.includeNextSteps) {
    html += `<h3>What happens next</h3><p>The recommended works will now be reviewed and arranged by the repairs team. Some works may require a follow-up appointment, access to affected rooms, or temporary removal of items from the working area.</p>`;
  }

  return html;
}

function sectionList(title, items) {
  if (!items.length) return "";
  return `<h3>${escapeHTML(title)}</h3><ul>${items.map(item => `<li>${escapeHTML(item.tenantText || item.title)}</li>`).join("")}</ul>`;
}

function reportPlainText() {
  const clone = document.createElement("div");
  clone.innerHTML = buildReportHTML().replace(/<li>/g, "• ").replace(/<\/li>/g, "\n").replace(/<\/h3>/g, "\n").replace(/<\/p>/g, "\n\n");
  return clone.textContent.replace(/\n{3,}/g, "\n\n").trim();
}

function updateOutputs() {
  $("selectedCount").textContent = `${selectedIds.size} selected`;
  $("reportPreview").innerHTML = buildReportHTML();
  renderActionsTable();
  renderCodeResults();
  renderBank();
}

function renderActionsTable() {
  const tbody = $("actionsTable").querySelector("tbody");
  const survey = getSurvey();
  const rows = selectedItems().filter(i => i.actionType === "work" || i.code || i.internalWording);
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty">No internal actions selected yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(item => `<tr>
    <td>${escapeHTML(survey.includeInternalCodes ? (item.code || "-") : "Hidden")}</td>
    <td>${escapeHTML(item.description || item.title)}</td>
    <td>${escapeHTML(item.uom || "-")}</td>
    <td>${escapeHTML(item.rate || "-")}</td>
    <td>${escapeHTML(item.internalWording || "-")}</td>
  </tr>`).join("");
}

function actionText() {
  return selectedItems().filter(i => i.actionType === "work" || i.code || i.internalWording).map(item => {
    return `${item.code || "-"}\t${item.description || item.title}\t${item.uom || "-"}\t${item.rate || "-"}\t${item.internalWording || "-"}`;
  }).join("\n");
}

function csvText() {
  const header = ["Code", "Description", "UOM", "Rate", "Internal wording"];
  const rows = selectedItems().filter(i => i.actionType === "work" || i.code || i.internalWording)
    .map(item => [item.code || "", item.description || item.title, item.uom || "", item.rate || "", item.internalWording || ""]);
  return [header, ...rows].map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
}

async function copyText(text, status = "Copied") {
  const value = String(text || "").trim();
  if (!value) {
    toast("Nothing to copy");
    return false;
  }
  let copied = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      copied = true;
    }
  } catch { /* Try the on-page copy fallback. */ }
  if (!copied) {
    try { copied = fallbackCopy(value); }
    catch { /* Both clipboard methods were unavailable. */ }
  }
  toast(copied ? status : "Couldn’t copy. Try selecting the text manually.");
  return copied;
}

function fallbackCopy(text) {
  const active = document.activeElement;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand("copy");
  } finally {
    textarea.remove();
    active?.focus({ preventScroll: true });
  }
}

function downloadFile(filename, content, type = "text/plain") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function toast(message) {
  const status = $("saveStatus");
  status.textContent = message;
  status.classList.remove("muted-pill");
  setTimeout(() => {
    status.textContent = "Saved locally";
    status.classList.add("muted-pill");
  }, 1400);
}

function saveDraft() {
  saveJSON(STORAGE_KEY, { survey: getSurvey(), selectedIds: [...selectedIds] });
  toast("Draft saved");
}

function loadDraft() {
  const draft = loadJSON(STORAGE_KEY, null);
  if (!draft) return;
  Object.entries(draft.survey || {}).forEach(([id, value]) => {
    const el = $(id);
    if (!el) return;
    if (el.type === "checkbox") el.checked = Boolean(value);
    else el.value = value;
  });
  selectedIds = new Set(draft.selectedIds || []);
}

function clearDraft() {
  localStorage.removeItem(STORAGE_KEY);
  selectedIds.clear();
  fields.forEach(id => {
    const el = $(id);
    if (!el) return;
    if (el.type === "checkbox") el.checked = ["includeTenantAdvice", "includeNextSteps", "includeInternalCodes"].includes(id);
    else if (el.tagName === "SELECT") el.selectedIndex = 0;
    else el.value = "";
  });
  setToday();
  renderOptions();
  toast("Cleared");
}

function setToday() {
  if (!$("surveyDate").value) $("surveyDate").value = new Date().toISOString().slice(0, 10);
}

function codeLine(item) {
  return `${item.code || "-"} - ${item.title || item.description || "SOR item"}`;
}

function codeFullCopy(item) {
  return [
    `Code: ${item.code || "-"}`,
    `Description: ${item.description || item.title || "-"}`,
    `UOM: ${item.uom || "-"}`,
    `Rate: ${item.rate || "-"}`,
    `Works wording: ${item.internalWording || "-"}`
  ].join("\n");
}

const SOR_LEAGUE_KEY = "sorCodeCopyCounts.v1";
const sorCodeKey = value => String(value || "").trim().toUpperCase();
let sessionCopyCounts = new Map();
let sorCopyStorageUnavailable = false;
let leagueWasOpen = false;
let codeLookupActive = false;

function getSorCopyCounts() {
  if (sorCopyStorageUnavailable) return new Map(sessionCopyCounts);
  try {
    const raw = JSON.parse(localStorage.getItem(SOR_LEAGUE_KEY) || "[]");
    if (Array.isArray(raw)) return new Map(raw.filter(pair => Array.isArray(pair) &&
      pair.length === 2 && typeof pair[0] === "string" &&
      Number.isSafeInteger(pair[1]) && pair[1] > 0));
  } catch { /* Browsers can block storage. */ }
  return new Map(sessionCopyCounts);
}

function recordSorCopy(code) {
  const key = sorCodeKey(code);
  if (!key) return;
  const counts = getSorCopyCounts();
  counts.set(key, Math.min(Number.MAX_SAFE_INTEGER, (counts.get(key) || 0) + 1));
  sessionCopyCounts = counts;
  try { localStorage.setItem(SOR_LEAGUE_KEY, JSON.stringify([...counts])); }
  catch { sorCopyStorageUnavailable = true; }
}

function rankSorCopies(counts) {
  return [...counts].sort(([a, countA], [b, countB]) =>
    (countB - countA) || a.localeCompare(b, "en-GB", { numeric: true }));
}

function renderSorLeague(focusCode = "") {
  const wrap = $("sorLeagueRows");
  if (!wrap) return;
  const ranking = rankSorCopies(getSorCopyCounts()).slice(0, 10);
  $("sorLeagueEmpty").hidden = ranking.length > 0;
  $("sorLeagueTable").hidden = !ranking.length;
  if (!ranking.length) {
    wrap.innerHTML = "";
    return;
  }

  const catalog = new Map();
  for (const item of allCodeItems()) {
    const key = sorCodeKey(item.code);
    if (!catalog.has(key)) catalog.set(key, item);
  }
  let rank = 0;
  wrap.innerHTML = ranking.map(([key, count], i) => {
    if (i === 0 || ranking[i - 1][1] !== count) rank = i + 1;
    const item = catalog.get(key);
    const code = item?.code || key;
    return `<tr><td class="sor-league-rank">${rank}</td>
      <th scope="row"><button class="code-pill" type="button" data-sor-code="${escapeHTML(code)}" data-copy="${escapeHTML(code)}" data-status="Code copied" aria-label="Copy code ${escapeHTML(code)}">${escapeHTML(code)}</button><span class="sor-league-description">${escapeHTML(item?.description || item?.title || "")}</span></th>
      <td class="sor-league-count">${count.toLocaleString("en-GB")}</td></tr>`;
  }).join("");
  wireCopyButtons(wrap);
  if (focusCode) {
    [...wrap.querySelectorAll("button[data-sor-code]")].find(button =>
      sorCodeKey(button.dataset.sorCode) === sorCodeKey(focusCode))?.focus({ preventScroll: true });
  }
}

function renderCodeResults() {
  const query = normalise($("codeSearch")?.value || "");
  const category = currentCodeCategory;
  const wrap = $("codeResults");
  if (!wrap) return;
  const league = $("sorLeague");
  const isLookup = !!query || category !== "All";
  if (league && isLookup !== codeLookupActive) {
    if (isLookup) {
      leagueWasOpen = league.open;
      league.open = false;
    } else if (leagueWasOpen) {
      league.open = true;
    }
    codeLookupActive = isLookup;
  }

  const allCodes = allCodeItems();
  const filtered = allCodes.filter(item =>
    item.code &&
    (category === "All" || item.category === category) &&
    itemMatches(item, query)
  );

  const totalLoaded = codeBook.length;
  const limit = 120;
  const visible = filtered.slice(0, limit);

  if ($("codeCount")) {
    if (!query && category === "All") $("codeCount").textContent = `${totalLoaded.toLocaleString()} codes loaded`;
    else $("codeCount").textContent = `${filtered.length.toLocaleString()} result${filtered.length === 1 ? "" : "s"}`;
  }

  if (!query && category === "All") {
    wrap.innerHTML = `<div class="empty">Full SOR code book loaded: ${totalLoaded.toLocaleString()} codes. Search above for things like <strong>brick seal</strong>, <strong>remove wc</strong>, <strong>thermal board</strong>, <strong>boxing</strong>, or <strong>concrete dpc</strong>.</div>`;
    return;
  }

  if (!filtered.length) {
    wrap.innerHTML = `<div class="empty">No code found. Try fewer words, for example "cill" instead of "door cill repair", because the SOR was apparently written by a committee allergic to normal speech.</div>`;
    return;
  }

  const moreNote = filtered.length > limit
    ? `<div class="empty">Showing first ${limit} of ${filtered.length.toLocaleString()} results. Narrow the search unless you enjoy scrolling like it's a punishment.</div>`
    : "";

  wrap.innerHTML = moreNote + visible.map(item => `<article class="code-card" data-sor-code="${escapeHTML(item.code || "")}">
    <header>
      <div>
        <h3>${escapeHTML(item.title)}</h3>
        <button class="code-pill" type="button" data-copy="${escapeHTML(item.code || "")}" data-status="Code copied">${escapeHTML(item.code || "-")}</button>
      </div>
      <div class="card-copy-actions">
        <button class="mini-btn" type="button" data-copy="${escapeHTML(codeLine(item))}" data-status="Code line copied">Copy code</button>
        <button class="mini-btn" type="button" data-copy="${escapeHTML(item.internalWording || item.description || item.title || "")}" data-status="Works wording copied">Copy wording</button>
        <button class="mini-btn" type="button" data-copy="${escapeHTML(codeFullCopy(item))}" data-status="Full item copied">Copy full</button>
      </div>
    </header>
    <p>${escapeHTML(item.description || item.internalWording || "")}</p>
    <div class="code-meta">
      <span class="meta">${escapeHTML(item.category || "SOR")}</span>
      ${item.section ? `<span class="meta">${escapeHTML(item.section)}</span>` : ""}
      ${item.trade ? `<span class="meta">Trade: ${escapeHTML(item.trade)}</span>` : ""}
      <span class="meta">UOM: ${escapeHTML(item.uom || "-")}</span>
      <span class="meta">Rate: ${escapeHTML(item.rate || "-")}</span>
      <span class="meta">${escapeHTML(item.source || "SOR")}</span>
    </div>
    <p><strong>Works wording:</strong> ${escapeHTML(item.internalWording || "-")}</p>
  </article>`).join("");

  wireCopyButtons(wrap);
}

function wireCopyButtons(scope = document) {
  scope.querySelectorAll("[data-copy]").forEach(button => {
    if (button.dataset.copyWired === "true") return;
    button.dataset.copyWired = "true";
    button.addEventListener("click", async event => {
      event.preventDefault();
      event.stopPropagation();
      const code = button.closest("[data-sor-code]")?.dataset.sorCode;
      const copied = await copyText(button.dataset.copy || "", button.dataset.status || "Copied");
      if (copied && code) {
        const restoreFocus = button.matches("#sorLeagueRows button") && document.activeElement === button;
        recordSorCopy(code);
        renderSorLeague(restoreFocus ? code : "");
      }
    });
  });
}

function renderBank() {
  const list = $("bankList");
  if (!list) return;
  const items = allItems();
  $("bankCount").textContent = `${items.length} report items`;
  list.innerHTML = items.map(item => `<article class="bank-card">
    <header>
      <div>
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.tenantText || "No tenant wording")}</p>
      </div>
      <span class="pill">${escapeHTML(item.category)}</span>
    </header>
    <div class="code-meta"><span class="meta">Code: ${escapeHTML(item.code || "-")}</span><span class="meta">UOM: ${escapeHTML(item.uom || "-")}</span><span class="meta">Rate: ${escapeHTML(item.rate || "-")}</span></div>
    <div class="card-copy-actions">
      <button class="mini-btn" type="button" data-copy="${escapeHTML(item.tenantText || item.title || "")}" data-status="Tenant wording copied">Copy tenant wording</button>
      <button class="mini-btn" type="button" data-copy="${escapeHTML(item.internalWording || item.description || item.title || "")}" data-status="Internal wording copied">Copy internal wording</button>
      ${item.code ? `<button class="mini-btn" type="button" data-copy="${escapeHTML(item.code)}" data-status="Code copied">Copy code</button>` : ""}
    </div>
  </article>`).join("");
  wireCopyButtons(list);
}

function addCustomItem() {
  const title = $("customTitle").value.trim();
  if (!title) { toast("Title needed"); return; }
  const item = {
    id: `custom-${Date.now()}`,
    title,
    category: $("customCategory").value.trim() || "Custom",
    code: $("customCode").value.trim(),
    uom: $("customUom").value.trim(),
    rate: $("customRate").value.trim(),
    description: $("customDescription").value.trim(),
    tenantText: $("customTenant").value.trim(),
    internalWording: $("customInternal").value.trim(),
    tags: [],
    actionType: $("customCode").value.trim() ? "work" : "finding"
  };
  customItems.push(item);
  saveJSON(CUSTOM_KEY, customItems);
  ["customTitle", "customCategory", "customCode", "customUom", "customRate", "customDescription", "customTenant", "customInternal"].forEach(id => $(id).value = "");
  populateFilters();
  renderOptions();
  toast("Custom item added");
}

function resetCustomBank() {
  customItems = [];
  localStorage.removeItem(CUSTOM_KEY);
  populateFilters();
  renderOptions();
  toast("Custom bank reset");
}


function getVisualRooms() {
  return (visualSurveyData.rooms || []).filter(room => room.category === currentVisualCategory);
}

function getVisualRoom() {
  return getVisualRooms().find(room => room.id === currentVisualRoom) || getVisualRooms()[0] || null;
}

function getVisualHotspot() {
  const room = getVisualRoom();
  if (!room) return null;
  return (room.hotspots || []).find(hotspot => hotspot.id === currentVisualHotspot) || null;
}

function getVisualSymptom() {
  const hotspot = getVisualHotspot();
  if (!hotspot) return null;
  return (hotspot.symptoms || []).find(symptom => symptom.id === currentVisualSymptom) || null;
}

function renderVisualBuilder() {
  renderVisualCategories();
  renderVisualRooms();
  renderVisualDiagram();
  renderVisualIssuePanel();
  renderVisualBundlePanel();
}

function renderVisualCategories() {
  const wrap = $("visualCategoryList");
  if (!wrap) return;
  wrap.innerHTML = (visualSurveyData.categories || []).map(category => {
    const active = category.id === currentVisualCategory;
    const disabled = category.enabled === false;
    return `<button class="visual-choice ${active ? "active" : ""}" type="button" data-category="${escapeHTML(category.id)}" ${disabled ? "disabled" : ""}>
      <strong>${escapeHTML(category.title)}</strong>
      <small>${escapeHTML(category.subtitle || "")}${disabled ? " · parked for later" : ""}</small>
    </button>`;
  }).join("");
  wrap.querySelectorAll("button[data-category]:not([disabled])").forEach(button => {
    button.addEventListener("click", () => {
      currentVisualCategory = button.dataset.category;
      currentVisualRoom = getVisualRooms()[0]?.id || "";
      currentVisualHotspot = null;
      currentVisualSymptom = null;
      renderVisualBuilder();
    });
  });
}

function renderVisualRooms() {
  const wrap = $("visualRoomList");
  if (!wrap) return;
  const rooms = getVisualRooms();
  if (!rooms.some(room => room.id === currentVisualRoom)) currentVisualRoom = rooms[0]?.id || "";
  wrap.innerHTML = rooms.map(room => `<button class="visual-choice compact ${room.id === currentVisualRoom ? "active" : ""}" type="button" data-room="${escapeHTML(room.id)}">
    <strong>${escapeHTML(room.title)}</strong>
    <small>${escapeHTML(room.hint || "")}</small>
  </button>`).join("");
  wrap.querySelectorAll("button[data-room]").forEach(button => {
    button.addEventListener("click", () => {
      currentVisualRoom = button.dataset.room;
      currentVisualHotspot = null;
      currentVisualSymptom = null;
      renderVisualBuilder();
    });
  });
}

function roomSvg(type) {
  if (type === "bathroom") {
    return `<svg class="room-svg" viewBox="0 0 100 70" aria-hidden="true">
      <rect x="4" y="4" width="92" height="62" rx="4" class="svg-wall" />
      <path d="M4 48 H96 V66 H4 Z" class="svg-floor" />
      <rect x="56" y="47" width="31" height="11" rx="3" class="svg-fixture" />
      <circle cx="24" cy="53" r="6" class="svg-fixture" />
      <rect x="73" y="10" width="12" height="12" rx="2" class="svg-vent" />
      <path d="M10 12 C24 6 44 8 55 13" class="svg-ceiling-line" />
    </svg>`;
  }
  if (type === "kitchen") {
    return `<svg class="room-svg" viewBox="0 0 100 70" aria-hidden="true">
      <rect x="4" y="4" width="92" height="62" rx="4" class="svg-wall" />
      <path d="M4 50 H96 V66 H4 Z" class="svg-floor" />
      <rect x="14" y="18" width="22" height="16" rx="2" class="svg-window" />
      <rect x="18" y="47" width="64" height="12" rx="2" class="svg-fixture" />
      <rect x="43" y="42" width="14" height="7" rx="2" class="svg-sink" />
      <rect x="72" y="15" width="10" height="10" rx="2" class="svg-vent" />
    </svg>`;
  }
  if (type === "external") {
    return `<svg class="room-svg" viewBox="0 0 100 70" aria-hidden="true">
      <rect x="14" y="8" width="68" height="52" rx="2" class="svg-wall" />
      <path d="M8 60 H92 V68 H8 Z" class="svg-ground" />
      <path d="M18 60 H70 L82 68 H28 Z" class="svg-path" />
      <rect x="24" y="22" width="15" height="14" rx="2" class="svg-window" />
      <rect x="56" y="22" width="13" height="28" rx="2" class="svg-door" />
      <path d="M82 8 V57" class="svg-pipe" />
      <path d="M28 18 L36 41 M34 36 L43 48" class="svg-crack" />
      <rect x="17" y="51" width="62" height="8" class="svg-plinth" />
    </svg>`;
  }
  return `<svg class="room-svg" viewBox="0 0 100 70" aria-hidden="true">
    <rect x="4" y="4" width="92" height="62" rx="4" class="svg-wall" />
    <path d="M4 47 H96 V66 H4 Z" class="svg-floor" />
    <rect x="59" y="17" width="20" height="18" rx="2" class="svg-window" />
    <rect x="12" y="51" width="28" height="10" rx="2" class="svg-furniture" />
    <rect x="75" y="36" width="10" height="8" rx="2" class="svg-vent" />
    <path d="M4 47 H96" class="svg-skirting" />
  </svg>`;
}

const surveyRoomScenes = {
  "bedroom": {
    "image": "render-bedroom.webp",
    "points": {
      "mould-patch": [
        27,
        27
      ],
      "window-reveal": [
        45,
        35
      ],
      "vent": [
        86,
        17
      ],
      "damp-staining": [
        81,
        63
      ],
      "behind-furniture-zone": [
        14,
        53
      ]
    }
  },
  "living": {
    "image": "render-living.webp",
    "points": {
      "external-wall-mould": [
        16,
        41
      ],
      "chimney-staining": [
        51,
        44
      ],
      "window-reveal": [
        83,
        35
      ],
      "lower-wall": [
        32,
        74
      ]
    }
  },
  "bathroom": {
    "image": "render-bathroom.webp",
    "points": {
      "ceiling-mould": [
        46,
        7
      ],
      "extractor": [
        66,
        20
      ],
      "bath-sealant": [
        73,
        67
      ],
      "wc-boxing": [
        22,
        76
      ],
      "damp-stained-wall": [
        54,
        50
      ]
    }
  },
  "kitchen": {
    "image": "render-kitchen.webp",
    "points": {
      "sink-leak": [
        40,
        60
      ],
      "extractor-vent": [
        71,
        15
      ],
      "window-reveal": [
        20,
        28
      ],
      "wall-staining": [
        60,
        44
      ]
    }
  },
  "external": {
    "image": "render-external.webp",
    "points": {
      "concrete-path": [
        42,
        93
      ],
      "render-plinth": [
        66,
        88
      ],
      "cracked-wall": [
        34,
        51
      ],
      "rainwater-goods": [
        88,
        30
      ],
      "airbrick": [
        27,
        87
      ]
    }
  }
};

function renderVisualDiagram() {
  const room = getVisualRoom();
  const title = $("visualRoomTitle");
  const hint = $("visualRoomHint");
  const wrap = $("visualDiagram");
  if (!room || !wrap) return;
  if (title) title.textContent = room.title;
  if (hint) hint.textContent = room.hint || "";

  const scene = surveyRoomScenes[room.type];
  const hotspots = room.hotspots || [];
  wrap.classList.add("rendered-inspection");
  const controls = hotspots.map((hotspot, i) => {
    const point = scene?.points[hotspot.id] || [Number(hotspot.x) || 50, Number(hotspot.y) || 50];
    const active = hotspot.id === currentVisualHotspot;
    return `<button class="inspection-pin" type="button" style="left:${point[0]}%;top:${point[1]}%;" data-hotspot="${escapeHTML(hotspot.id)}" aria-label="${escapeHTML(hotspot.label)}" aria-pressed="${active}"><span aria-hidden="true">${i + 1}</span></button>`;
  }).join("");
  const legend = hotspots.map((hotspot, i) => `<button class="inspection-location" type="button" data-hotspot="${escapeHTML(hotspot.id)}" aria-pressed="${hotspot.id === currentVisualHotspot}"><span class="inspection-number" aria-hidden="true">${i + 1}</span><span>${escapeHTML(hotspot.label)}</span></button>`).join("");

  wrap.innerHTML = `<div class="inspection-image">${scene ? `<img src="${scene.image}" alt="" width="1200" height="800" decoding="async">` : roomSvg(room.type)}${controls}</div>
    <div class="inspection-key"><p class="inspection-caption"><strong>Inspection points</strong><span>Illustrative render, not a site photo</span></p><div class="inspection-locations" role="group" aria-label="Inspection locations">${legend}</div></div>`;
  const img = wrap.querySelector(".inspection-image img");
  const restoreDiagram = () => {
    if (!img?.isConnected) return;
    const backdrop = document.createElement("template");
    backdrop.innerHTML = roomSvg(room.type);
    img.replaceWith(backdrop.content);
    wrap.querySelectorAll(".inspection-pin").forEach((button, i) => {
      button.style.left = `${Number(hotspots[i].x) || 50}%`;
      button.style.top = `${Number(hotspots[i].y) || 50}%`;
    });
    const caption = wrap.querySelector(".inspection-caption span");
    if (caption) caption.textContent = "Illustrative diagram, not a site photo";
  };
  img?.addEventListener("error", restoreDiagram, { once: true });
  if (img?.complete && !img.naturalWidth) restoreDiagram();

  wrap.querySelectorAll("button[data-hotspot]").forEach(button => {
    button.addEventListener("click", () => {
      const keepFocus = document.activeElement === button;
      const isPin = button.classList.contains("inspection-pin");
      currentVisualHotspot = button.dataset.hotspot;
      currentVisualSymptom = null;
      renderVisualDiagram();
      renderVisualIssuePanel();
      renderVisualBundlePanel();
      if (keepFocus) {
        const selector = isPin ? ".inspection-pin" : ".inspection-location";
        Array.from(wrap.querySelectorAll(selector)).find(el => el.dataset.hotspot === currentVisualHotspot)
          ?.focus({ preventScroll: true });
      }
    });
  });
}

function renderVisualIssuePanel() {
  const panel = $("visualIssuePanel");
  if (!panel) return;
  const room = getVisualRoom();
  const hotspot = getVisualHotspot();
  if (!room || !hotspot) {
    panel.className = "visual-panel empty-panel";
    panel.innerHTML = "Tap a hotspot on the room visual to start.";
    return;
  }
  panel.className = "visual-panel";
  panel.innerHTML = `<p class="visual-context"><strong>${escapeHTML(room.title)}</strong> · ${escapeHTML(hotspot.label)}</p>
    <h3>What best describes it?</h3>
    <div class="symptom-list">${(hotspot.symptoms || []).map(symptom => `<button class="symptom-choice ${symptom.id === currentVisualSymptom ? "active" : ""}" type="button" data-symptom="${escapeHTML(symptom.id)}">
      <strong>${escapeHTML(symptom.title)}</strong>
      <small>${escapeHTML(symptom.diagnosis || "")}</small>
    </button>`).join("")}</div>`;
  panel.querySelectorAll("button[data-symptom]").forEach(button => {
    button.addEventListener("click", () => {
      currentVisualSymptom = button.dataset.symptom;
      renderVisualIssuePanel();
      renderVisualBundlePanel();
    });
  });
}

function getBundleItems(symptom) {
  if (!symptom) return [];
  const map = new Map(allItems().map(item => [item.id, item]));
  return (symptom.bundle || []).map(id => map.get(id)).filter(Boolean);
}

function addBundleItems(ids) {
  ids.forEach(id => selectedIds.add(id));
  renderOptions();
  updateOutputs();
  renderVisualBundlePanel();
  toast("Visual bundle added");
}

function renderVisualBundlePanel() {
  const panel = $("visualBundlePanel");
  if (!panel) return;
  const hotspot = getVisualHotspot();
  const symptom = getVisualSymptom();
  if (!hotspot || !symptom) {
    panel.className = "visual-panel empty-panel";
    panel.innerHTML = hotspot ? "Choose a symptom to see the suggested bundle." : "No bundle selected yet.";
    return;
  }
  const items = getBundleItems(symptom);
  const ids = items.map(item => item.id);
  panel.className = "visual-panel";
  panel.innerHTML = `<p class="visual-context"><strong>Likely logic:</strong> ${escapeHTML(symptom.diagnosis || "")}</p>
    <div class="bundle-actions">
      <button class="btn primary" type="button" id="addVisualBundle">Add full bundle</button>
      <button class="btn secondary" type="button" id="copyVisualBundle">Copy bundle</button>
    </div>
    <div class="bundle-list">${items.map(item => `<article class="bundle-item ${selectedIds.has(item.id) ? "selected" : ""}">
      <div>
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.tenantText || item.internalWording || item.description || "")}</p>
        <div class="code-meta"><span class="meta">${escapeHTML(item.category || "")}</span><span class="meta">Code: ${escapeHTML(item.code || "-")}</span><span class="meta">UOM: ${escapeHTML(item.uom || "-")}</span></div>
      </div>
      <div class="card-copy-actions">
        <button class="mini-btn" type="button" data-add-item="${escapeHTML(item.id)}">${selectedIds.has(item.id) ? "Added" : "Add"}</button>
        <button class="mini-btn" type="button" data-copy="${escapeHTML(item.tenantText || item.title || "")}" data-status="Tenant wording copied">Copy tenant</button>
        <button class="mini-btn" type="button" data-copy="${escapeHTML(item.internalWording || item.description || item.title || "")}" data-status="Works wording copied">Copy works</button>
      </div>
    </article>`).join("")}</div>`;
  $("addVisualBundle")?.addEventListener("click", () => addBundleItems(ids));
  $("copyVisualBundle")?.addEventListener("click", () => copyText(items.map(item => codeFullCopy(item)).join("\n\n"), "Bundle copied"));
  panel.querySelectorAll("[data-add-item]").forEach(button => {
    button.addEventListener("click", () => addBundleItems([button.dataset.addItem]));
  });
  wireCopyButtons(panel);
}

function wireEvents() {
  document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {
    document.querySelectorAll(".tab, .view").forEach(el => el.classList.remove("active"));
    tab.classList.add("active");
    $(tab.dataset.view).classList.add("active");
    renderCodeResults();
    renderBank();
    renderVisualBuilder();
  }));

  fields.forEach(id => $(id)?.addEventListener("input", updateOutputs));
  fields.forEach(id => $(id)?.addEventListener("change", updateOutputs));
  $("optionSearch").addEventListener("input", renderOptions);
  $("categoryFilter").addEventListener("change", (e) => { currentCategory = e.target.value; renderOptions(); });
  $("codeSearch").addEventListener("input", renderCodeResults);
  $("codeCategoryFilter").addEventListener("change", (e) => { currentCodeCategory = e.target.value; renderCodeResults(); });

  $("copyReport").addEventListener("click", () => copyText(reportPlainText(), "Report copied"));
  $("downloadReport").addEventListener("click", () => downloadFile("tenant-report.txt", reportPlainText()));
  $("printReport").addEventListener("click", () => window.print());
  $("copyActions").addEventListener("click", () => copyText(actionText(), "Actions copied"));
  $("downloadCsv").addEventListener("click", () => downloadFile("sor-actions.csv", csvText(), "text/csv"));
  $("saveDraft").addEventListener("click", saveDraft);
  $("clearDraft").addEventListener("click", clearDraft);
  $("addCustomItem").addEventListener("click", addCustomItem);
  $("resetCustomBank").addEventListener("click", resetCustomBank);
  $("resetVisualSelection")?.addEventListener("click", () => { currentVisualHotspot = null; currentVisualSymptom = null; renderVisualBuilder(); });
}

function initApp() {
  if (appInitialised) return;
  appInitialised = true;
  wireEvents();
  setToday();
  loadDraft();
  populateFilters();
  renderOptions();
  renderSorLeague();
  window.addEventListener("storage", event => {
    if (event.key === SOR_LEAGUE_KEY || event.key === null) renderSorLeague();
  });
  renderVisualBuilder();
}

wireAuth();
