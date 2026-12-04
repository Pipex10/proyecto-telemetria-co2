// core.js - Motor de Teoría de la Información y Codificación de Canal (M0-M4)
// Compatible con Node.js y navegador (ventana global o module.exports)

const DEFAULT_SEED = 202601;

// Generador pseudoaleatorio determinista (Mulberry32) para reproducibilidad total
function createRng(seed = DEFAULT_SEED) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Umbrales de CO2 (ppm) en el laboratorio:
// 00 -> normal (< 800 ppm)
// 01 -> elevado (800 - 1200 ppm)
// 10 -> critico (> 1200 ppm)
// 11 -> reservado
function clasificarCO2(ppm) {
  if (ppm < 800) return { code: "00", label: "normal" };
  if (ppm <= 1200) return { code: "01", label: "elevado" };
  return { code: "10", label: "critico" };
}

// Cuantiza valor ppm (0..2000 ppm) a 6 bits (0..63)
function cuantizar6Bits(ppm) {
  const clamped = Math.max(0, Math.min(2000, ppm));
  const val = Math.round((clamped / 2000) * 63);
  return {
    valorInt: val,
    bits6: val.toString(2).padStart(6, "0")
  };
}

// Construye trama base de 16 bits (MSB primero):
// [2 bits estado X][4 bits emisor][6 bits valor cuantizado][4 bits secuencia]
function construirTrama16Bits({ estadoCode, sensorId, valor6Bits, seq }) {
  const sBits = (sensorId & 0b1111).toString(2).padStart(4, "0");
  const qBits = valor6Bits.padStart(6, "0").slice(-6);
  const seqBits = (seq & 0b1111).toString(2).padStart(4, "0");
  return `${estadoCode}${sBits}${qBits}${seqBits}`;
}

function parsearTrama16Bits(trama16) {
  const estadoCode = trama16.slice(0, 2);
  const estadoMap = { "00": "normal", "01": "elevado", "10": "critico", "11": "reservado" };
  return {
    trama16,
    estadoCode,
    estadoLabel: estadoMap[estadoCode] || "desconocido",
    sensorId: parseInt(trama16.slice(2, 6), 2),
    valorCuantizado: parseInt(trama16.slice(6, 12), 2),
    secuencia: parseInt(trama16.slice(12, 16), 2)
  };
}

// Genera dataset emparejado (X, Y) con al menos 200 registros (por defecto 240)
function generarDataset(n = 240, seed = DEFAULT_SEED) {
  const rng = createRng(seed);
  const registros = [];

  for (let i = 0; i < n; i++) {
    const u = rng();
    let ppm;
    if (u < 0.52) {
      ppm = Math.round(450 + rng() * 340);
    } else if (u < 0.82) {
      ppm = Math.round(805 + rng() * 390);
    } else {
      ppm = Math.round(1210 + rng() * 640);
    }

    const estado = clasificarCO2(ppm);
    const cuant = cuantizar6Bits(ppm);
    const sensorId = i % 4;
    const seq = i % 16;

    const rAlarm = rng();
    let alarmaY = 0;
    if (estado.label === "normal") {
      alarmaY = rAlarm < 0.05 ? 1 : 0;
    } else if (estado.label === "elevado") {
      alarmaY = rAlarm < 0.25 ? 1 : 0;
    } else {
      alarmaY = rAlarm < 0.92 ? 1 : 0;
    }

    const trama16 = construirTrama16Bits({
      estadoCode: estado.code,
      sensorId,
      valor6Bits: cuant.bits6,
      seq
    });

    registros.push({
      idx: i + 1,
      seq,
      sensorId,
      ppm,
      estadoX: estado.label,
      estadoCode: estado.code,
      alarmaY,
      alarmaLabel: alarmaY === 1 ? "alarma" : "sin_alarma",
      valorCuantizado: cuant.valorInt,
      trama16
    });
  }

  return registros;
}

function hTerm(p) {
  if (!p || p <= 0) return 0;
  return -p * Math.log2(p);
}

function calcularMetricasInformacion(registros) {
  const X_STATES = ["normal", "elevado", "critico"];
  const Y_STATES = [0, 1];
  const total = registros.length;

  const jointCount = {};
  const countX = { normal: 0, elevado: 0, critico: 0 };
  const countY = { 0: 0, 1: 0 };

  for (const x of X_STATES) {
    jointCount[x] = { 0: 0, 1: 0 };
  }

  for (const r of registros) {
    if (jointCount[r.estadoX] && (r.alarmaY === 0 || r.alarmaY === 1)) {
      jointCount[r.estadoX][r.alarmaY] += 1;
      countX[r.estadoX] += 1;
      countY[r.alarmaY] += 1;
    }
  }

  const pX = {};
  const pY = {};
  const pXY = {};
  const pXGivenY = {};
  const pYGivenX = {};

  for (const x of X_STATES) {
    pX[x] = countX[x] / total;
    pXY[x] = {};
    pYGivenX[x] = {};
    for (const y of Y_STATES) {
      pXY[x][y] = jointCount[x][y] / total;
      pYGivenX[x][y] = countX[x] > 0 ? jointCount[x][y] / countX[x] : 0;
    }
  }

  for (const y of Y_STATES) {
    pY[y] = countY[y] / total;
    pXGivenY[y] = {};
    for (const x of X_STATES) {
      pXGivenY[y][x] = countY[y] > 0 ? jointCount[x][y] / countY[y] : 0;
    }
  }

  const hx = X_STATES.reduce((acc, x) => acc + hTerm(pX[x]), 0);
  const hy = Y_STATES.reduce((acc, y) => acc + hTerm(pY[y]), 0);

  let hxy = 0;
  for (const x of X_STATES) {
    for (const y of Y_STATES) {
      hxy += hTerm(pXY[x][y]);
    }
  }

  let hyGivenX = 0;
  for (const x of X_STATES) {
    let hxCond = 0;
    for (const y of Y_STATES) {
      hxCond += hTerm(pYGivenX[x][y]);
    }
    hyGivenX += pX[x] * hxCond;
  }

  let hxGivenY = 0;
  for (const y of Y_STATES) {
    let hyCond = 0;
    for (const x of X_STATES) {
      hyCond += hTerm(pXGivenY[y][x]);
    }
    hxGivenY += pY[y] * hyCond;
  }

  const miXY = hx - hxGivenY;
  const miYX = hy - hyGivenX;

  return {
    total,
    X_STATES,
    Y_STATES,
    counts: { jointCount, countX, countY },
    probs: { pX, pY, pXY, pXGivenY, pYGivenX },
    entropies: {
      hx,
      hy,
      hxy,
      hxGivenY,
      hyGivenX,
      totalChainViaX: hx + hyGivenX,
      totalChainViaY: hy + hxGivenY,
      mutualInformation: miXY,
      mutualInformationCheck: miYX
    }
  };
}

function paridadParBit(bitsStr) {
  const ones = bitsStr.split("").filter((b) => b === "1").length;
  return ones % 2 === 0 ? "0" : "1";
}

function codificarM1(trama16) {
  const b1 = trama16.slice(0, 8);
  const b2 = trama16.slice(8, 16);
  const p1 = paridadParBit(b1);
  const p2 = paridadParBit(b2);
  return `${b1}${p1}${b2}${p2}`;
}

function decodificarM1(trama18) {
  const b1 = trama18.slice(0, 8);
  const p1Rec = trama18[8];
  const b2 = trama18.slice(9, 17);
  const p2Rec = trama18[17];

  const errByte1 = paridadParBit(b1) !== p1Rec;
  const errByte2 = paridadParBit(b2) !== p2Rec;

  return {
    trama16: `${b1}${b2}`,
    errorDetectado: errByte1 || errByte2,
    errorCorregido: false,
    detalle: { errByte1, errByte2 }
  };
}

const CRC8_POLY = "100000111";

function divisionModulo2(dividendStr, divisorStr, recordTrace = false) {
  const k = divisorStr.length;
  const bits = dividendStr.split("").map((b) => (b === "1" ? 1 : 0));
  const poly = divisorStr.split("").map((b) => (b === "1" ? 1 : 0));
  const steps = [];

  const nSteps = bits.length - k + 1;
  for (let i = 0; i < nSteps; i++) {
    const lead = bits[i];
    if (lead === 1) {
      for (let j = 0; j < k; j++) {
        bits[i + j] ^= poly[j];
      }
    }
    if (recordTrace && i < 6) {
      steps.push({
        paso: i + 1,
        pos: i,
        bitLider: lead,
        estadoParcial: bits.join("")
      });
    }
  }

  const remainder = bits.slice(-(k - 1)).join("");
  return { remainder, steps };
}

function codificarM2(trama16, recordTrace = false) {
  const augmented = `${trama16}${"0".repeat(8)}`;
  const { remainder, steps } = divisionModulo2(augmented, CRC8_POLY, recordTrace);
  return {
    trama24: `${trama16}${remainder}`,
    crc8: remainder,
    traza: steps
  };
}

function decodificarM2(trama24) {
  const data16 = trama24.slice(0, 16);
  const crcRec = trama24.slice(16, 24);
  const { remainder } = divisionModulo2(`${data16}${crcRec}`, CRC8_POLY, false);
  const errorDetectado = remainder !== "00000000";

  return {
    trama16: data16,
    residuo: remainder,
    errorDetectado,
    errorCorregido: false
  };
}

function codificarBloqueHamming74(d4Str) {
  const [d1, d2, d3, d4] = d4Str.split("").map(Number);
  const p1 = (d1 ^ d2 ^ d4) & 1;
  const p2 = (d1 ^ d3 ^ d4) & 1;
  const p4 = (d2 ^ d3 ^ d4) & 1;
  return `${p1}${p2}${d1}${p4}${d2}${d3}${d4}`;
}

function decodificarBloqueHamming74(b7Str) {
  const bits = b7Str.split("").map(Number);
  const p1 = bits[0], p2 = bits[1], d1 = bits[2], p4 = bits[3], d2 = bits[4], d3 = bits[5], d4 = bits[6];

  const s1 = (p1 ^ d1 ^ d2 ^ d4) & 1;
  const s2 = (p2 ^ d1 ^ d3 ^ d4) & 1;
  const s4 = (p4 ^ d2 ^ d3 ^ d4) & 1;

  const syndromeBin = `${s4}${s2}${s1}`;
  const errPos = parseInt(syndromeBin, 2);

  let errorCorregido = false;
  if (errPos >= 1 && errPos <= 7) {
    bits[errPos - 1] ^= 1;
    errorCorregido = true;
  }

  const datos4 = `${bits[2]}${bits[4]}${bits[5]}${bits[6]}`;
  return {
    bloqueCorregido7: bits.join(""),
    datos4,
    sindrome: syndromeBin,
    errorPos: errPos,
    errorCorregido
  };
}

function codificarM3(trama16) {
  const bloques = [];
  for (let i = 0; i < 16; i += 4) {
    bloques.push(codificarBloqueHamming74(trama16.slice(i, i + 4)));
  }
  return {
    trama28: bloques.join(""),
    bloques7: bloques
  };
}

function decodificarM3(trama28) {
  const detallesBloques = [];
  let trama16 = "";
  let algunCorregido = false;

  for (let i = 0; i < 28; i += 7) {
    const res = decodificarBloqueHamming74(trama28.slice(i, i + 7));
    detallesBloques.push(res);
    trama16 += res.datos4;
    if (res.errorCorregido) algunCorregido = true;
  }

  return {
    trama16,
    errorDetectado: algunCorregido,
    errorCorregido: algunCorregido,
    bloques: detallesBloques
  };
}

function codificarM4(trama16) {
  const { trama24, crc8 } = codificarM2(trama16, false);
  const bloques7 = [];
  for (let i = 0; i < 24; i += 4) {
    bloques7.push(codificarBloqueHamming74(trama24.slice(i, i + 4)));
  }
  return {
    trama42: bloques7.join(""),
    trama24Intermedia: trama24,
    crc8,
    bloques7
  };
}

function decodificarM4(trama42) {
  let recuperados24 = "";
  let correccionesHamming = 0;
  const bloques = [];

  for (let i = 0; i < 42; i += 7) {
    const res = decodificarBloqueHamming74(trama42.slice(i, i + 7));
    bloques.push(res);
    recuperados24 += res.datos4;
    if (res.errorCorregido) correccionesHamming += 1;
  }

  const crcCheck = decodificarM2(recuperados24);

  return {
    trama16: crcCheck.trama16,
    recuperados24,
    residuoCrc: crcCheck.residuo,
    errorDetectadoPorCrc: crcCheck.errorDetectado,
    correccionesHamming,
    errorCorregido: correccionesHamming > 0 && !crcCheck.errorDetectado
  };
}

function inyectarErrores(bitsStr, positions) {
  const arr = bitsStr.split("");
  const applied = [];
  for (const pos of positions) {
    if (pos >= 0 && pos < arr.length) {
      arr[pos] = arr[pos] === "1" ? "0" : "1";
      applied.push(pos);
    }
  }
  return {
    bitsAlterados: arr.join(""),
    posicionesAlteradas: applied
  };
}

function resumenModalidades() {
  const defs = [
    { id: "M0", nombre: "Sin protección", n: 16 },
    { id: "M1", nombre: "Paridad par por byte", n: 18 },
    { id: "M2", nombre: "CRC-8 (x^8+x^2+x+1)", n: 24 },
    { id: "M3", nombre: "Hamming (7,4) por cuarteto", n: 28 },
    { id: "M4", nombre: "CRC-8 + Hamming (7,4)", n: 42 }
  ];
  const k = 16;
  return defs.map((m) => ({
    ...m,
    k,
    redundancia: m.n - k,
    tasaEfectiva: +(k / m.n).toFixed(4),
    sobrecargaPct: +(((m.n - k) / k) * 100).toFixed(2)
  }));
}

function ejecutarExperimentoLotes(registros, seed = DEFAULT_SEED) {
  const rng = createRng(seed + 999);
  const escenarios = [
    { id: "aislado", nombre: "Error aislado (1 bit)" },
    { id: "doble", nombre: "Error doble (2 bits)" },
    { id: "rafaga", nombre: "Ráfaga (4 bits contiguos)" }
  ];

  const modalidades = ["M0", "M1", "M2", "M3", "M4"];
  const stats = {};

  for (const esc of escenarios) {
    stats[esc.id] = {};
    for (const mod of modalidades) {
      stats[esc.id][mod] = {
        total: registros.length,
        detectados: 0,
        noDetectados: 0,
        recuperacionExacta: 0,
        correccionesHamming: 0
      };
    }
  }

  function generarPosiciones(len, tipo) {
    if (tipo === "aislado") {
      if (rng() < 0.6) return [Math.floor(rng() * Math.min(4, len))];
      return [Math.floor(rng() * len)];
    }
    if (tipo === "doble") {
      const p1 = Math.floor(rng() * len);
      let p2 = Math.floor(rng() * len);
      if (p2 === p1) p2 = (p1 + 1) % len;
      return [p1, p2];
    }
    const start = Math.floor(rng() * Math.max(1, len - 3));
    return [start, start + 1, start + 2, start + 3].filter((p) => p < len);
  }

  for (const reg of registros) {
    const t16 = reg.trama16;
    const m1Enc = codificarM1(t16);
    const m2Enc = codificarM2(t16, false).trama24;
    const m3Enc = codificarM3(t16).trama28;
    const m4Enc = codificarM4(t16).trama42;

    for (const esc of escenarios) {
      const p0 = generarPosiciones(16, esc.id);
      const r0 = inyectarErrores(t16, p0).bitsAlterados;
      stats[esc.id].M0.noDetectados += 1;
      if (r0 === t16) stats[esc.id].M0.recuperacionExacta += 1;

      const p1 = generarPosiciones(18, esc.id);
      const r1Alt = inyectarErrores(m1Enc, p1).bitsAlterados;
      const d1 = decodificarM1(r1Alt);
      if (d1.errorDetectado) stats[esc.id].M1.detectados += 1;
      else stats[esc.id].M1.noDetectados += 1;
      if (d1.trama16 === t16) stats[esc.id].M1.recuperacionExacta += 1;

      const p2 = generarPosiciones(24, esc.id);
      const r2Alt = inyectarErrores(m2Enc, p2).bitsAlterados;
      const d2 = decodificarM2(r2Alt);
      if (d2.errorDetectado) stats[esc.id].M2.detectados += 1;
      else stats[esc.id].M2.noDetectados += 1;
      if (d2.trama16 === t16) stats[esc.id].M2.recuperacionExacta += 1;

      const p3 = generarPosiciones(28, esc.id);
      const r3Alt = inyectarErrores(m3Enc, p3).bitsAlterados;
      const d3 = decodificarM3(r3Alt);
      if (d3.errorDetectado) stats[esc.id].M3.detectados += 1;
      else stats[esc.id].M3.noDetectados += 1;
      stats[esc.id].M3.correccionesHamming += d3.bloques.filter((b) => b.errorCorregido).length;
      if (d3.trama16 === t16) stats[esc.id].M3.recuperacionExacta += 1;

      const p4 = generarPosiciones(42, esc.id);
      const r4Alt = inyectarErrores(m4Enc, p4).bitsAlterados;
      const d4 = decodificarM4(r4Alt);
      if (d4.errorDetectadoPorCrc || d4.correccionesHamming > 0) stats[esc.id].M4.detectados += 1;
      else stats[esc.id].M4.noDetectados += 1;
      stats[esc.id].M4.correccionesHamming += d4.correccionesHamming;
      if (d4.trama16 === t16) stats[esc.id].M4.recuperacionExacta += 1;
    }
  }

  return { escenarios, modalidades, stats };
}

const api = {
  DEFAULT_SEED,
  createRng,
  clasificarCO2,
  cuantizar6Bits,
  construirTrama16Bits,
  parsearTrama16Bits,
  generarDataset,
  calcularMetricasInformacion,
  codificarM1,
  decodificarM1,
  codificarM2,
  decodificarM2,
  codificarBloqueHamming74,
  decodificarBloqueHamming74,
  codificarM3,
  decodificarM3,
  codificarM4,
  decodificarM4,
  inyectarErrores,
  resumenModalidades,
  ejecutarExperimentoLotes
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = api;
} else if (typeof window !== "undefined") {
  window.InfoTheoryCore = api;
}