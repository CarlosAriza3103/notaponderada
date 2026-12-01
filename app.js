(() => {
  "use strict";

  /* ───────── Referencias al DOM ───────── */
  const $ = (id) => document.getElementById(id);

  const rowsContainer = $("rowsContainer");
  const addRowBtn = $("addRowBtn");
  const resetBtn = $("resetBtn");
  const clearAllBtn = $("clearAllBtn");
  const calcBtn = $("calcBtn");
  const scaleSelect = $("scaleSelect");
  const minPassingInput = $("minPassing");
  const downloadPdfBtn = $("downloadPdfBtn");
  const infoBtn = $("infoBtn");
  const infoDialog = $("infoDialog");
  const infoClose = $("infoClose");

  const percentAlert = $("percentAlert");
  const totalPercentChip = $("totalPercentChip");
  const updatedPill = $("updatedPill");
  const summaryPanel = $("summaryPanel");

  const ring = $("ring");
  const ringProgress = $("ringProgress");
  const averageValue = $("averageValue");
  const scaleLabel = $("scaleLabel");
  const evaluatedPercentEl = $("evaluatedPercent");
  const remainingPercentEl = $("remainingPercent");
  const evaluatedBar = $("evaluatedBar");
  const remainingBar = $("remainingBar");
  const neededGradeEl = $("neededGrade");
  const statusMessage = $("statusMessage");
  const detailBody = $("detailBody");

  const themeButtons = document.querySelectorAll("[data-theme-btn]");
  const footerThemeBtn = $("footerThemeBtn");
  const footerThemeIcon = $("footerThemeIcon");
  const footerThemeLabel = $("footerThemeLabel");

  /* ───────── Constantes ───────── */
  const RING_C = 2 * Math.PI * 86; // circunferencia del anillo (r = 86)
  const DEFAULT_MIN = { 5: "3.0", 10: "6.0", 100: "60" };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const defaultCuts = [
    { name: "Corte 1", percent: 30, grade: 3.5 },
    { name: "Corte 2", percent: 30, grade: 4.0 },
    { name: "Corte 3", percent: 40, grade: 4.5 }
  ];

  /* ───────── Utilidades ───────── */
  function round2(num) {
    return Math.round(num * 100) / 100;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getScaleMax() {
    return parseFloat(scaleSelect.value) || 5;
  }

  function fmtScale(max) {
    return max === 100 ? "100" : max.toFixed(1);
  }

  function icon(name) {
    return `<svg class="icon"><use href="#i-${name}"/></svg>`;
  }

  /* ───────── Filas de cortes ───────── */
  function createCutRow(cut = { name: "", percent: "", grade: "" }, focusPercent = false) {
    const row = document.createElement("div");
    row.className = "cut-row";
    row.innerHTML = `
      <input type="text" class="cut-name" placeholder="Ej. Parcial 1" value="${escapeHtml(cut.name)}" aria-label="Nombre del corte" autocomplete="off">
      <div class="input-suffix">
        <input type="number" class="cut-percent" placeholder="Peso" step="any" min="0" max="100" inputmode="decimal" value="${escapeHtml(cut.percent)}" aria-label="Porcentaje del corte">
      </div>
      <input type="number" class="cut-grade" placeholder="Nota" step="any" min="0" inputmode="decimal" value="${escapeHtml(cut.grade)}" aria-label="Nota del corte">
      <button type="button" class="btn-remove" title="Eliminar fila" aria-label="Eliminar fila">${icon("x")}</button>
    `;

    row.querySelector(".btn-remove").addEventListener("click", () => {
      row.classList.add("removing");
      setTimeout(() => {
        row.remove();
        recalculate();
      }, reduceMotion ? 0 : 160);
    });

    row.querySelectorAll("input").forEach((input) => {
      input.addEventListener("input", recalculate);
    });

    rowsContainer.appendChild(row);
    if (focusPercent) row.querySelector(".cut-percent").focus();
  }

  function loadCuts(cutsList) {
    rowsContainer.innerHTML = "";
    cutsList.forEach((cut) => createCutRow(cut));
    recalculate();
  }

  /* ───────── Animación del promedio ───────── */
  let shownAverage = 0;
  let rafId = 0;

  function animateNumber(el, to) {
    cancelAnimationFrame(rafId);
    if (reduceMotion) {
      shownAverage = to;
      el.textContent = to.toFixed(2);
      return;
    }
    const from = shownAverage;
    const start = performance.now();
    const duration = 450;

    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      shownAverage = from + (to - from) * eased;
      el.textContent = shownAverage.toFixed(2);
      if (t < 1) rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
  }

  function flashUpdated() {
    updatedPill.classList.remove("pulse");
    void updatedPill.offsetWidth; // reinicia la animación
    updatedPill.classList.add("pulse");
  }

  /* ───────── Cálculo principal ───────── */
  function recalculate() {
    const scaleMax = getScaleMax();
    const minPassing = parseFloat(minPassingInput.value);
    const passingGoal = Number.isFinite(minPassing) ? minPassing : scaleMax * 0.6;

    scaleLabel.textContent = `/ ${fmtScale(scaleMax)}`;

    const rows = [...rowsContainer.querySelectorAll(".cut-row")];
    let totalPercent = 0;
    let evaluatedPercent = 0;
    let weightedSum = 0;
    let gradeOutOfRange = false;

    detailBody.innerHTML = "";
    const summaryRows = [];

    rows.forEach((row, idx) => {
      const pctInput = row.querySelector(".cut-percent");
      const gradeInput = row.querySelector(".cut-grade");

      const name = row.querySelector(".cut-name").value.trim() || `Corte ${idx + 1}`;
      const pct = parseFloat(pctInput.value);
      const grade = parseFloat(gradeInput.value);
      const hasGrade = Number.isFinite(grade);

      gradeInput.max = scaleMax;
      const badGrade = hasGrade && (grade < 0 || grade > scaleMax);
      const badPct = Number.isFinite(pct) && (pct < 0 || pct > 100);
      gradeInput.classList.toggle("invalid", badGrade);
      pctInput.classList.toggle("invalid", badPct);
      if (badGrade) gradeOutOfRange = true;

      const validPct = Number.isFinite(pct) && pct > 0 ? pct : 0;
      totalPercent += validPct;

      let contribution = null;
      if (validPct > 0 && hasGrade) {
        contribution = (grade * validPct) / 100;
        weightedSum += contribution;
        evaluatedPercent += validPct;
      }

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(name)}</td>
        <td>${round2(validPct)}%</td>
        <td>${hasGrade ? grade : '<span class="pending">—</span>'}</td>
        <td>${contribution !== null ? contribution.toFixed(2) : '<span class="pending">—</span>'}</td>
      `;
      detailBody.appendChild(tr);

      summaryRows.push({
        index: idx + 1,
        name,
        percent: round2(validPct),
        grade: hasGrade ? grade : null,
        rowContribution: contribution !== null ? contribution.toFixed(2) : "—"
      });
    });

    // Fila de total
    const totalRow = document.createElement("tr");
    totalRow.className = "total";
    totalRow.innerHTML = `
      <td>Total</td>
      <td>${round2(totalPercent)}%</td>
      <td></td>
      <td>${weightedSum.toFixed(2)}</td>
    `;
    detailBody.appendChild(totalRow);

    /* Avisos de porcentajes y notas */
    const messages = [];
    let alertIsDanger = false;
    const over = totalPercent > 100.0001;
    const under = totalPercent > 0 && totalPercent < 99.9999;

    if (over) {
      messages.push(`La suma de porcentajes es ${round2(totalPercent)}% y tiene que ser 100%.`);
      alertIsDanger = true;
    } else if (under) {
      messages.push(`Los porcentajes suman ${round2(totalPercent)}%; deben sumar 100%.`);
    }
    if (gradeOutOfRange) {
      messages.push(`Hay notas fuera de la escala (0 – ${fmtScale(scaleMax)}).`);
      alertIsDanger = true;
    }

    if (messages.length) {
      percentAlert.innerHTML = messages.map((m) => `<div>${escapeHtml(m)}</div>`).join("");
      percentAlert.className = alertIsDanger ? "alert" : "alert warn";
    } else {
      percentAlert.innerHTML = "";
      percentAlert.className = "alert hidden";
    }

    totalPercentChip.textContent = `Suma de pesos: ${round2(totalPercent)}%`;
    totalPercentChip.className = `chip ${over ? "fail" : under || totalPercent === 0 ? "warn" : "ok"}`;

    /* Métricas */
    const remainingPct = Math.max(0, 100 - evaluatedPercent);
    const currentAvg = evaluatedPercent > 0 ? (weightedSum * 100) / evaluatedPercent : 0;
    const projectedFinal = weightedSum;

    evaluatedPercentEl.textContent = `${round2(evaluatedPercent)}%`;
    remainingPercentEl.textContent = `${round2(remainingPct)}%`;
    evaluatedBar.style.width = `${clamp(evaluatedPercent, 0, 100)}%`;
    remainingBar.style.width = `${clamp(remainingPct, 0, 100)}%`;

    /* Estado y mensajes */
    let state = "idle";
    let iconName = "info";
    let neededText = "";
    let statusText = "";

    if (evaluatedPercent === 0) {
      neededText = "Ingresa tus notas para calcular";
      statusText = "Escribe al menos una nota con su porcentaje para ver tu promedio y lo que te falta.";
    } else if (remainingPct <= 0.0001) {
      if (projectedFinal >= passingGoal) {
        state = "ok";
        iconName = "check";
        neededText = "No necesitas nota adicional";
        statusText = `¡Aprobaste! Tu promedio final es ${projectedFinal.toFixed(2)} y la nota mínima es ${passingGoal}.`;
      } else {
        state = "fail";
        iconName = "xcircle";
        neededText = "No alcanzas la nota mínima";
        statusText = `Tu promedio final es ${projectedFinal.toFixed(2)}, por debajo de la nota mínima (${passingGoal}).`;
      }
    } else {
      const needed = ((passingGoal - projectedFinal) * 100) / remainingPct;
      if (needed <= 0) {
        state = "ok";
        iconName = "check";
        neededText = "No necesitas nota adicional";
        statusText = `Ya superaste la meta con el ${round2(evaluatedPercent)}% evaluado: llevas ${projectedFinal.toFixed(2)} acumulado.`;
      } else if (needed > scaleMax) {
        state = "fail";
        iconName = "xcircle";
        neededText = `Necesitarías más de ${fmtScale(scaleMax)}`;
        statusText = `Aunque saques la nota máxima en el ${round2(remainingPct)}% que falta, no alcanzas la nota mínima.`;
      } else {
        state = "warn";
        iconName = "target";
        neededText = `${needed.toFixed(2)} en el ${round2(remainingPct)}% restante`;
        statusText = `Necesitas un promedio de ${needed.toFixed(2)} en el ${round2(remainingPct)}% que falta (con lo evaluado llevas un promedio de ${currentAvg.toFixed(2)}).`;
      }
    }

    neededGradeEl.className = `needed ${state}`;
    neededGradeEl.innerHTML = `${icon(iconName)}<span>${escapeHtml(neededText)}</span>`;
    statusMessage.className = `status-text ${state}`;
    statusMessage.textContent = statusText;

    /* Anillo */
    const pct = clamp((projectedFinal / scaleMax) * 100, 0, 100);
    ring.dataset.state = state;
    ringProgress.style.strokeDashoffset = String(RING_C * (1 - pct / 100));
    ringProgress.style.opacity = pct > 0 ? "1" : "0";
    animateNumber(averageValue, projectedFinal);

    flashUpdated();

    return {
      scaleMax,
      passingGoal,
      totalPercent: round2(totalPercent),
      evaluatedPercent: round2(evaluatedPercent),
      remainingPercent: round2(remainingPct),
      projectedFinal: projectedFinal.toFixed(2),
      neededText,
      statusText,
      state,
      summaryRows
    };
  }

  /* ───────── Tema claro / oscuro ───────── */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);

    themeButtons.forEach((btn) => {
      const active = btn.dataset.themeBtn === theme;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    footerThemeLabel.textContent = theme === "dark" ? "Modo oscuro" : "Modo claro";
    footerThemeIcon.setAttribute("href", theme === "dark" ? "#i-moon" : "#i-sun");

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#0b1019" : "#ffffff");

    try {
      localStorage.setItem("np-theme", theme);
    } catch (e) {
      /* sin almacenamiento disponible */
    }
  }

  themeButtons.forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.themeBtn));
  });

  footerThemeBtn.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
  });

  /* ───────── Eventos ───────── */
  addRowBtn.addEventListener("click", () => {
    const count = rowsContainer.querySelectorAll(".cut-row").length + 1;

    // Sugiere el porcentaje que falta para llegar a 100
    let used = 0;
    rowsContainer.querySelectorAll(".cut-percent").forEach((input) => {
      const v = parseFloat(input.value);
      if (Number.isFinite(v) && v > 0) used += v;
    });
    const suggested = used < 100 ? round2(100 - used) : "";

    createCutRow({ name: `Corte ${count}`, percent: suggested, grade: "" }, true);
    recalculate();
  });

  resetBtn.addEventListener("click", () => {
    scaleSelect.value = "5";
    minPassingInput.value = DEFAULT_MIN[5];
    loadCuts(defaultCuts);
  });

  clearAllBtn.addEventListener("click", () => {
    rowsContainer.querySelectorAll(".cut-grade").forEach((input) => {
      input.value = "";
    });
    recalculate();
  });

  calcBtn.addEventListener("click", () => {
    recalculate();
    if (window.matchMedia("(max-width: 1000px)").matches) {
      summaryPanel.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
  });

  scaleSelect.addEventListener("change", () => {
    minPassingInput.value = DEFAULT_MIN[getScaleMax()] ?? minPassingInput.value;
    recalculate();
  });

  minPassingInput.addEventListener("input", recalculate);

  /* Ventana de ayuda */
  infoBtn.addEventListener("click", () => infoDialog.showModal());
  infoClose.addEventListener("click", () => infoDialog.close());
  infoDialog.addEventListener("click", (e) => {
    if (e.target === infoDialog) infoDialog.close(); // clic en el fondo
  });

  /* ───────── PDF (se dibuja directo con jsPDF) ───────── */
  const PDF_COLORS = {
    navy: "#1e3a8a",
    blue: "#2563eb",
    cyan: "#22d3ee",
    sky: "#7dd3fc",
    paleBlue: "#bfdbfe",
    ink: "#0f172a",
    text: "#334155",
    muted: "#64748b",
    line: "#e2e8f0",
    soft: "#f1f5f9",
    zebra: "#f8fafc",
    total: "#dbeafe",
    white: "#ffffff"
  };

  const PDF_STATES = {
    ok: { fg: "#15803d", bg: "#f0fdf4", bar: "#16a34a", label: "¡Vas muy bien!" },
    warn: { fg: "#b45309", bg: "#fffbeb", bar: "#f59e0b", label: "Aún estás a tiempo" },
    fail: { fg: "#b91c1c", bg: "#fef2f2", bar: "#ef4444", label: "Necesita atención" },
    idle: { fg: "#475569", bg: "#f1f5f9", bar: "#94a3b8", label: "Sin notas todavía" }
  };

  // Deja solo caracteres que la fuente estándar del PDF sabe dibujar
  function pdfClean(value) {
    return String(value ?? "")
      .replace(/[–—]/g, "-")
      .replace(/[^ -~ -ÿ]/g, "")
      .trim();
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function buildPdf(data, info) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
    const C = PDF_COLORS;
    const st = PDF_STATES[data.state] || PDF_STATES.idle;
    const W = 210;
    const H = 297;
    const M = 16;
    const CW = W - M * 2;
    let y = 0;

    const fill = (hex) => doc.setFillColor(...hexToRgb(hex));
    const stroke = (hex) => doc.setDrawColor(...hexToRgb(hex));
    const color = (hex) => doc.setTextColor(...hexToRgb(hex));
    const font = (weight, size) => {
      doc.setFont("helvetica", weight);
      doc.setFontSize(size);
    };

    // Recorta el texto con "..." si no cabe (usa la fuente actual)
    const fit = (text, maxW) => {
      let t = String(text);
      if (doc.getTextWidth(t) <= maxW) return t;
      while (t.length > 1 && doc.getTextWidth(t + "...") > maxW) t = t.slice(0, -1);
      return t + "...";
    };

    // Polígono con puntos absolutos
    const poly = (pts, style) => {
      const segs = [];
      for (let i = 1; i < pts.length; i++) {
        segs.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
      }
      doc.lines(segs, pts[0][0], pts[0][1], [1, 1], style, true);
    };

    // Ícono de la app: birrete de graduación dentro de un cuadro redondeado
    const drawLogo = (x, yy, size, bg, fg) => {
      fill(bg);
      doc.roundedRect(x, yy, size, size, size * 0.26, size * 0.26, "F");

      const u = size / 28;
      const P = (px, py) => [x + (px + 2) * u, yy + (py + 2.2) * u];

      fill(fg);
      poly([P(12, 4.6), P(21.5, 9.2), P(12, 13.8), P(2.5, 9.2)], "F");

      stroke(bg);
      doc.setLineWidth(size * 0.035);
      poly([P(6.6, 12.6), P(12, 15.2), P(17.4, 12.6), P(17.4, 16.4), P(12, 19.2), P(6.6, 16.4)], "FD");

      stroke(fg);
      doc.setLineWidth(size * 0.06);
      doc.setLineCap("round");
      doc.line(...P(21.5, 9.2), ...P(21.5, 15.4));
      doc.setLineCap("butt");
    };

    doc.setProperties({
      title: `NotaPonderada - ${info.subject || "Reporte de calificaciones"}`,
      author: info.studentName || "NotaPonderada",
      creator: "NotaPonderada"
    });

    /* ── Encabezado ── */
    fill(C.navy);
    doc.rect(0, 0, W, 40, "F");
    fill(C.cyan);
    doc.rect(0, 40, W, 1.6, "F");

    drawLogo(M, 10.5, 19, C.white, C.navy);

    font("bold", 21);
    color(C.white);
    doc.text("Nota", M + 25, 21.5);
    const noteW = doc.getTextWidth("Nota");
    color(C.sky);
    doc.text("Ponderada", M + 25 + noteW, 21.5);

    font("normal", 9.5);
    color(C.paleBlue);
    doc.text("Reporte de calificaciones por cortes y porcentajes", M + 25, 28.5);

    font("normal", 7.5);
    color(C.paleBlue);
    doc.text("FECHA DEL REPORTE", W - M, 16.5, { align: "right" });
    font("bold", 10.5);
    color(C.white);
    doc.text(info.dateText, W - M, 23, { align: "right" });

    /* ── Título ── */
    y = 55;
    font("bold", 18);
    color(C.ink);
    const heading = info.subject ? `Así vas en ${info.subject}` : "Así van tus notas";
    const headLines = doc.splitTextToSize(heading, CW).slice(0, 2);
    doc.text(headLines, M, y);
    y += (headLines.length - 1) * 7.5 + 7;

    font("normal", 10);
    color(C.muted);
    doc.text("Resumen de tus calificaciones y lo que pesa cada corte en tu nota final.", M, y);
    y += 7;

    /* ── Datos generales ── */
    const fields = [
      ["Nombre", info.studentName],
      ["Curso / Carrera", info.careerOrGrade],
      ["Periodo / Corte", info.periodOrCut],
      ["Materia", info.subject]
    ].filter(([, v]) => v);
    fields.push(["Escala de notas", `0 - ${fmtScale(data.scaleMax)}`]);
    fields.push(["Nota mínima para aprobar", String(data.passingGoal)]);

    const infoRows = Math.ceil(fields.length / 2);
    const infoH = infoRows * 12 + 6;
    fill(C.soft);
    stroke(C.line);
    doc.setLineWidth(0.3);
    doc.roundedRect(M, y, CW, infoH, 3, 3, "FD");

    fields.forEach(([label, value], i) => {
      const x = M + 6 + (i % 2) * (CW / 2);
      const cy = y + 5 + Math.floor(i / 2) * 12;
      font("bold", 7);
      color(C.muted);
      doc.text(label.toUpperCase(), x, cy + 3);
      font("bold", 10.5);
      color(C.ink);
      doc.text(fit(value, CW / 2 - 10), x, cy + 9);
    });
    y += infoH + 8;

    /* ── Tarjeta del promedio ── */
    const heroH = 50;
    fill(st.bg);
    stroke(C.line);
    doc.setLineWidth(0.3);
    doc.roundedRect(M, y, CW, heroH, 4, 4, "FD");
    fill(st.bar);
    doc.roundedRect(M, y, 3.2, heroH, 1.6, 1.6, "F");

    const lx = M + 10;
    font("bold", 7.5);
    color(st.fg);
    doc.text("PROMEDIO FINAL", lx, y + 11);

    font("bold", 34);
    color(st.fg);
    doc.text(data.projectedFinal, lx, y + 28);
    const numW = doc.getTextWidth(data.projectedFinal);
    font("normal", 10);
    color(C.muted);
    doc.text(`de ${fmtScale(data.scaleMax)}`, lx + numW + 2, y + 28);

    font("bold", 8);
    const pillW = doc.getTextWidth(st.label) + 9;
    fill(C.white);
    stroke(st.bar);
    doc.setLineWidth(0.3);
    doc.roundedRect(lx, y + 34, pillW, 7, 3.5, 3.5, "FD");
    color(st.fg);
    doc.text(st.label, lx + pillW / 2, y + 38.6, { align: "center" });

    stroke(C.line);
    doc.setLineWidth(0.3);
    doc.line(M + 62, y + 8, M + 62, y + heroH - 8);

    const rx = M + 70;
    const rw = CW - 70 - 8;

    const metric = (label, value, mx) => {
      font("bold", 7.5);
      color(C.muted);
      doc.text(label.toUpperCase(), mx, y + 11);
      font("bold", 15);
      color(C.ink);
      doc.text(value, mx, y + 19);
    };
    metric("Porcentaje evaluado", `${data.evaluatedPercent}%`, rx);
    metric("Porcentaje restante", `${data.remainingPercent}%`, rx + rw / 2);

    const barY = y + 24;
    fill(C.line);
    doc.roundedRect(rx, barY, rw, 2.6, 1.3, 1.3, "F");
    const ratio = Math.min(1, Math.max(0, data.evaluatedPercent / 100));
    if (ratio > 0.01) {
      fill(st.bar);
      doc.roundedRect(rx, barY, Math.max(2.6, rw * ratio), 2.6, 1.3, 1.3, "F");
    }

    font("bold", 7.5);
    color(C.muted);
    doc.text("NOTA REQUERIDA PARA APROBAR", rx, y + 35);
    font("bold", 10.5);
    color(st.fg);
    const needLines = doc.splitTextToSize(pdfClean(data.neededText), rw).slice(0, 2);
    doc.text(needLines, rx, y + 41.5);

    y += heroH + 7;

    /* ── Mensaje de estado ── */
    font("normal", 10);
    color(C.text);
    const statusLines = doc.splitTextToSize(pdfClean(data.statusText), CW);
    doc.text(statusLines, M, y + 3);
    y += statusLines.length * 4.3 + 11;

    /* ── Tabla de detalle ── */
    const cols = [
      { label: "#", w: 12, align: "center" },
      { label: "Corte / Evaluación", w: 74, align: "left" },
      { label: "Porcentaje", w: 28, align: "center" },
      { label: "Nota", w: 26, align: "center" },
      { label: "Aporte al promedio", w: 38, align: "center" }
    ];

    const drawSectionTitle = (text) => {
      fill(C.cyan);
      doc.roundedRect(M, y - 4.4, 1.6, 6.2, 0.8, 0.8, "F");
      font("bold", 12.5);
      color(C.navy);
      doc.text(text, M + 4.5, y);
      y += 5;
    };

    const drawTableHeader = () => {
      fill(C.navy);
      doc.rect(M, y, CW, 9, "F");
      font("bold", 8.5);
      color(C.white);
      let x = M;
      cols.forEach((col) => {
        if (col.align === "left") doc.text(col.label, x + 4, y + 5.9);
        else doc.text(col.label, x + col.w / 2, y + 5.9, { align: "center" });
        x += col.w;
      });
      y += 9;
    };

    const drawRow = (cells, opts) => {
      if (y + 9 > H - 22) {
        doc.addPage();
        y = 20;
        drawTableHeader();
      }
      fill(opts.fillHex);
      doc.rect(M, y, CW, 9, "F");
      stroke(C.line);
      doc.setLineWidth(0.2);
      doc.line(M, y + 9, M + CW, y + 9);

      let x = M;
      cols.forEach((col, i) => {
        const raw = String(cells[i]);
        font(opts.bold || i === 4 ? "bold" : "normal", 9.5);
        if (raw === "-" || i === 0) color(C.muted);
        else if (i === 4) color(C.navy);
        else color(C.ink);

        if (col.align === "left") doc.text(fit(raw, col.w - 8), x + 4, y + 5.9);
        else doc.text(raw, x + col.w / 2, y + 5.9, { align: "center" });
        x += col.w;
      });
      y += 9;
    };

    if (y + 30 > H - 24) {
      doc.addPage();
      y = 24;
    }
    drawSectionTitle("Detalle de cálculos");
    y += 3;
    drawTableHeader();

    data.summaryRows.forEach((r, idx) => {
      drawRow(
        [
          String(r.index),
          pdfClean(r.name),
          `${r.percent}%`,
          r.grade !== null ? String(r.grade) : "-",
          pdfClean(r.rowContribution)
        ],
        { fillHex: idx % 2 === 0 ? C.white : C.zebra, bold: false }
      );
    });
    drawRow(["", "Total", `${data.totalPercent}%`, "", data.projectedFinal], { fillHex: C.total, bold: true });

    y += 7;
    if (y + 6 > H - 19) {
      doc.addPage();
      y = 24;
    }
    font("normal", 8.5);
    color(C.muted);
    doc.text("Aporte = nota × porcentaje ÷ 100. La suma de los aportes es tu promedio.", M, y);
    if (Math.abs(data.totalPercent - 100) > 0.01) {
      y += 5;
      color(PDF_STATES.warn.fg);
      doc.text(`Ojo: los porcentajes suman ${data.totalPercent}% (deberían sumar 100%).`, M, y);
    }

    /* ── Pie de página en todas las hojas ── */
    const total = doc.getNumberOfPages();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      stroke(C.line);
      doc.setLineWidth(0.3);
      doc.line(M, H - 17, W - M, H - 17);
      drawLogo(M, H - 14.5, 6, C.blue, C.white);
      font("bold", 8);
      color(C.ink);
      doc.text("NotaPonderada", M + 8, H - 10.2);
      const nameW = doc.getTextWidth("NotaPonderada");
      font("normal", 8);
      color(C.muted);
      doc.text("· Tu aliado académico", M + 8 + nameW + 1.5, H - 10.2);
      doc.text(`Página ${p} de ${total}`, W - M, H - 10.2, { align: "right" });
    }

    return doc;
  }

  downloadPdfBtn.addEventListener("click", () => {
    if (!(window.jspdf && window.jspdf.jsPDF)) {
      alert("No se pudo cargar el generador de PDF. Revisa tu conexión a internet y recarga la página.");
      return;
    }

    const data = recalculate();
    const info = {
      studentName: pdfClean($("studentName").value),
      careerOrGrade: pdfClean($("careerOrGrade").value),
      periodOrCut: pdfClean($("periodOrCut").value),
      subject: pdfClean($("subjectName").value),
      dateText: new Date().toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" })
    };

    const safeSubject = info.subject.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
    const filename = `NotaPonderada-${safeSubject || "reporte"}.pdf`;

    const originalHtml = downloadPdfBtn.innerHTML;
    downloadPdfBtn.disabled = true;
    downloadPdfBtn.innerHTML = `${icon("download")}Generando PDF…`;

    // Pequeña pausa para que el navegador pinte el estado "Generando…"
    setTimeout(() => {
      try {
        buildPdf(data, info).save(filename);
      } catch (err) {
        console.error(err);
        alert("No se pudo generar el PDF. Intenta de nuevo.");
      } finally {
        downloadPdfBtn.disabled = false;
        downloadPdfBtn.innerHTML = originalHtml;
      }
    }, 40);
  });

  /* ───────── Inicio ───────── */
  applyTheme(document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
  loadCuts(defaultCuts);
})();