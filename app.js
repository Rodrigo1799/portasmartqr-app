(() => {
  const STORAGE_PREFIX = "portasmartqr_dir_v1_";
  const LOGS_STORAGE_PREFIX = "portasmartqr_logs_v1_";
  const MONTHLY_EXPORT_KEY_PREFIX = "portasmartqr_last_export_month_v1_";
  const THEME_STORAGE_KEY = "portasmartqr_theme_v1";
  const DEFAULT_DIR = "chuquisaca-8109";

  // Contraseña sin cambios tal cual solicitaste
  const ADMIN_PASSWORD = "changeme123";
  const ADMIN_AUTH_KEY = "portasmartqr_admin_ok_v1";

  // Packs permitidos: 1, 2, 4, 6, 8, 10 y 12 UF
  const ALLOWED_PACKS = [1, 2, 4, 6, 8, 10, 12];
  const MAX_UNITS = 12;
  const MAX_PHONES_PER_UNIT = 4;

  function safeRun(fn) {
    try {
      return fn();
    } catch (_) {
      return undefined;
    }
  }

  function sanitizePhone(phone) {
    return String(phone || "").replace(/\D+/g, "");
  }

  function sanitizeDirKey(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function cloneData(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createEmptyContacts() {
    return Array.from({ length: MAX_PHONES_PER_UNIT }, (_, idx) => ({
      slot: idx + 1,
      name: "",
      phone: "",
      enabled: true
    }));
  }

  function buildPresetUnits() {
    return Array.from({ length: MAX_UNITS }, (_, idx) => {
      const id = idx + 1;
      const contacts = createEmptyContacts();

      if (id === 1) {
        contacts[0] = {
          slot: 1,
          name: "Contacto 1",
          phone: "5492615056592",
          enabled: true
        };
      } else if (id === 2) {
        contacts[0] = {
          slot: 1,
          name: "Contacto 1",
          phone: "5491130033388",
          enabled: true
        };
      }

      return {
        id,
        name: `UF ${id}`,
        familyName: "",
        active: true,
        featuresEnabled: true,
        contacts
      };
    });
  }

  const DEFAULT_DIRS_CONFIG = {
    "chuquisaca-8109": {
      dir: "chuquisaca-8109",
      placeName: "Consorcio Chuquisaca 8109",
      reportEmail: "",
      pack: 4,
      units: buildPresetUnits()
    },
    default: {
      dir: "default",
      placeName: "Consorcio Chuquisaca 8109",
      reportEmail: "",
      pack: 4,
      units: buildPresetUnits()
    }
  };

  function getCurrentDir() {
    return (
      safeRun(() => {
        const params = new URLSearchParams(window.location.search || "");
        const rawDir = params.get("dir") || params.get("lugar") || "";
        const cleanDir = sanitizeDirKey(rawDir);
        return cleanDir || DEFAULT_DIR;
      }) || DEFAULT_DIR
    );
  }

  function wantsAdminMode() {
    return Boolean(
      safeRun(() => {
        const params = new URLSearchParams(window.location.search || "");
        const modeParam = (params.get("mode") || "").trim().toLowerCase();
        const hash = String(window.location.hash || "").trim().toLowerCase();
        return modeParam === "admin" || hash === "#admin";
      })
    );
  }

  function getBaseConfig(dirKey) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const source =
      DEFAULT_DIRS_CONFIG[cleanKey] ||
      DEFAULT_DIRS_CONFIG["chuquisaca-8109"] ||
      DEFAULT_DIRS_CONFIG.default;
    const copy = cloneData(source);
    copy.dir = cleanKey;
    return copy;
  }

  function clampPack(value, fallback = 4) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    const intVal = Math.round(num);
    if (ALLOWED_PACKS.includes(intVal)) return intVal;
    return ALLOWED_PACKS.reduce((prev, curr) =>
      Math.abs(curr - intVal) < Math.abs(prev - intVal) ? curr : prev
    );
  }

  function normalizeContacts(rawContacts, fallbackContacts) {
    return Array.from({ length: MAX_PHONES_PER_UNIT }, (_, cIdx) => {
      const fb = (fallbackContacts && fallbackContacts[cIdx]) || {
        slot: cIdx + 1,
        name: "",
        phone: "",
        enabled: true
      };
      const item = Array.isArray(rawContacts) ? rawContacts[cIdx] : null;

      const name =
        item && typeof item.name === "string" ? item.name.trim() : fb.name || "";
      const phone =
        item && typeof item.phone === "string"
          ? sanitizePhone(item.phone)
          : sanitizePhone(fb.phone || "");
      const enabled =
        item && typeof item.enabled === "boolean"
          ? item.enabled
          : typeof fb.enabled === "boolean"
          ? fb.enabled
          : true;

      return {
        slot: cIdx + 1,
        name,
        phone,
        enabled
      };
    });
  }

  function normalizeConfig(raw, dirKey) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const fallback = getBaseConfig(cleanKey);
    if (!raw || typeof raw !== "object") {
      return fallback;
    }

    const pack = clampPack(raw.pack, fallback.pack);

    const units = Array.from({ length: MAX_UNITS }, (_, idx) => {
      const preset = fallback.units[idx] || {
        id: idx + 1,
        name: `UF ${idx + 1}`,
        familyName: "",
        active: true,
        featuresEnabled: true,
        contacts: createEmptyContacts()
      };
      const existing = Array.isArray(raw.units) ? raw.units[idx] : null;

      const name =
        existing && typeof existing.name === "string" && existing.name.trim()
          ? existing.name.trim()
          : preset.name;

      const familyName =
        existing && typeof existing.familyName === "string"
          ? existing.familyName.trim()
          : preset.familyName || "";

      const active =
        existing && typeof existing.active === "boolean"
          ? existing.active
          : preset.active;

      const featuresEnabled =
        existing && typeof existing.featuresEnabled === "boolean"
          ? existing.featuresEnabled
          : preset.featuresEnabled !== false;

      const contacts = normalizeContacts(
        existing && existing.contacts,
        preset.contacts
      );

      if (
        existing &&
        typeof existing.phone === "string" &&
        sanitizePhone(existing.phone) &&
        !contacts[0].phone
      ) {
        contacts[0].phone = sanitizePhone(existing.phone);
        if (!contacts[0].name) {
          contacts[0].name = "Principal";
        }
      }

      return {
        id: idx + 1,
        name,
        familyName,
        active,
        featuresEnabled,
        contacts
      };
    });

    const placeName =
      typeof raw.placeName === "string" &&
      raw.placeName.trim() &&
      raw.placeName.trim() !== "Mi Edificio / Vivienda"
        ? raw.placeName.trim()
        : fallback.placeName;

    const reportEmail =
      typeof raw.reportEmail === "string" ? raw.reportEmail.trim() : "";

    return {
      dir: cleanKey,
      placeName,
      reportEmail,
      pack,
      units
    };
  }

  function loadConfig(dirKey) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const saved = safeRun(() => localStorage.getItem(STORAGE_PREFIX + cleanKey));
    if (saved) {
      const parsed = safeRun(() => JSON.parse(saved));
      if (parsed && typeof parsed === "object") {
        return normalizeConfig(parsed, cleanKey);
      }
    }
    return getBaseConfig(cleanKey);
  }

  function saveConfig(dirKey, config) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const normalized = normalizeConfig(config, cleanKey);
    safeRun(() => {
      localStorage.setItem(
        STORAGE_PREFIX + cleanKey,
        JSON.stringify(normalized)
      );
    });
    return normalized;
  }

  // --- GESTIÓN DE REGISTRO DE VISITANTES (LOGS) Y DESCARGA MENSUAL ---
  function loadLogs(dirKey) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const saved = safeRun(() =>
      localStorage.getItem(LOGS_STORAGE_PREFIX + cleanKey)
    );
    if (!saved) return [];
    const parsed = safeRun(() => JSON.parse(saved));
    return Array.isArray(parsed) ? parsed : [];
  }

  function saveLogEntry(dirKey, entry) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const logs = loadLogs(cleanKey);
    logs.unshift(entry);
    const trimmed = logs.slice(0, 500);
    safeRun(() => {
      localStorage.setItem(
        LOGS_STORAGE_PREFIX + cleanKey,
        JSON.stringify(trimmed)
      );
    });
    renderAdminLogs();
    return entry;
  }

  function clearLogs(dirKey) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    safeRun(() => {
      localStorage.removeItem(LOGS_STORAGE_PREFIX + cleanKey);
    });
    renderAdminLogs();
  }

  function getCurrentMonthKey(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }

  function escapeCsvCell(val) {
    const str = String(val ?? "").replace(/"/g, '""');
    return `"${str}"`;
  }

  function buildLogsCsv(logs) {
    const headers = [
      "Fecha",
      "Hora",
      "Persona que toco timbre",
      "Motivo",
      "Empresa",
      "Unidad",
      "Familia",
      "Contacto destino"
    ];
    const rows = logs.map((log) => [
      escapeCsvCell(log.date),
      escapeCsvCell(log.time),
      escapeCsvCell(log.visitorName),
      escapeCsvCell(log.visitorType),
      escapeCsvCell(log.visitorCompany || "-"),
      escapeCsvCell(log.unitName),
      escapeCsvCell(log.familyName || "-"),
      escapeCsvCell(log.contactName || "-")
    ]);
    return (
      "\uFEFF" +
      [headers.map(escapeCsvCell).join(";"), ...rows.map((r) => r.join(";"))].join(
        "\r\n"
      )
    );
  }

  function triggerMonthlyDownloadAndMail(
    dirKey,
    logsToExport,
    monthLabel,
    openMailClient = true
  ) {
    if (!Array.isArray(logsToExport) || logsToExport.length === 0) return false;

    const csvContent = buildLogsCsv(logsToExport);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    const safePlace = (state.placeName || dirKey)
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "");
    a.href = url;
    a.download = `registro-timbres-${safePlace}-${monthLabel}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    if (openMailClient && state.reportEmail) {
      const lines = logsToExport.slice(0, 45).map((l) => {
        const companyPart = l.visitorCompany ? ` (${l.visitorCompany})` : "";
        return `- ${l.date} ${l.time} hs | ${l.visitorName}${companyPart} -> ${l.unitName} [${l.visitorType}]`;
      });

      const extraNote =
        logsToExport.length > 45
          ? `\n... y ${logsToExport.length - 45} registros más en el archivo CSV descargado.`
          : "";

      const subject = `Registro mensual de timbres (${monthLabel}) - ${state.placeName}`;
      const body =
        `Hola,\n\n` +
        `Se adjunta/descargó automáticamente el registro mensual de timbres de ${state.placeName} correspondiente a ${monthLabel}.\n` +
        `Total de toques registrados: ${logsToExport.length}\n\n` +
        `Detalle (Fecha · Hora · Persona · Destino):\n` +
        `${lines.join("\n")}${extraNote}\n\n` +
        `(Nota: El archivo .csv completo se descargó en tu dispositivo por si querés adjuntarlo).\n` +
        `PortaSmartQR`;

      const mailtoUrl = `mailto:${encodeURIComponent(
        state.reportEmail
      )}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
        body
      )}`;
      setTimeout(() => {
        window.location.href = mailtoUrl;
      }, 450);
    }

    return true;
  }

  function checkAndRunMonthlyAutoExport(dirKey) {
    safeRun(() => {
      const logs = loadLogs(dirKey);
      if (logs.length === 0) return;

      const currentMonth = getCurrentMonthKey(new Date());
      const storageKey = MONTHLY_EXPORT_KEY_PREFIX + dirKey;
      const lastExportedMonth = localStorage.getItem(storageKey);

      if (!lastExportedMonth) {
        localStorage.setItem(storageKey, currentMonth);
        return;
      }

      if (lastExportedMonth !== currentMonth) {
        const exported = triggerMonthlyDownloadAndMail(
          dirKey,
          logs,
          lastExportedMonth,
          Boolean(state.reportEmail)
        );
        if (exported) {
          localStorage.setItem(storageKey, currentMonth);
          setStatusMessage(
            `Reporte mensual (${lastExportedMonth}) descargado${
              state.reportEmail ? ` y preparado para ${state.reportEmail}` : ""
            }.`
          );
        }
      }
    });
  }

  function getVisitorFormData() {
    const nameEl = document.getElementById("visitorName");
    const typeEl = document.getElementById("visitorType");
    const companyEl = document.getElementById("visitorCompany");

    const visitorName = nameEl ? nameEl.value.trim() : "";
    const visitorType = typeEl ? typeEl.value.trim() : "Visita particular";
    const visitorCompany = companyEl ? companyEl.value.trim() : "";

    return {
      visitorName: visitorName || "Sin nombre",
      hasCustomName: Boolean(visitorName),
      visitorType,
      visitorCompany
    };
  }

  function formatDateTime(dateObj) {
    const date = dateObj.toLocaleDateString("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    });
    const time = dateObj.toLocaleTimeString("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
    return { date, time };
  }

  function formatUnitLabel(unit, includeFamily = true) {
    const base = unit.name || `UF ${unit.id}`;
    if (includeFamily && unit.featuresEnabled && unit.familyName) {
      return `${base} — Flia. ${unit.familyName}`;
    }
    return base;
  }

  function buildWhatsAppMessage(
    unit,
    placeName,
    coords = null,
    visitorData = null,
    contact = null
  ) {
    const v = visitorData || getVisitorFormData();
    const whoParts = [];
    if (v.hasCustomName) whoParts.push(`Soy ${v.visitorName}`);
    if (v.visitorCompany) whoParts.push(`de ${v.visitorCompany}`);
    if (v.visitorType) whoParts.push(`(${v.visitorType})`);
    const whoText = whoParts.length > 0 ? ` ${whoParts.join(" ")}.` : "";

    const targetLabel = formatUnitLabel(unit, true);
    const contactSuffix =
      unit.featuresEnabled && contact && contact.name
        ? ` (Dirigido a: ${contact.name})`
        : "";

    const baseMsg = `Hola, aviso llegada y toqué el timbre PortaSmartQR para ${targetLabel}${contactSuffix} (${placeName}).${whoText}`;

    if (
      coords &&
      typeof coords.lat === "number" &&
      typeof coords.lng === "number"
    ) {
      const lat = coords.lat.toFixed(6);
      const lng = coords.lng.toFixed(6);
      const mapsUrl = `https://maps.google.com/?q=${lat},${lng}`;
      return `${baseMsg} Mi ubicación actual: ${mapsUrl}`;
    }

    return baseMsg;
  }

  function buildWhatsAppUrl(
    phone,
    placeName,
    unit,
    coords = null,
    visitorData = null,
    contact = null
  ) {
    const cleanPhone = sanitizePhone(phone);
    const text = buildWhatsAppMessage(
      unit,
      placeName,
      coords,
      visitorData,
      contact
    );
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  }

  function getCurrentCoords(timeoutMs = 2500) {
    return new Promise((resolve) => {
      if (
        !navigator.geolocation ||
        typeof navigator.geolocation.getCurrentPosition !== "function"
      ) {
        resolve(null);
        return;
      }

      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, timeoutMs);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude
          });
        },
        () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(null);
        },
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: 10000
        }
      );
    });
  }

  let currentDir = getCurrentDir();
  let state = loadConfig(currentDir);

  function setStatusMessage(msg) {
    safeRun(() => {
      const statusEl = document.getElementById("statusMsg");
      if (statusEl) {
        statusEl.textContent = msg || "";
      }
    });
  }

  function buildUnitCardContent(i) {
    const card = document.createElement("div");
    card.className = "unit-card";
    card.dataset.unitIndex = String(i);
    card.style.border = "1px solid rgba(128,128,128,0.28)";
    card.style.borderRadius = "10px";
    card.style.padding = "10px";
    card.style.marginBottom = "10px";

    const topBar = document.createElement("div");
    topBar.style.display = "flex";
    topBar.style.flexWrap = "wrap";
    topBar.style.alignItems = "center";
    topBar.style.gap = "10px";
    topBar.style.marginBottom = "8px";

    const activeChk = document.createElement("input");
    activeChk.type = "checkbox";
    activeChk.id = `unitActive${i}`;

    const activeLbl = document.createElement("label");
    activeLbl.htmlFor = `unitActive${i}`;
    activeLbl.textContent = "Activa";

    const featChk = document.createElement("input");
    featChk.type = "checkbox";
    featChk.id = `unitFeatures${i}`;

    const featLbl = document.createElement("label");
    featLbl.htmlFor = `unitFeatures${i}`;
    featLbl.textContent = "Habilitar funciones";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.id = `unitName${i}`;
    nameInput.placeholder = `UF ${i}`;
    nameInput.style.flex = "1";
    nameInput.style.minWidth = "120px";

    topBar.appendChild(activeChk);
    topBar.appendChild(activeLbl);
    topBar.appendChild(featChk);
    topBar.appendChild(featLbl);
    topBar.appendChild(nameInput);

    const familyBox = document.createElement("div");
    familyBox.style.display = "flex";
    familyBox.style.flexDirection = "column";
    familyBox.style.gap = "4px";
    familyBox.style.marginBottom = "10px";

    const familyLbl = document.createElement("label");
    familyLbl.htmlFor = `unitFamily${i}`;
    familyLbl.textContent = "Familia";
    familyLbl.style.fontWeight = "600";
    familyLbl.style.fontSize = "13px";

    const familyInput = document.createElement("input");
    familyInput.type = "text";
    familyInput.id = `unitFamily${i}`;
    familyInput.placeholder = "Nombre de la familia";

    familyBox.appendChild(familyLbl);
    familyBox.appendChild(familyInput);

    const contactsBox = document.createElement("div");
    contactsBox.style.display = "flex";
    contactsBox.style.flexDirection = "column";
    contactsBox.style.gap = "6px";

    const colsHeader = document.createElement("div");
    colsHeader.style.display = "grid";
    colsHeader.style.gridTemplateColumns = "1fr 1fr";
    colsHeader.style.gap = "8px";
    colsHeader.style.fontSize = "12px";
    colsHeader.style.fontWeight = "600";

    const hName = document.createElement("span");
    hName.textContent = "Nombre";
    const hPhone = document.createElement("span");
    hPhone.textContent = "Teléfono";

    colsHeader.appendChild(hName);
    colsHeader.appendChild(hPhone);
    contactsBox.appendChild(colsHeader);

    for (let c = 1; c <= MAX_PHONES_PER_UNIT; c += 1) {
      const row = document.createElement("div");
      row.style.display = "grid";
      row.style.gridTemplateColumns = "1fr 1fr";
      row.style.gap = "8px";

      const cName = document.createElement("input");
      cName.type = "text";
      cName.id = `unit${i}PhoneName${c}`;
      cName.placeholder = `Nombre ${c}`;

      const cPhone = document.createElement("input");
      cPhone.type = "tel";
      cPhone.id = `unit${i}Phone${c}`;
      cPhone.placeholder = `Teléfono ${c}`;

      row.appendChild(cName);
      row.appendChild(cPhone);
      contactsBox.appendChild(row);
    }

    card.appendChild(topBar);
    card.appendChild(familyBox);
    card.appendChild(contactsBox);
    return card;
  }

  function ensureConfigControlsUI() {
    safeRun(() => {
      const packSelect = document.getElementById("packSelect");
      if (packSelect && packSelect.tagName === "SELECT") {
        packSelect.innerHTML = "";
        ALLOWED_PACKS.forEach((n) => {
          const opt = document.createElement("option");
          opt.value = String(n);
          opt.textContent = `${n} UF`;
          packSelect.appendChild(opt);
        });
        packSelect.value = String(clampPack(state.pack, 4));
      }

      const unitsContainer =
        document.getElementById("unitsList") ||
        document.getElementById("adminUnitsList") ||
        document.getElementById("unitsEditor");

      if (unitsContainer) {
        unitsContainer.innerHTML = "";
        for (let i = 1; i <= MAX_UNITS; i += 1) {
          unitsContainer.appendChild(buildUnitCardContent(i));
        }
      }
    });
  }

  function applyPackVisibility() {
    safeRun(() => {
      const count = clampPack(state.pack, 4);
      for (let i = 1; i <= MAX_UNITS; i += 1) {
        const nameInput = document.getElementById(`unitName${i}`);
        const card = nameInput
          ? nameInput.closest(".unit-card, .unit-row")
          : null;
        if (card) {
          card.classList.toggle("hidden", i > count);
        }
      }
    });
  }

  function renderAdminLogs() {
    safeRun(() => {
      const container = document.getElementById("adminLogsList");
      if (!container) return;

      const logs = loadLogs(currentDir);
      container.innerHTML = "";

      if (logs.length === 0) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "Todavía no hay toques de timbre registrados.";
        container.appendChild(empty);
        return;
      }

      logs.forEach((log) => {
        const item = document.createElement("div");
        item.className = "log-item";

        const top = document.createElement("div");
        top.className = "log-item-top";

        const who = document.createElement("strong");
        who.textContent = log.visitorCompany
          ? `${log.visitorName} — ${log.visitorCompany}`
          : log.visitorName;

        const when = document.createElement("span");
        when.className = "log-time";
        when.textContent = `${log.date} · ${log.time} hs`;

        top.appendChild(who);
        top.appendChild(when);

        const bottom = document.createElement("div");
        bottom.className = "log-item-bottom";
        const famText = log.familyName ? ` (Flia. ${log.familyName})` : "";
        const contactText = log.contactName
          ? ` · Destino: ${log.contactName}`
          : "";
        bottom.textContent = `Tocó a: ${log.unitName}${famText}${contactText} · Motivo: ${log.visitorType}`;

        item.appendChild(top);
        item.appendChild(bottom);
        container.appendChild(item);
      });
    });
  }

  function fillEditorForm() {
    safeRun(() => {
      ensureConfigControlsUI();

      const codeInput = document.getElementById("placeCode");
      const buildingInput = document.getElementById("placeName");
      const reportEmailInput = document.getElementById("reportEmail");
      const packSelect = document.getElementById("packSelect");

      if (codeInput) {
        codeInput.value = currentDir;
      }
      if (buildingInput) {
        buildingInput.value = state.placeName;
      }
      if (reportEmailInput) {
        reportEmailInput.value = state.reportEmail || "";
      }
      if (packSelect) {
        packSelect.value = String(clampPack(state.pack, 4));
      }

      state.units.forEach((unit, idx) => {
        const num = idx + 1;
        const activeCheckbox = document.getElementById(`unitActive${num}`);
        const featuresCheckbox = document.getElementById(`unitFeatures${num}`);
        const nameInput = document.getElementById(`unitName${num}`);
        const familyInput = document.getElementById(`unitFamily${num}`);

        if (activeCheckbox) activeCheckbox.checked = Boolean(unit.active);
        if (featuresCheckbox) {
          featuresCheckbox.checked = unit.featuresEnabled !== false;
        }
        if (nameInput) nameInput.value = unit.name;
        if (familyInput) familyInput.value = unit.familyName || "";

        for (let c = 1; c <= MAX_PHONES_PER_UNIT; c += 1) {
          const contact = (unit.contacts && unit.contacts[c - 1]) || {
            name: "",
            phone: "",
            enabled: true
          };
          const pNameInput = document.getElementById(`unit${num}PhoneName${c}`);
          const pPhoneInput = document.getElementById(`unit${num}Phone${c}`);

          if (pNameInput) pNameInput.value = contact.name || "";
          if (pPhoneInput) pPhoneInput.value = contact.phone || "";
        }
      });

      applyPackVisibility();
      renderAdminLogs();
    });
  }

  function readEditorForm() {
    return (
      safeRun(() => {
        const codeInput = document.getElementById("placeCode");
        const buildingInput = document.getElementById("placeName");
        const reportEmailInput = document.getElementById("reportEmail");
        const packSelect = document.getElementById("packSelect");

        const targetDir =
          codeInput && sanitizeDirKey(codeInput.value)
            ? sanitizeDirKey(codeInput.value)
            : currentDir;

        if (targetDir !== currentDir) {
          currentDir = targetDir;
          state = loadConfig(currentDir);
          safeRun(() => {
            const url = new URL(window.location.href);
            url.searchParams.set("dir", currentDir);
            window.history.replaceState({}, "", url.toString());
          });
        }

        const nextPlace =
          buildingInput && buildingInput.value.trim()
            ? buildingInput.value.trim()
            : state.placeName;

        const nextReportEmail = reportEmailInput
          ? reportEmailInput.value.trim()
          : state.reportEmail || "";

        const nextPack = clampPack(
          packSelect && packSelect.value ? packSelect.value : state.pack,
          4
        );

        const updatedUnits = state.units.map((unit, idx) => {
          const num = idx + 1;
          const activeCheckbox = document.getElementById(`unitActive${num}`);
          const featuresCheckbox = document.getElementById(`unitFeatures${num}`);
          const nameInput = document.getElementById(`unitName${num}`);
          const familyInput = document.getElementById(`unitFamily${num}`);

          const contacts = Array.from(
            { length: MAX_PHONES_PER_UNIT },
            (_, cIdx) => {
              const cNum = cIdx + 1;
              const prevContact = (unit.contacts && unit.contacts[cIdx]) || {
                slot: cNum,
                name: "",
                phone: "",
                enabled: true
              };

              const pNameInput = document.getElementById(
                `unit${num}PhoneName${cNum}`
              );
              const pPhoneInput = document.getElementById(
                `unit${num}Phone${cNum}`
              );

              const name = pNameInput
                ? pNameInput.value.trim()
                : prevContact.name || "";
              const phone = pPhoneInput
                ? sanitizePhone(pPhoneInput.value)
                : sanitizePhone(prevContact.phone || "");

              return {
                slot: cNum,
                name,
                phone,
                enabled: prevContact.enabled !== false
              };
            }
          );

          return {
            id: num,
            active: activeCheckbox
              ? Boolean(activeCheckbox.checked)
              : unit.active,
            featuresEnabled: featuresCheckbox
              ? Boolean(featuresCheckbox.checked)
              : unit.featuresEnabled !== false,
            name:
              nameInput && nameInput.value.trim()
                ? nameInput.value.trim()
                : `UF ${num}`,
            familyName: familyInput
              ? familyInput.value.trim()
              : unit.familyName || "",
            contacts
          };
        });

        state = saveConfig(currentDir, {
          dir: currentDir,
          placeName: nextPlace,
          reportEmail: nextReportEmail,
          pack: nextPack,
          units: updatedUnits
        });

        fillEditorForm();
        renderVisitorView();
        return state;
      }) || state
    );
  }

  function registerRingEvent(unit, visitorData, contact = null) {
    const now = new Date();
    const { date, time } = formatDateTime(now);
    saveLogEntry(currentDir, {
      id: now.getTime(),
      unitId: unit.id,
      unitName: unit.name,
      familyName: unit.featuresEnabled ? unit.familyName || "" : "",
      contactName:
        unit.featuresEnabled && contact
          ? contact.name || `Tel ${contact.slot}`
          : "",
      visitorName: visitorData.visitorName,
      visitorType: visitorData.visitorType,
      visitorCompany: visitorData.visitorCompany,
      date,
      time
    });
  }

  function createContactButton(unit, contact, visitorDataBase) {
    const cleanPhone = sanitizePhone(contact.phone);
    const labelName =
      contact.name && contact.name.trim()
        ? contact.name.trim()
        : `Teléfono ${contact.slot}`;

    if (!cleanPhone || contact.enabled === false) {
      return null;
    }

    const link = document.createElement("a");
    link.className = "bell-btn";
    link.href = buildWhatsAppUrl(
      cleanPhone,
      state.placeName,
      unit,
      null,
      visitorDataBase,
      contact
    );

    const mainTitle = document.createElement("div");
    mainTitle.textContent = formatUnitLabel(unit, true);
    link.appendChild(mainTitle);

    const sub = document.createElement("span");
    sub.textContent = `${labelName} · Avisar llegada y ubicación`;
    link.appendChild(sub);

    let isSending = false;

    link.addEventListener("click", async (event) => {
      event.preventDefault();
      if (isSending) return;
      isSending = true;

      const visitorData = getVisitorFormData();
      registerRingEvent(unit, visitorData, contact);

      const originalSub = sub.textContent;
      sub.textContent = "Obteniendo ubicación...";
      const coords = await getCurrentCoords(2500);
      sub.textContent = originalSub;
      isSending = false;

      const finalUrl = buildWhatsAppUrl(
        cleanPhone,
        state.placeName,
        unit,
        coords,
        visitorData,
        contact
      );

      window.location.href = finalUrl;
    });

    return link;
  }

  function renderVisitorView() {
    safeRun(() => {
      const visitorTitle = document.getElementById("visitorTitle");
      const visitorContainer = document.getElementById("visitor-units");

      if (visitorTitle) {
        visitorTitle.textContent = state.placeName || "Consorcio Chuquisaca 8109";
      }

      if (!visitorContainer) return;

      const visibleUnits = state.units
        .slice(0, clampPack(state.pack, 4))
        .filter((unit) => unit.active);

      visitorContainer.innerHTML = "";

      if (visibleUnits.length === 0) {
        const emptyMsg = document.createElement("p");
        emptyMsg.className = "muted";
        emptyMsg.textContent = "No hay unidades habilitadas en este momento.";
        visitorContainer.appendChild(emptyMsg);
        return;
      }

      visibleUnits.forEach((unit) => {
        const contactsToRender =
          unit.featuresEnabled === false
            ? (unit.contacts || []).slice(0, 1)
            : unit.contacts || [];

        const buttons = contactsToRender
          .map((c) => createContactButton(unit, c, null))
          .filter(Boolean);

        if (buttons.length > 0) {
          buttons.forEach((btn) => visitorContainer.appendChild(btn));
        } else {
          const disabledBtn = document.createElement("div");
          disabledBtn.className = "bell-btn";
          disabledBtn.textContent = formatUnitLabel(unit, true);

          const sub = document.createElement("span");
          sub.textContent = "Sin número asignado";
          disabledBtn.appendChild(sub);

          visitorContainer.appendChild(disabledBtn);
        }
      });
    });
  }

  function switchMode(mode) {
    safeRun(() => {
      const adminView = document.getElementById("adminView");
      const visitorView = document.getElementById("visitorView");
      const tabAdmin = document.getElementById("tabAdmin");
      const tabVisitor = document.getElementById("tabVisitor");

      const isVisitor = mode === "visitor";

      if (adminView) {
        adminView.classList.toggle("hidden", isVisitor);
      }
      if (visitorView) {
        visitorView.classList.toggle("hidden", !isVisitor);
      }
      if (tabAdmin) {
        tabAdmin.classList.toggle("active", !isVisitor);
      }
      if (tabVisitor) {
        tabVisitor.classList.toggle("active", isVisitor);
      }

      if (isVisitor) {
        renderVisitorView();
      } else {
        fillEditorForm();
      }
    });
  }

  function requestAdminPassword() {
    const entered = safeRun(() =>
      window.prompt(
        "Ingresá la contraseña de Modo Admin para agregar o cambiar números:"
      )
    );

    if (entered === null) {
      return false;
    }

    const cleanEntered = String(entered).trim().toLowerCase();
    const cleanExpected = String(ADMIN_PASSWORD).trim().toLowerCase();

    if (cleanEntered === cleanExpected) {
      safeRun(() => sessionStorage.setItem(ADMIN_AUTH_KEY, "1"));
      return true;
    }

    setStatusMessage("Contraseña incorrecta.");
    safeRun(() => window.alert("Contraseña incorrecta."));
    return false;
  }

  function openAdminMode(forcePrompt = true) {
    const unlocked = Boolean(
      safeRun(() => sessionStorage.getItem(ADMIN_AUTH_KEY) === "1")
    );

    if (!unlocked || forcePrompt) {
      const ok = requestAdminPassword();
      if (!ok) {
        switchMode("visitor");
        return;
      }
    }

    fillEditorForm();
    switchMode("admin");
  }

  function ensureAdminModeButton() {
    safeRun(() => {
      if (document.getElementById("modoAdminBtn")) return;

      const btn = document.createElement("button");
      btn.id = "modoAdminBtn";
      btn.type = "button";
      btn.textContent = "Modo Admin";
      btn.style.position = "fixed";
      btn.style.right = "14px";
      btn.style.bottom = "14px";
      btn.style.zIndex = "9999";
      btn.style.padding = "8px 12px";
      btn.style.borderRadius = "8px";
      btn.style.border = "1px solid rgba(128,128,128,0.45)";
      btn.style.background = "rgba(20,24,30,0.88)";
      btn.style.color = "#ffffff";
      btn.style.fontSize = "13px";
      btn.style.cursor = "pointer";

      btn.addEventListener("click", (event) => {
        event.preventDefault();
        openAdminMode(true);
      });

      document.body.appendChild(btn);
    });
  }

  function applyTheme(theme) {
    safeRun(() => {
      const nextTheme = theme === "light" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", nextTheme);
      const toggleBtn = document.getElementById("themeToggle");
      if (toggleBtn) {
        toggleBtn.textContent =
          nextTheme === "light" ? "Modo Oscuro" : "Modo Claro";
      }
      safeRun(() => {
        localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      });
    });
  }

  function bindEvents() {
    safeRun(() => {
      const codeInput = document.getElementById("placeCode");
      if (codeInput) {
        codeInput.addEventListener("change", () => {
          const nextDir = sanitizeDirKey(codeInput.value) || DEFAULT_DIR;
          if (nextDir !== currentDir) {
            currentDir = nextDir;
            state = loadConfig(currentDir);
            fillEditorForm();
            renderVisitorView();
            setStatusMessage(`Cargada dirección: ${currentDir}`);
          }
        });
      }

      const packSelect = document.getElementById("packSelect");
      if (packSelect) {
        packSelect.addEventListener("change", () => {
          readEditorForm();
        });
      }

      const saveBtn = document.getElementById("saveConfigBtn");
      if (saveBtn) {
        saveBtn.addEventListener("click", (event) => {
          event.preventDefault();
          readEditorForm();
          setStatusMessage(
            `Guardado para ${currentDir}: ${state.placeName} (${state.pack} UF).`
          );
        });
      }

      const exportNowBtn = document.getElementById("exportLogsNowBtn");
      if (exportNowBtn) {
        exportNowBtn.addEventListener("click", (event) => {
          event.preventDefault();
          readEditorForm();
          const logs = loadLogs(currentDir);
          if (logs.length === 0) {
            setStatusMessage("No hay registros de timbre para exportar todavía.");
            return;
          }
          const monthLabel = getCurrentMonthKey(new Date());
          triggerMonthlyDownloadAndMail(
            currentDir,
            logs,
            monthLabel,
            Boolean(state.reportEmail)
          );
          setStatusMessage(
            state.reportEmail
              ? `Archivo CSV descargado y correo preparado para ${state.reportEmail}.`
              : "Archivo CSV descargado. Ingresá un correo arriba si querés enviarlo por mail."
          );
        });
      }

      const clearLogsBtn = document.getElementById("clearLogsBtn");
      if (clearLogsBtn) {
        clearLogsBtn.addEventListener("click", (event) => {
          event.preventDefault();
          if (
            window.confirm(
              "¿Seguro que querés borrar todo el historial de visitas?"
            )
          ) {
            clearLogs(currentDir);
          }
        });
      }

      const previewBtn = document.getElementById("previewVisitor");
      if (previewBtn) {
        previewBtn.addEventListener("click", (event) => {
          event.preventDefault();
          readEditorForm();
          switchMode("visitor");
        });
      }

      const tabAdmin = document.getElementById("tabAdmin");
      if (tabAdmin) {
        tabAdmin.addEventListener("click", (event) => {
          event.preventDefault();
          openAdminMode(true);
        });
      }

      const tabVisitor = document.getElementById("tabVisitor");
      if (tabVisitor) {
        tabVisitor.addEventListener("click", (event) => {
          event.preventDefault();
          switchMode("visitor");
        });
      }

      const tabSalesContact = document.getElementById("tabSalesContact");
      const salesContactBox = document.getElementById("salesContactBox");
      const closeSalesContactBtn = document.getElementById(
        "closeSalesContactBtn"
      );

      if (tabSalesContact && salesContactBox) {
        tabSalesContact.addEventListener("click", (event) => {
          event.preventDefault();
          const isHidden = salesContactBox.classList.contains("hidden");
          salesContactBox.classList.toggle("hidden", !isHidden);
          tabSalesContact.classList.toggle("active", isHidden);
        });
      }

      if (closeSalesContactBtn && salesContactBox) {
        closeSalesContactBtn.addEventListener("click", (event) => {
          event.preventDefault();
          salesContactBox.classList.add("hidden");
          if (tabSalesContact) tabSalesContact.classList.remove("active");
        });
      }

      const themeToggle = document.getElementById("themeToggle");
      if (themeToggle) {
        themeToggle.addEventListener("click", (event) => {
          event.preventDefault();
          const current =
            document.documentElement.getAttribute("data-theme") || "dark";
          applyTheme(current === "dark" ? "light" : "dark");
        });
      }
    });
  }

  function init() {
    const savedTheme = safeRun(() => localStorage.getItem(THEME_STORAGE_KEY));
    if (savedTheme === "light" || savedTheme === "dark") {
      applyTheme(savedTheme);
    }

    ensureConfigControlsUI();
    fillEditorForm();
    renderVisitorView();
    bindEvents();
    ensureAdminModeButton();
    checkAndRunMonthlyAutoExport(currentDir);

    if (wantsAdminMode()) {
      openAdminMode(true);
    } else {
      switchMode("visitor");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();