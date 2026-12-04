// app.js - Controlador de interfaz web para el prototipo de telemetría IoT
const core = window.InfoTheoryCore;

let state = {
  seed: core.DEFAULT_SEED,
  n: 240,
  registros: [],
  metricas: null,
  experimento: null
};

function fmt(num, dec = 4) {
  return Number(num).toFixed(dec);
}

function descargarArchivo(nombre, contenido, mimeType) {
  const blob = new Blob([contenido], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

function exportarCSV() {
  const headers = [
    "idx", "seq", "sensorId", "ppm", "estadoX", "estadoCode",
    "alarmaY", "alarmaLabel", "valorCuantizado", "trama16",
    "trama18_M1", "trama24_M2", "crc8", "trama28_M3", "trama42_M4"
  ];
  const rows = state.registros.map((r) => {
    const m1 = core.codificarM1(r.trama16);
    const m2 = core.codificarM2(r.trama16, false);
    const m3 = core.codificarM3(r.trama16);
    const m4 = core.codificarM4(r.trama16);
    return [
      r.idx, r.seq, r.sensorId, r.ppm, r.estadoX, r.estadoCode,
      r.alarmaY, r.alarmaLabel, r.valorCuantizado, r.trama16,
      m1, m2.trama24, m2.crc8, m3.trama28, m4.trama42
    ].join(",");
  });
  descargarArchivo(
    `telemetria_co2_seed_${state.seed}.csv`,
    [headers.join(","), ...rows].join("\n"),
    "text/csv;charset=utf-8;"
  );
}

function exportarJSON() {
  const payload = {
    parametros: {
      variable: "CO2 (ppm)",
      umbrales: { normal: "< 800 ppm", elevado: "800 - 1200 ppm", critico: "> 1200 ppm" },
      semilla: state.seed,
      totalRegistros: state.n,
      polinomioCRC8: "x^8 + x^2 + x + 1 (100000111)",
      ordenHamming74: "(P1, P2, D1, P4, D2, D3, D4)"
    },
    metricas: state.metricas,
    modalidades: core.resumenModalidades(),
    experimentoLotes: state.experimento,
    registros: state.registros
  };
  descargarArchivo(
    `evidencias_telemetria_seed_${state.seed}.json`,
    JSON.stringify(payload, null, 2),
    "application/json"
  );
}

function renderKpis() {
  const e = state.metricas.entropies;
  const items = [
    { label: "Entropía H(X)", val: `${fmt(e.hx)} bits` },
    { label: "Entropía H(Y)", val: `${fmt(e.hy)} bits` },
    { label: "Conjunta H(X,Y)", val: `${fmt(e.hxy)} bits` },
    { label: "Condicionada H(X|Y)", val: `${fmt(e.hxGivenY)} bits` },
    { label: "Condicionada H(Y|X)", val: `${fmt(e.hyGivenX)} bits` },
    { label: "Info. Mutua I(X;Y)", val: `${fmt(e.mutualInformation)} bits` }
  ];

  document.getElementById("kpiBox").innerHTML = items
    .map((it) => `<div class="kpi"><div class="label">${it.label}</div><div class="val">${it.val}</div></div>`)
    .join("");

  document.getElementById("chainCheck").textContent =
    `Verificación Ley de Entropías Totales: H(X,Y)=${fmt(e.hxy, 6)} | H(X)+H(Y|X)=${fmt(e.totalChainViaX, 6)} | H(Y)+H(X|Y)=${fmt(e.totalChainViaY, 6)}`;
}

function renderJointTable() {
  const { jointCount, countX, countY } = state.metricas.counts;
  const { pXY, pX, pY } = state.metricas.probs;
  const n = state.metricas.total;

  let html = `<table><thead><tr>
    <th>Estado X</th><th>Sin alarma (Y=0)</th><th>Alarma (Y=1)</th><th>Total X / P(X)</th>
  </tr></thead><tbody>`;

  for (const x of ["normal", "elevado", "critico"]) {
    html += `<tr>
      <td><strong>${x}</strong></td>
      <td>${jointCount[x][0]} <span style="color:var(--muted)">(${fmt(pXY[x][0], 3)})</span></td>
      <td>${jointCount[x][1]} <span style="color:var(--muted)">(${fmt(pXY[x][1], 3)})</span></td>
      <td>${countX[x]} <span style="color:var(--muted)">(${fmt(pX[x], 3)})</span></td>
    </tr>`;
  }

  html += `<tr>
    <td><strong>Total Y / P(Y)</strong></td>
    <td>${countY[0]} <span style="color:var(--muted)">(${fmt(pY[0], 3)})</span></td>
    <td>${countY[1]} <span style="color:var(--muted)">(${fmt(pY[1], 3)})</span></td>
    <td><strong>${n} (1.000)</strong></td>
  </tr></tbody></table>`;

  document.getElementById("jointTableBox").innerHTML = html;
}

function renderModalitiesTable() {
  const mods = core.resumenModalidades();
  let html = `<table><thead><tr>
    <th>Mod.</th><th>Mecanismo</th><th>n (bits)</th><th>Redund.</th><th>Tasa R</th><th>Sobrecarga</th>
  </tr></thead><tbody>`;

  for (const m of mods) {
    html += `<tr>
      <td><strong>${m.id}</strong></td>
      <td>${m.nombre}</td>
      <td>${m.n}</td>
      <td>${m.redundancia}</td>
      <td>${fmt(m.tasaEfectiva, 3)}</td>
      <td>${fmt(m.sobrecargaPct, 1)}%</td>
    </tr>`;
  }

  html += `</tbody></table>`;
  document.getElementById("modalitiesTableBox").innerHTML = html;
}

function obtenerPosicionesError() {
  const preset = document.getElementById("errorPreset").value;
  const baseMap = {
    none: [],
    single_x: [0],
    single_mid: [7],
    double: [0, 1],
    burst: [0, 1, 2, 3]
  };
  const pos = [...(baseMap[preset] || [])];
  const extraRaw = document.getElementById("customPos").value.trim();
  if (extraRaw) {
    for (const tok of extraRaw.split(",")) {
      const val = parseInt(tok.trim(), 10);
      if (!Number.isNaN(val) && val >= 0 && !pos.includes(val)) {
        pos.push(val);
      }
    }
  }
  return pos;
}

function renderFrameLab() {
  const idx = parseInt(document.getElementById("registroSelect").value, 10) || 0;
  const reg = state.registros[idx] || state.registros[0];
  const errPos = obtenerPosicionesError();

  // M0
  const m0Alt = core.inyectarErrores(reg.trama16, errPos).bitsAlterados;
  const m0Parsed = core.parsearTrama16Bits(m0Alt);

  // M1
  const m1Enc = core.codificarM1(reg.trama16);
  const m1Alt = core.inyectarErrores(m1Enc, errPos).bitsAlterados;
  const m1Dec = core.decodificarM1(m1Alt);

  // M2 (CRC-8)
  const m2Enc = core.codificarM2(reg.trama16, true);
  const m2Alt = core.inyectarErrores(m2Enc.trama24, errPos).bitsAlterados;
  const m2Dec = core.decodificarM2(m2Alt);

  // M3 (Hamming 7,4)
  const m3Enc = core.codificarM3(reg.trama16);
  const m3Alt = core.inyectarErrores(m3Enc.trama28, errPos).bitsAlterados;
  const m3Dec = core.decodificarM3(m3Alt);

  // M4 (CRC-8 + Hamming 7,4)
  const m4Enc = core.codificarM4(reg.trama16);
  const m4Alt = core.inyectarErrores(m4Enc.trama42, errPos).bitsAlterados;
  const m4Dec = core.decodificarM4(m4Alt);

  const sindromes = m3Dec.bloques.map((b, i) => `B${i + 1}:${b.sindrome}(pos=${b.errorPos})`).join(" | ");

  document.getElementById("frameLabBox").innerHTML = `
    <p class="mono">
      <strong>Trama original (16b):</strong> ${reg.trama16}
      [X=${reg.estadoCode} (${reg.estadoX}), ID=${reg.sensorId}, Val6b=${reg.valorCuantizado}, Seq=${reg.secuencia}, Y=${reg.alarmaY}]
      · <strong>Bits alterados:</strong> [${errPos.length ? errPos.join(", ") : "ninguno"}]
    </p>
    <table>
      <thead>
        <tr>
          <th>Modalidad</th>
          <th>Trama tras canal</th>
          <th>Estado / Diagnóstico</th>
          <th>Trama 16b recuperada</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>M0</strong> (16b)</td>
          <td class="mono">${m0Alt}</td>
          <td><span class="badge warn">Sin detección</span> (estado leído: ${m0Parsed.estadoLabel})</td>
          <td class="mono">${m0Alt}</td>
        </tr>
        <tr>
          <td><strong>M1</strong> (18b)</td>
          <td class="mono">${m1Alt}</td>
          <td>${m1Dec.errorDetectado ? `<span class="badge bad">Error detectado</span> (B1:${m1Dec.detalle.errByte1}, B2:${m1Dec.detalle.errByte2})` : `<span class="badge ok">Sin error</span>`}</td>
          <td class="mono">${m1Dec.trama16}</td>
        </tr>
        <tr>
          <td><strong>M2 CRC-8</strong> (24b)</td>
          <td class="mono">${m2Alt}</td>
          <td>${m2Dec.errorDetectado ? `<span class="badge bad">CRC ≠ 0</span> (residuo: ${m2Dec.residuo})` : `<span class="badge ok">CRC válido</span> (residuo: ${m2Dec.residuo})`}</td>
          <td class="mono">${m2Dec.trama16}</td>
        </tr>
        <tr>
          <td><strong>M3 Hamming</strong> (28b)</td>
          <td class="mono">${m3Alt}</td>
          <td>${m3Dec.errorCorregido ? `<span class="badge ok">Corregido</span> (${sindromes})` : `<span class="badge ok">Sin síndrome</span> (${sindromes})`}</td>
          <td class="mono">${m3Dec.trama16} ${m3Dec.trama16 === reg.trama16 ? `<span class="badge ok">Exacta</span>` : `<span class="badge bad">Difiere (múltiple)</span>`}</td>
        </tr>
        <tr>
          <td><strong>M4 CRC+Ham</strong> (42b)</td>
          <td class="mono">${m4Alt}</td>
          <td>Hamming corr.: <strong>${m4Dec.correccionesHamming}</strong> · CRC tras dec.: ${m4Dec.errorDetectadoPorCrc ? `<span class="badge bad">Error detectado (${m4Dec.residuoCrc})</span>` : `<span class="badge ok">OK (${m4Dec.residuoCrc})</span>`}</td>
          <td class="mono">${m4Dec.trama16}</td>
        </tr>
      </tbody>
    </table>
    <pre class="mono">CRC-8 (g(x)=100000111) sobre trama original -> CRC8=${m2Enc.crc8}, Trama24=${m2Enc.trama24}
Primeros pasos división módulo 2: ${m2Enc.traza.map((s) => `#${s.paso}(lead=${s.bitLider})`).join(" -> ")}</pre>
  `;
}

function renderBatchExperiment() {
  const escSelect = document.getElementById("escenarioSelect");
  const batchTable = document.getElementById("batchTableBox");
  const batchChart = document.getElementById("batchChartBox");
  if (!escSelect || !batchTable || !batchChart || !state.experimento) return;

  const escId = escSelect.value;
  const escStats = state.experimento.stats[escId];
  const mods = ["M0", "M1", "M2", "M3", "M4"];

  let rowsHtml = "";
  const chartBars = [];

  for (const m of mods) {
    const s = escStats[m];
    const pctRec = (s.recuperacionExacta / s.total) * 100;
    const pctDet = (s.detectados / s.total) * 100;
    chartBars.push({ mod: m, pctRec, pctDet });

    rowsHtml += `<tr>
      <td><strong>${m}</strong></td>
      <td>${s.detectados} (${fmt(pctDet, 1)}%)</td>
      <td>${s.noDetectados}</td>
      <td><strong>${s.recuperacionExacta} (${fmt(pctRec, 1)}%)</strong></td>
      <td>${s.correccionesHamming}</td>
    </tr>`;
  }

  batchTable.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Mod.</th>
          <th>Detecciones / Respuesta</th>
          <th>Sin detección</th>
          <th>Trama 16b exacta</th>
          <th>Bloques corr. (Ham.)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;

  const svgBars = chartBars.map((b, idx) => {
    const x = 45 + idx * 82;
    const hRec = Math.round((b.pctRec / 100) * 130);
    const hDet = Math.round((b.pctDet / 100) * 130);
    return `
      <g transform="translate(${x}, 20)">
        <rect x="0" y="${130 - hDet}" width="24" height="${hDet}" fill="#38bdf8" rx="3" />
        <rect x="28" y="${130 - hRec}" width="24" height="${hRec}" fill="#22c55e" rx="3" />
        <text x="26" y="148" fill="#cbd5e1" font-size="11" text-anchor="middle">${b.mod}</text>
        <text x="26" y="162" fill="#94a3b8" font-size="10" text-anchor="middle">${fmt(b.pctRec, 0)}% rec.</text>
      </g>
    `;
  }).join("");

  batchChart.innerHTML = `
    <div style="background: var(--panel-2); border: 1px solid var(--border); border-radius: 8px; padding: 0.65rem;">
      <div style="font-size: 0.82rem; color: var(--muted); margin-bottom: 0.35rem;">
        Azul: % detección/respuesta · Verde: % recuperación exacta de 16 bits
      </div>
      <svg viewBox="0 0 465 175" width="100%" height="175" role="img" aria-label="Comparativa M0 a M4">
        <line x1="35" y1="150" x2="455" y2="150" stroke="#475569" stroke-width="1" />
        ${svgBars}
      </svg>
    </div>
  `;
}

function renderSampleTable() {
  const rows = state.registros.slice(0, 25).map((r) => `
    <tr>
      <td>${r.idx}</td>
      <td>${r.sensorId}</td>
      <td>${r.ppm}</td>
      <td>${r.estadoX} <span class="mono">(${r.estadoCode})</span></td>
      <td>${r.alarmaY === 1 ? `<span class="badge bad">alarma (1)</span>` : `<span class="badge ok">sin_alarma (0)</span>`}</td>
      <td class="mono">${r.trama16}</td>
    </tr>
  `).join("");

  document.getElementById("sampleTableBox").innerHTML = `
    <table>
      <thead>
        <tr><th>#</th><th>Sensor</th><th>CO₂ (ppm)</th><th>Estado X</th><th>Alarma Y</th><th>Trama 16 bits</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function llenarSelectorRegistros() {
  const sel = document.getElementById("registroSelect");
  sel.innerHTML = state.registros
    .slice(0, 50)
    .map((r, i) => `<option value="${i}">#${r.idx} · ${r.estadoX} (${r.ppm} ppm) · Y=${r.alarmaY}</option>`)
    .join("");
}

function ejecutarSimulacion() {
  state.seed = parseInt(document.getElementById("seedInput").value, 10) || core.DEFAULT_SEED;
  state.n = Math.max(200, parseInt(document.getElementById("countInput").value, 10) || 240);
  state.registros = core.generarDataset(state.n, state.seed);
  state.metricas = core.calcularMetricasInformacion(state.registros);
  state.experimento = core.ejecutarExperimentoLotes(state.registros, state.seed);

  llenarSelectorRegistros();
  renderKpis();
  renderJointTable();
  renderModalitiesTable();
  renderFrameLab();
  renderBatchExperiment();
  renderSampleTable();
}

document.getElementById("btnSimular").addEventListener("click", ejecutarSimulacion);
document.getElementById("btnCsv").addEventListener("click", exportarCSV);
document.getElementById("btnJson").addEventListener("click", exportarJSON);
document.getElementById("registroSelect").addEventListener("change", renderFrameLab);
document.getElementById("errorPreset").addEventListener("change", renderFrameLab);
document.getElementById("customPos").addEventListener("input", renderFrameLab);

const escSel = document.getElementById("escenarioSelect");
if (escSel) {
  escSel.addEventListener("change", renderBatchExperiment);
}

ejecutarSimulacion();