(() => {
  const STORAGE_PREFIX = "portasmartqr_dir_v1_";
  const LOGS_STORAGE_PREFIX = "portasmartqr_logs_v1_";
  const INBOX_STORAGE_PREFIX = "portasmartqr_inbox_v1_";
  const DELETED_INBOX_PREFIX = "portasmartqr_deleted_inbox_v1_";
  const LAST_SEEN_INBOX_PREFIX = "portasmartqr_last_inbox_id_v1_";
  const CLOUD_TOPIC_STORAGE_PREFIX = "portasmartqr_cloud_topic_v1_";
  const RATE_LIMIT_PREFIX = "portasmartqr_rate_limit_v1_";
  const DEVICE_ID_KEY = "portasmartqr_device_id_v1";
  const MONTHLY_EXPORT_KEY_PREFIX = "portasmartqr_last_export_month_v1_";
  const THEME_STORAGE_KEY = "portasmartqr_theme_v1";
  const DEFAULT_DIR = "chuquisaca-8109";
  const CLOUD_API_BASE = "https://ntfy.sh";

  const MAX_CONSECUTIVE_RINGS = 3;
  const RING_WINDOW_MS = 10 * 60 * 1000; // 10 minutos

  // Contraseña sin cambios tal cual solicitaste
  const ADMIN_PASSWORD = "changeme123";
  const ADMIN_AUTH_KEY = "portasmartqr_admin_ok_v1";

  // Packs permitidos: 1, 2, 4, 6, 8, 10 y 12 UF
  const ALLOWED_PACKS = [1, 2, 4, 6, 8, 10, 12];
  const MAX_UNITS = 12;
  const MAX_PHONES_PER_UNIT = 4;

  let selectedUnitId = null;
  let selectedContactSlot = 1;

  function safeRun(fn, onError = null) {
    try {
      return fn();
    } catch (err) {
      if (typeof onError === "function") {
        onError(err);
      }
      return undefined;
    }
  }

  function isAdminUnlocked() {
    return Boolean(
      safeRun(() => sessionStorage.getItem(ADMIN_AUTH_KEY) === "1")
    );
  }

  function showFeedback(text) {
    safeRun(() => {
      const fb = document.getElementById("webSendFeedback");
      if (fb) fb.textContent = text || "";
      const st = document.getElementById("statusMsg");
      if (st) st.textContent = text || "";
    });
  }

  function getDeviceFingerprintKey() {
    const existing = safeRun(() => localStorage.getItem(DEVICE_ID_KEY));
    if (existing) return existing;

    const raw = [
      navigator.userAgent || "",
      navigator.language || "",
      screen.width || "",
      screen.height || "",
      Intl.DateTimeFormat().resolvedOptions().timeZone || ""
    ].join("|");

    let hash = 0;
    for (let i = 0; i < raw.length; i += 1) {
      hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
    }
    const generated = `dev-${hash.toString(16)}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;
    safeRun(() => localStorage.setItem(DEVICE_ID_KEY, generated));
    return generated;
  }

  function checkAndRecordRingQuota(dirKey, senderKey) {
    const cleanDir = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const key = `${RATE_LIMIT_PREFIX}${cleanDir}_${senderKey || "anon"}`;
    const now = Date.now();
    const raw = safeRun(() => localStorage.getItem(key));
    const parsed = raw ? safeRun(() => JSON.parse(raw)) : [];
    const recent = Array.isArray(parsed)
      ? parsed.filter((ts) => typeof ts === "number" && now - ts < RING_WINDOW_MS)
      : [];

    if (recent.length >= MAX_CONSECUTIVE_RINGS) {
      const oldest = recent[0];
      const waitMin = Math.max(
        1,
        Math.ceil((RING_WINDOW_MS - (now - oldest)) / 60000)
      );
      return {
        allowed: false,
        waitMin,
        count: recent.length
      };
    }

    recent.push(now);
    safeRun(() => localStorage.setItem(key, JSON.stringify(recent)));
    return {
      allowed: true,
      waitMin: 0,
      count: recent.length
    };
  }

  function playDoorbellSound() {
    safeRun(() => {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const playTone = (freq, startOffset, duration) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + startOffset);

        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.02);
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          now + startOffset + duration
        );

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };

      playTone(784, 0, 0.22);
      playTone(587.33, 0.22, 0.36);

      setTimeout(() => {
        ctx.close().catch(() => {});
      }, 900);
    });
  }

  function sendBrowserSystemNotification(title, body) {
    safeRun(() => {
      if (typeof Notification !== "function") {
        showFeedback("Este navegador no soporta notificaciones del sistema.");
        return;
      }

      if (Notification.permission === "granted") {
        new Notification(title, {
          body,
          silent: false
        });
      } else if (Notification.permission === "default") {
        Notification.requestPermission()
          .then((perm) => {
            if (perm === "granted") {
              new Notification(title, { body, silent: false });
            } else {
              showFeedback("Notificaciones bloqueadas en el navegador.");
            }
          })
          .catch(() => {});
      } else {
        showFeedback(
          "Notificaciones desactivadas en el navegador: habilitalas en Ajustes del sitio."
        );
      }
    });
  }

  function triggerIncomingAlert(message) {
    playDoorbellSound();
    showFeedback(
      `🔔 Nuevo aviso para ${message.unitName}: ${message.visitorName} (${message.visitorType})`
    );
    sendBrowserSystemNotification(
      `Timbre PortaSmartQR · ${message.unitName}`,
      `${message.visitorName} (${message.visitorType}) — ${
        message.contactName || ""
      }`
    );
  }

  function requestNotificationPermissionIfNeeded() {
    safeRun(() => {
      if (
        typeof Notification === "function" &&
        Notification.permission === "default"
      ) {
        Notification.requestPermission().catch(() => {});
      }
    });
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

  function sanitizeCloudTopic(raw, dirKey) {
    const clean = String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return clean || `portasmartqr-${sanitizeDirKey(dirKey) || DEFAULT_DIR}`;
  }

  function getCloudTopic(dirKey) {
    const cleanDir = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const saved = safeRun(() =>
      localStorage.getItem(CLOUD_TOPIC_STORAGE_PREFIX + cleanDir)
    );
    return sanitizeCloudTopic(saved, cleanDir);
  }

  function setCloudTopic(dirKey, topic) {
    const cleanDir = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const nextTopic = sanitizeCloudTopic(topic, cleanDir);
    safeRun(() => {
      localStorage.setItem(CLOUD_TOPIC_STORAGE_PREFIX + cleanDir, nextTopic);
    });
    syncCloudTopicUI();
    return nextTopic;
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

  function loadDeletedInboxIds(dirKey) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const saved = safeRun(() =>
      localStorage.getItem(DELETED_INBOX_PREFIX + cleanKey)
    );
    const parsed = saved ? safeRun(() => JSON.parse(saved)) : [];
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  }

  function addDeletedInboxIds(dirKey, ids) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const current = new Set(loadDeletedInboxIds(cleanKey));
    (Array.isArray(ids) ? ids : [ids]).forEach((id) => {
      if (id !== undefined && id !== null) {
        current.add(String(id));
      }
    });
    const list = Array.from(current).slice(-500);
    safeRun(() => {
      localStorage.setItem(
        DELETED_INBOX_PREFIX + cleanKey,
        JSON.stringify(list)
      );
    });
  }

  function isInboxMessageDeleted(dirKey, id) {
    return loadDeletedInboxIds(dirKey).includes(String(id));
  }

  function loadAppInbox(dirKey) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const deletedSet = new Set(loadDeletedInboxIds(cleanKey));
    const saved = safeRun(() =>
      localStorage.getItem(INBOX_STORAGE_PREFIX + cleanKey)
    );
    if (!saved) return [];
    const parsed = safeRun(() => JSON.parse(saved));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && !deletedSet.has(String(item.id)));
  }

  function getLastSeenInboxId(dirKey) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    return Number(
      safeRun(() => localStorage.getItem(LAST_SEEN_INBOX_PREFIX + cleanKey)) || 0
    );
  }

  function setLastSeenInboxId(dirKey, id) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    safeRun(() => {
      localStorage.setItem(LAST_SEEN_INBOX_PREFIX + cleanKey, String(id || 0));
    });
  }

  function checkNewInboxAlerts(dirKey, shouldAlert = true) {
    const items = loadAppInbox(dirKey);
    if (!items.length) return;

    const latestId = Math.max(...items.map((i) => Number(i.id || 0)));
    const lastSeen = getLastSeenInboxId(dirKey);

    if (latestId > lastSeen) {
      setLastSeenInboxId(dirKey, latestId);
      if (shouldAlert) {
        const newest =
          items.find((i) => Number(i.id || 0) === latestId) || items[0];
        triggerIncomingAlert(newest);
      }
    }
  }

  function saveAppInboxMessage(dirKey, message, alertNow = true) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    if (isInboxMessageDeleted(cleanKey, message.id)) {
      return null;
    }

    const items = loadAppInbox(cleanKey);
    if (items.some((i) => String(i.id) === String(message.id))) {
      return message;
    }

    items.unshift(message);
    const trimmed = items.slice(0, 200);
    safeRun(
      () => {
        localStorage.setItem(
          INBOX_STORAGE_PREFIX + cleanKey,
          JSON.stringify(trimmed)
        );
      },
      (err) => showFeedback(`Error guardando aviso: ${err.message}`)
    );
    renderAppInbox();
    if (alertNow) {
      checkNewInboxAlerts(cleanKey, true);
    }
    return message;
  }

  async function publishMessageToCloud(dirKey, message) {
    const topic = getCloudTopic(dirKey);
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      Title: `PortaSmartQR · ${message.unitName}`,
      Tags: "bell,door",
      Priority: "high"
    };

    if (state && state.reportEmail && state.reportEmail.includes("@")) {
      headers.Email = state.reportEmail.trim();
    }

    const response = await fetch(
      `${CLOUD_API_BASE}/${encodeURIComponent(topic)}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(message)
      }
    );
    if (!response.ok) {
      throw new Error(`Nube respondió ${response.status}`);
    }
  }

  async function pullMessagesFromCloud(dirKey) {
    const cleanDir = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const topic = getCloudTopic(cleanDir);
    try {
      const url = `${CLOUD_API_BASE}/${encodeURIComponent(
        topic
      )}/json?poll=1&since=5m`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const rawText = await res.text();
      if (!rawText.trim()) return;

      const lines = rawText
        .trim()
        .split("\n")
        .map((l) => safeRun(() => JSON.parse(l)))
        .filter((obj) => obj && obj.event === "message" && obj.message);

      let addedAny = false;
      for (const line of lines) {
        const parsedMsg = safeRun(() => JSON.parse(line.message));
        if (
          parsedMsg &&
          parsedMsg.id &&
          !isInboxMessageDeleted(cleanDir, parsedMsg.id)
        ) {
          const exists = loadAppInbox(cleanDir).some(
            (i) => String(i.id) === String(parsedMsg.id)
          );
          if (!exists) {
            saveAppInboxMessage(cleanDir, { ...parsedMsg, read: false }, false);
            addedAny = true;
          }
        }
      }

      if (addedAny) {
        checkNewInboxAlerts(cleanDir, true);
      }
    } catch (_) {
      // Silencioso en polling periódico
    }
  }

  function markInboxMessageRead(dirKey, id) {
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const items = loadAppInbox(cleanKey).map((item) =>
      String(item.id) === String(id) ? { ...item, read: true } : item
    );
    safeRun(() => {
      localStorage.setItem(
        INBOX_STORAGE_PREFIX + cleanKey,
        JSON.stringify(items)
      );
    });
    renderAppInbox();
  }

  function deleteSingleInboxMessageByAdmin(dirKey, id) {
    if (!isAdminUnlocked()) {
      showFeedback("Solo el Modo Admin puede borrar mensajes definitivamente.");
      return;
    }
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    addDeletedInboxIds(cleanKey, [id]);
    const remaining = loadAppInbox(cleanKey).filter(
      (item) => String(item.id) !== String(id)
    );
    safeRun(() => {
      localStorage.setItem(
        INBOX_STORAGE_PREFIX + cleanKey,
        JSON.stringify(remaining)
      );
    });
    renderAppInbox();
    showFeedback("Mensaje eliminado definitivamente en Modo Admin.");
  }

  function clearAppInbox(dirKey) {
    if (!isAdminUnlocked()) {
      showFeedback("Solo el Modo Admin puede vaciar o borrar mensajes.");
      return;
    }
    const cleanKey = sanitizeDirKey(dirKey) || DEFAULT_DIR;
    const currentItems = loadAppInbox(cleanKey);
    addDeletedInboxIds(
      cleanKey,
      currentItems.map((i) => i.id)
    );
    safeRun(() => {
      localStorage.setItem(INBOX_STORAGE_PREFIX + cleanKey, JSON.stringify([]));
    });
    renderAppInbox();
    showFeedback("Mensajes borrados definitivamente.");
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
      "Canal",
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
      escapeCsvCell(log.channel || "web"),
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

  function triggerMonthlyDownload(dirKey, logsToExport, monthLabel) {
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
        const exported = triggerMonthlyDownload(
          dirKey,
          logs,
          lastExportedMonth
        );
        if (exported) {
          localStorage.setItem(storageKey, currentMonth);
          showFeedback(`Reporte mensual (${lastExportedMonth}) descargado en CSV.`);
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

  function buildVisitorMessageText(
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
    const text = buildVisitorMessageText(
      unit,
      placeName,
      coords,
      visitorData,
      contact
    );
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  }

  function getCurrentCoords(timeoutMs = 1500) {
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
          enableHighAccuracy: false,
          timeout: timeoutMs,
          maximumAge: 15000
        }
      );
    });
  }

  let currentDir = getCurrentDir();
  let state = loadConfig(currentDir);

  function syncCloudTopicUI() {
    safeRun(() => {
      const inboxSection = document.getElementById("appInboxSection");
      if (!inboxSection) return;

      const clearBtn = document.getElementById("clearInboxBtn");
      if (clearBtn) {
        clearBtn.style.display = isAdminUnlocked() ? "" : "none";
      }

      let topicBar = document.getElementById("cloudTopicBar");
      if (!topicBar) {
        topicBar = document.createElement("div");
        topicBar.id = "cloudTopicBar";
        topicBar.style.display = "flex";
        topicBar.style.flexWrap = "wrap";
        topicBar.style.gap = "6px";
        topicBar.style.alignItems = "center";
        topicBar.style.marginBottom = "8px";
        topicBar.style.fontSize = "12px";

        const lbl = document.createElement("label");
        lbl.htmlFor = "cloudTopicInput";
        lbl.textContent = "Canal nube (ntfy):";
        lbl.style.fontWeight = "600";

        const inp = document.createElement("input");
        inp.id = "cloudTopicInput";
        inp.type = "text";
        inp.style.flex = "1";
        inp.style.minWidth = "140px";
        inp.style.padding = "4px 6px";

        const syncBtn = document.createElement("button");
        syncBtn.id = "cloudSyncNowBtn";
        syncBtn.type = "button";
        syncBtn.textContent = "Guardar y revisar nube";
        syncBtn.style.padding = "4px 8px";
        syncBtn.style.cursor = "pointer";

        const testNotifBtn = document.createElement("button");
        testNotifBtn.id = "testPushNotifBtn";
        testNotifBtn.type = "button";
        testNotifBtn.textContent = "Probar notificación";
        testNotifBtn.style.padding = "4px 8px";
        testNotifBtn.style.cursor = "pointer";

        inp.addEventListener("change", () => {
          setCloudTopic(currentDir, inp.value);
          pullMessagesFromCloud(currentDir);
        });

        syncBtn.addEventListener("click", (e) => {
          e.preventDefault();
          setCloudTopic(currentDir, inp.value);
          pullMessagesFromCloud(currentDir);
          showFeedback(`Canal nube actualizado: ${getCloudTopic(currentDir)}`);
        });

        testNotifBtn.addEventListener("click", (e) => {
          e.preventDefault();
          playDoorbellSound();
          sendBrowserSystemNotification(
            "Prueba PortaSmartQR",
            `Canal activo: ${getCloudTopic(currentDir)}`
          );
        });

        topicBar.appendChild(lbl);
        topicBar.appendChild(inp);
        topicBar.appendChild(syncBtn);
        topicBar.appendChild(testNotifBtn);

        const listEl = document.getElementById("appInboxList");
        if (listEl && listEl.parentNode === inboxSection) {
          inboxSection.insertBefore(topicBar, listEl);
        } else {
          inboxSection.appendChild(topicBar);
        }
      }

      const inp = document.getElementById("cloudTopicInput");
      if (inp) {
        inp.value = getCloudTopic(currentDir);
      }
    });
  }

  function renderAppInbox() {
    safeRun(() => {
      syncCloudTopicUI();
      const listEl = document.getElementById("appInboxList");
      if (!listEl) return;

      const items = loadAppInbox(currentDir);
      const adminActive = isAdminUnlocked();
      listEl.innerHTML = "";

      if (items.length === 0) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent =
          "No hay avisos recibidos todavía (visitantes, carteros, entregas).";
        listEl.appendChild(empty);
        return;
      }

      items.forEach((item, index) => {
        const card = document.createElement("div");
        card.style.padding = "8px";
        card.style.marginBottom = "8px";
        card.style.borderRadius = "8px";
        card.style.border =
          !item.read && index === 0
            ? "1px solid rgba(56,189,248,0.75)"
            : "1px solid rgba(128,128,128,0.25)";
        card.style.opacity = item.read ? "0.72" : "1";

        const top = document.createElement("div");
        top.style.display = "flex";
        top.style.justifyContent = "space-between";
        top.style.gap = "8px";

        const title = document.createElement("strong");
        const phoneText = item.phone ? ` · Tel: ${item.phone}` : "";
        const badgeText = !item.read ? "🔔 Nuevo · " : "";
        title.textContent = `${badgeText}${item.unitName} — ${
          item.contactName || "Contacto"
        }${phoneText}`;

        const time = document.createElement("span");
        time.textContent = `${item.date} ${item.time}`;
        time.style.fontSize = "12px";

        top.appendChild(title);
        top.appendChild(time);

        const body = document.createElement("div");
        body.style.fontSize = "13px";
        body.style.marginTop = "4px";
        body.textContent = item.messageText;

        const actions = document.createElement("div");
        actions.style.marginTop = "6px";
        actions.style.display = "flex";
        actions.style.flexWrap = "wrap";
        actions.style.gap = "8px";

        const readBtn = document.createElement("button");
        readBtn.type = "button";
        readBtn.textContent = item.read ? "Leído" : "Marcar leído";
        readBtn.disabled = Boolean(item.read);
        readBtn.style.fontSize = "12px";
        readBtn.style.padding = "3px 8px";
        readBtn.style.cursor = item.read ? "default" : "pointer";
        readBtn.addEventListener("click", (e) => {
          e.preventDefault();
          markInboxMessageRead(currentDir, item.id);
        });

        const ringBtn = document.createElement("button");
        ringBtn.type = "button";
        ringBtn.textContent = "🔔 Sonar timbre";
        ringBtn.style.fontSize = "12px";
        ringBtn.style.padding = "3px 8px";
        ringBtn.style.cursor = "pointer";
        ringBtn.addEventListener("click", (e) => {
          e.preventDefault();
          playDoorbellSound();
        });

        actions.appendChild(readBtn);
        actions.appendChild(ringBtn);

        if (adminActive) {
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.textContent = "Borrar definitivo";
          delBtn.style.fontSize = "12px";
          delBtn.style.padding = "3px 8px";
          delBtn.style.cursor = "pointer";
          delBtn.addEventListener("click", (e) => {
            e.preventDefault();
            deleteSingleInboxMessageByAdmin(currentDir, item.id);
          });
          actions.appendChild(delBtn);
        }

        card.appendChild(top);
        card.appendChild(body);
        card.appendChild(actions);
        listEl.appendChild(card);
      });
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
        const canalTag = `[${(log.channel || "web").toUpperCase()}] `;
        when.textContent = `${canalTag}${log.date} · ${log.time} hs`;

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
      renderAppInbox();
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
        renderAppInbox();
        return state;
      }) || state
    );
  }

  function registerRingEvent(unit, visitorData, contact = null, channel = "web") {
    const now = new Date();
    const { date, time } = formatDateTime(now);
    saveLogEntry(currentDir, {
      id: now.getTime(),
      channel,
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

  async function sendNoticeForUnit(unit, contact, mode) {
    requestNotificationPermissionIfNeeded();
    const visitorData = getVisitorFormData();
    const senderKey = `${getDeviceFingerprintKey()}_${(
      visitorData.visitorName || "anon"
    ).toLowerCase()}`;

    const quota = checkAndRecordRingQuota(currentDir, senderKey);
    if (!quota.allowed) {
      showFeedback(
        `Límite alcanzado: máximo ${MAX_CONSECUTIVE_RINGS} timbres seguidos. Esperá ${quota.waitMin} min.`
      );
      return;
    }

    const cleanPhone = contact ? sanitizePhone(contact.phone) : "";
    const labelName =
      contact && contact.name && contact.name.trim()
        ? contact.name.trim()
        : `Teléfono ${contact ? contact.slot : 1}`;

    const sendWeb = mode === "web" || mode === "both";
    const sendWa = mode === "whatsapp" || mode === "both";

    if (sendWa && !cleanPhone) {
      showFeedback(
        `La unidad ${formatUnitLabel(
          unit,
          false
        )} no tiene número cargado para WhatsApp.`
      );
      if (!sendWeb) return;
    }

    registerRingEvent(unit, visitorData, contact, mode);
    showFeedback("Enviando aviso...");
    const coords = await getCurrentCoords(1500);

    const messageText = buildVisitorMessageText(
      unit,
      state.placeName,
      coords,
      visitorData,
      contact
    );

    if (sendWeb) {
      const now = new Date();
      const { date, time } = formatDateTime(now);
      const msgObj = {
        id: now.getTime(),
        date,
        time,
        unitName: formatUnitLabel(unit, true),
        contactName: labelName,
        phone: cleanPhone,
        visitorName: visitorData.visitorName,
        visitorType: visitorData.visitorType,
        messageText,
        read: false
      };

      saveAppInboxMessage(currentDir, msgObj, true);

      try {
        await publishMessageToCloud(currentDir, msgObj);
        showFeedback(
          `🔔 Enviado vía Web/Nube (${quota.count}/${MAX_CONSECUTIVE_RINGS}) a ${formatUnitLabel(
            unit,
            false
          )} (${labelName}).`
        );
      } catch (_) {
        showFeedback(
          `🔔 Guardado en bandeja local y sonó el timbre para ${formatUnitLabel(
            unit,
            false
          )}.`
        );
      }
    }

    if (sendWa && cleanPhone) {
      const finalUrl = buildWhatsAppUrl(
        cleanPhone,
        state.placeName,
        unit,
        coords,
        visitorData,
        contact
      );
      if (sendWeb) {
        window.open(finalUrl, "_blank", "noopener,noreferrer");
      } else {
        window.location.href = finalUrl;
      }
    }
  }

  function renderSelectedUnitDecisionPanel(visibleUnits) {
    safeRun(() => {
      const visitorUnits = document.getElementById("visitor-units");
      if (!visitorUnits || !visitorUnits.parentNode) return;

      let panel = document.getElementById("unitDecisionPanel");
      if (!panel) {
        panel = document.createElement("div");
        panel.id = "unitDecisionPanel";
        panel.style.marginTop = "12px";
        panel.style.padding = "12px";
        panel.style.borderRadius = "10px";
        panel.style.border = "1px solid rgba(56,189,248,0.5)";
        visitorUnits.parentNode.insertBefore(panel, visitorUnits.nextSibling);
      }

      const unit = visibleUnits.find(
        (u) => Number(u.id) === Number(selectedUnitId)
      );
      if (!unit) {
        panel.classList.add("hidden");
        panel.innerHTML = "";
        return;
      }

      panel.classList.remove("hidden");
      panel.innerHTML = "";

      const contacts =
        unit.featuresEnabled === false
          ? (unit.contacts || []).slice(0, 1)
          : unit.contacts || [];
      const activeContacts = contacts.filter(
        (c) => c.enabled !== false && (c.name || sanitizePhone(c.phone))
      );

      const chosenContact =
        activeContacts.find(
          (c) => Number(c.slot) === Number(selectedContactSlot)
        ) ||
        activeContacts[0] ||
        null;

      const header = document.createElement("div");
      header.style.display = "flex";
      header.style.justifyContent = "space-between";
      header.style.alignItems = "center";
      header.style.marginBottom = "8px";

      const title = document.createElement("strong");
      title.textContent = `Unidad seleccionada: ${formatUnitLabel(unit, true)}`;

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.textContent = "Cerrar";
      closeBtn.style.padding = "4px 8px";
      closeBtn.style.cursor = "pointer";
      closeBtn.addEventListener("click", (e) => {
        e.preventDefault();
        selectedUnitId = null;
        renderSelectedUnitDecisionPanel(visibleUnits);
      });

      header.appendChild(title);
      header.appendChild(closeBtn);
      panel.appendChild(header);

      if (activeContacts.length > 0) {
        const contactLbl = document.createElement("div");
        contactLbl.textContent = "Elegí contacto y número:";
        contactLbl.style.fontSize = "12px";
        contactLbl.style.marginBottom = "6px";
        panel.appendChild(contactLbl);

        const contactList = document.createElement("div");
        contactList.style.display = "flex";
        contactList.style.flexDirection = "column";
        contactList.style.gap = "6px";
        contactList.style.marginBottom = "10px";

        activeContacts.forEach((c) => {
          const isSelected =
            chosenContact && Number(c.slot) === Number(chosenContact.slot);
          const rowBtn = document.createElement("button");
          rowBtn.type = "button";
          const cName =
            c.name && c.name.trim() ? c.name.trim() : `Teléfono ${c.slot}`;
          const cPhone = sanitizePhone(c.phone) || "Sin número";
          rowBtn.textContent = `${isSelected ? "✓ " : ""}${cName} · ${cPhone}`;
          rowBtn.style.textAlign = "left";
          rowBtn.style.padding = "8px 10px";
          rowBtn.style.borderRadius = "8px";
          rowBtn.style.cursor = "pointer";
          rowBtn.style.fontWeight = isSelected ? "700" : "400";

          rowBtn.addEventListener("click", (e) => {
            e.preventDefault();
            selectedContactSlot = c.slot;
            renderSelectedUnitDecisionPanel(visibleUnits);
          });

          contactList.appendChild(rowBtn);
        });

        panel.appendChild(contactList);
      } else {
        const noNum = document.createElement("p");
        noNum.className = "muted";
        noNum.textContent = "Esta unidad no tiene contactos ni números cargados.";
        panel.appendChild(noNum);
      }

      const channelRow = document.createElement("div");
      channelRow.style.display = "flex";
      channelRow.style.flexWrap = "wrap";
      channelRow.style.gap = "8px";

      const btnWeb = document.createElement("button");
      btnWeb.type = "button";
      btnWeb.textContent = "Vía Web (sin WhatsApp)";
      btnWeb.style.padding = "8px 12px";
      btnWeb.style.borderRadius = "8px";
      btnWeb.style.cursor = "pointer";
      btnWeb.addEventListener("click", (e) => {
        e.preventDefault();
        sendNoticeForUnit(unit, chosenContact, "web");
      });

      const btnWa = document.createElement("button");
      btnWa.type = "button";
      btnWa.textContent = "Vía WhatsApp";
      btnWa.style.padding = "8px 12px";
      btnWa.style.borderRadius = "8px";
      btnWa.style.cursor = "pointer";
      btnWa.addEventListener("click", (e) => {
        e.preventDefault();
        sendNoticeForUnit(unit, chosenContact, "whatsapp");
      });

      const btnBoth = document.createElement("button");
      btnBoth.type = "button";
      btnBoth.textContent = "Vía Web + WhatsApp";
      btnBoth.style.padding = "8px 12px";
      btnBoth.style.borderRadius = "8px";
      btnBoth.style.cursor = "pointer";
      btnBoth.addEventListener("click", (e) => {
        e.preventDefault();
        sendNoticeForUnit(unit, chosenContact, "both");
      });

      channelRow.appendChild(btnWeb);
      channelRow.appendChild(btnWa);
      channelRow.appendChild(btnBoth);
      panel.appendChild(channelRow);

      const feedback = document.createElement("div");
      feedback.id = "webSendFeedback";
      feedback.style.marginTop = "8px";
      feedback.style.fontSize = "12px";
      panel.appendChild(feedback);
    });
  }

  function renderVisitorView() {
    safeRun(() => {
      renderAppInbox();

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
        renderSelectedUnitDecisionPanel([]);
        return;
      }

      visibleUnits.forEach((unit) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bell-btn";
        const isCurrent = Number(selectedUnitId) === Number(unit.id);
        if (isCurrent) {
          btn.classList.add("active");
        }

        const mainTitle = document.createElement("div");
        mainTitle.textContent = formatUnitLabel(unit, true);
        btn.appendChild(mainTitle);

        const sub = document.createElement("span");
        sub.textContent = "Tocar unidad para elegir envío";
        btn.appendChild(sub);

        btn.addEventListener("click", (e) => {
          e.preventDefault();
          selectedUnitId = unit.id;
          selectedContactSlot = 1;
          renderVisitorView();
        });

        visitorContainer.appendChild(btn);
      });

      renderSelectedUnitDecisionPanel(visibleUnits);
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

    showFeedback("Contraseña incorrecta.");
    safeRun(() => window.alert("Contraseña incorrecta."));
    return false;
  }

  function openAdminMode(forcePrompt = false) {
    const unlocked = isAdminUnlocked();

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
        openAdminMode(false);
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
      const clearInboxBtn = document.getElementById("clearInboxBtn");
      if (clearInboxBtn) {
        clearInboxBtn.addEventListener("click", (event) => {
          event.preventDefault();
          if (!isAdminUnlocked()) {
            showFeedback("Solo el Modo Admin puede vaciar los mensajes.");
            return;
          }
          if (
            window.confirm(
              "¿Seguro que querés borrar definitivamente todos los mensajes recibidos (incluidos los no leídos)?"
            )
          ) {
            clearAppInbox(currentDir);
          }
        });
      }

      const codeInput = document.getElementById("placeCode");
      if (codeInput) {
        codeInput.addEventListener("change", () => {
          const nextDir = sanitizeDirKey(codeInput.value) || DEFAULT_DIR;
          if (nextDir !== currentDir) {
            currentDir = nextDir;
            state = loadConfig(currentDir);
            selectedUnitId = null;
            fillEditorForm();
            renderVisitorView();
            renderAppInbox();
            pullMessagesFromCloud(currentDir);
            showFeedback(`Cargada dirección: ${currentDir}`);
          }
        });
      }

      const packSelect = document.getElementById("packSelect");
      if (packSelect) {
        packSelect.addEventListener("change", () => {
          state.pack = clampPack(packSelect.value, state.pack);
          applyPackVisibility();
        });
      }

      const saveBtn = document.getElementById("saveConfigBtn");
      if (saveBtn) {
        saveBtn.addEventListener("click", (event) => {
          event.preventDefault();
          readEditorForm();
          showFeedback(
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
            showFeedback("No hay registros de timbre para exportar todavía.");
            return;
          }
          const monthLabel = getCurrentMonthKey(new Date());
          triggerMonthlyDownload(currentDir, logs, monthLabel);
          showFeedback("Archivo CSV descargado.");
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
          openAdminMode(false);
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
    checkNewInboxAlerts(currentDir, false);
    pullMessagesFromCloud(currentDir);

    if (wantsAdminMode()) {
      openAdminMode(true);
    } else {
      switchMode("visitor");
    }

    setInterval(() => {
      pullMessagesFromCloud(currentDir);
      checkNewInboxAlerts(currentDir, true);
      renderAppInbox();
    }, 4000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();