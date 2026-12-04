// test.js - Pruebas unitarias ejecutables con: node --test test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("./core.js");

test("Dataset reproducible con >= 200 registros y semilla fija", () => {
  const d1 = core.generarDataset(240, 202601);
  const d2 = core.generarDataset(240, 202601);
  assert.equal(d1.length, 240);
  assert.deepEqual(d1, d2);
});

test("Ley de entropias totales e informacion mutua consistentes", () => {
  const data = core.generarDataset(240, 202601);
  const m = core.calcularMetricasInformacion(data);
  const e = m.entropies;

  assert.ok(e.hx > 0);
  assert.ok(e.hy > 0);
  assert.ok(Math.abs(e.hxy - e.totalChainViaX) < 1e-12);
  assert.ok(Math.abs(e.hxy - e.totalChainViaY) < 1e-12);
  assert.ok(Math.abs(e.mutualInformation - e.mutualInformationCheck) < 1e-12);
  assert.ok(e.mutualInformation >= 0);
});

test("M1 paridad par detecta error simple en byte", () => {
  const t16 = "1000010101010011";
  const enc = core.codificarM1(t16);
  assert.equal(enc.length, 18);

  const ok = core.decodificarM1(enc);
  assert.equal(ok.errorDetectado, false);
  assert.equal(ok.trama16, t16);

  const alt = core.inyectarErrores(enc, [1]).bitsAlterados;
  const bad = core.decodificarM1(alt);
  assert.equal(bad.errorDetectado, true);
});

test("M2 CRC-8 detecta error aislado y no reporta falso error sin ruido", () => {
  const t16 = "0100101100110101";
  const enc = core.codificarM2(t16, true);
  assert.equal(enc.trama24.length, 24);
  assert.ok(enc.traza.length > 0);

  const ok = core.decodificarM2(enc.trama24);
  assert.equal(ok.errorDetectado, false);
  assert.equal(ok.residuo, "00000000");

  const alt = core.inyectarErrores(enc.trama24, [0]).bitsAlterados;
  const bad = core.decodificarM2(alt);
  assert.equal(bad.errorDetectado, true);
});

test("M3 Hamming (7,4) corrige 1 error por bloque y recupera trama original", () => {
  const t16 = "1001110010100011";
  const enc = core.codificarM3(t16);
  assert.equal(enc.trama28.length, 28);

  // Inyectar 1 error en el primer bloque de 7 bits (posición 2, 0-based)
  const alt = core.inyectarErrores(enc.trama28, [2]).bitsAlterados;
  const dec = core.decodificarM3(alt);
  assert.equal(dec.errorCorregido, true);
  assert.equal(dec.trama16, t16);
});

test("M4 CRC-8 + Hamming (7,4) tiene 42 bits y verifica CRC tras decodificar Hamming", () => {
  const t16 = "0000110101011001";
  const enc = core.codificarM4(t16);
  assert.equal(enc.trama42.length, 42);

  // 1 error aislado en bloque 1 -> Hamming lo corrige y CRC pasa limpio
  const alt1 = core.inyectarErrores(enc.trama42, [4]).bitsAlterados;
  const dec1 = core.decodificarM4(alt1);
  assert.equal(dec1.trama16, t16);
  assert.equal(dec1.errorDetectadoPorCrc, false);

  // Error múltiple (ráfaga de 4 bits) -> CRC detecta corrupción residual
  const altBurst = core.inyectarErrores(enc.trama42, [0, 1, 2, 3]).bitsAlterados;
  const decBurst = core.decodificarM4(altBurst);
  assert.equal(decBurst.errorDetectadoPorCrc, true);
});