/**
 * Morocco Net Salary & International Mobility Benchmark Engine
 * Implements standard Moroccan payroll parameters:
 * - CNSS: 4.48% capped at 6,000 MAD/month (max 268.80 MAD)
 * - AMO: 2.26% uncapped
 * - Professional expenses deduction: 35% (<= 6,500 MAD/mo) or 25% (> 6,500 MAD/mo), capped at 2,916.67 MAD/mo
 * - Progressive Moroccan IR scale (2025/2026 Finance Law thresholds)
 * - Family dependent tax credit: 41.67 MAD/month per dependent (up to 6)
 */

export function calculateMoroccoPayroll({ grossMonthly, dependents = 0, mode = 'private' }) {
  const gross = Math.max(0, Number(grossMonthly) || 0);
  const deps = Math.min(6, Math.max(0, Math.floor(Number(dependents) || 0)));

  let cnss = 0;
  let amo = 0;

  if (mode === 'public') {
    // Public sector CMR pension (~14% employee) + CNOPS (~2.5%)
    cnss = gross * 0.14;
    amo = Math.min(gross * 0.025, 400);
  } else {
    cnss = Math.min(gross, 6000) * 0.0448;
    amo = gross * 0.0226;
  }

  const profExpenseRate = gross <= 6500 ? 0.35 : 0.25;
  const profExpense = Math.min(gross * profExpenseRate, 35000 / 12);

  const taxableNet = Math.max(0, gross - cnss - amo - profExpense);

  // Monthly progressive IR scale (2025/2026 Morocco Finance Law)
  let rawIr = 0;
  if (taxableNet <= 3333.33) {
    rawIr = 0;
  } else if (taxableNet <= 5000) {
    rawIr = taxableNet * 0.1 - 333.33;
  } else if (taxableNet <= 6666.67) {
    rawIr = taxableNet * 0.2 - 833.33;
  } else if (taxableNet <= 8333.33) {
    rawIr = taxableNet * 0.3 - 1500;
  } else if (taxableNet <= 15000) {
    rawIr = taxableNet * 0.34 - 1833.33;
  } else {
    rawIr = taxableNet * 0.37 - 2283.33;
  }

  const dependentCredit = deps * (500 / 12);
  const ir = Math.max(0, rawIr - dependentCredit);

  const netMonthly = Math.max(0, gross - cnss - amo - ir);
  const netAnnual = netMonthly * 12;
  const retentionRate = gross > 0 ? (netMonthly / gross) * 100 : 0;

  // Indicative cross-border purchasing-power equivalents (Europe & Canada)
  const eurMonthlyEquiv = Math.round((gross / 10.8) * 2.15);
  const cadAnnualEquiv = Math.round((gross * 12 / 7.3) * 2.35);

  return {
    gross,
    cnss,
    amo,
    ir,
    netMonthly,
    netAnnual,
    retentionRate,
    eurMonthlyEquiv,
    cadAnnualEquiv,
  };
}
