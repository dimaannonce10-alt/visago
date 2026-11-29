import { initSharedShell } from './layout.js';
import { pt } from './pages-i18n.js';
import { t, formatCurrency, formatNumber } from './i18n.js';
import { calculateMoroccoPayroll } from './calculator.js';

let locale = 'ar';
let activeTab = 'salary';

const toolState = {
  salary: { grossMonthly: 12000, dependents: 0, mode: 'private' },
  severance: { salary: 10000, years: 4, months: 6 },
  overtime: { salary: 8000, dayWork: 10, nightWork: 4, dayRest: 6, nightRest: 0 },
  leave: { monthsWorked: 12, seniority: 5, salary: 9500, under18: false },
};

/**
 * Moroccan Labor Code Article 53 Severance Pay:
 * - Years 1–5: 96 hours/year
 * - Years 6–10: 144 hours/year
 * - Years 11–15: 192 hours/year
 * - Years 16+: 240 hours/year
 * Hourly rate = Monthly gross / 191 hours. Minimum tenure: 6 months.
 */
function calcSeverance({ salary, years, months }) {
  const totalYears = Math.max(0, Number(years) || 0) + Math.max(0, Number(months) || 0) / 12;
  const hourly = (Math.max(0, Number(salary) || 0)) / 191;
  if (totalYears < 0.5) {
    return { eligible: false, hours: 0, hourly, amount: 0 };
  }
  const y1 = Math.min(totalYears, 5);
  const y2 = Math.min(Math.max(totalYears - 5, 0), 5);
  const y3 = Math.min(Math.max(totalYears - 10, 0), 5);
  const y4 = Math.max(totalYears - 15, 0);
  const hours = y1 * 96 + y2 * 144 + y3 * 192 + y4 * 240;
  return { eligible: true, hours, hourly, amount: hours * hourly };
}

/**
 * Moroccan Labor Code Article 201 Overtime:
 * +25% daytime workday | +50% nighttime workday | +50% daytime rest/holiday | +100% nighttime rest/holiday
 */
function calcOvertime({ salary, dayWork, nightWork, dayRest, nightRest }) {
  const hourly = (Math.max(0, Number(salary) || 0)) / 191;
  const dW = Math.max(0, Number(dayWork) || 0);
  const nW = Math.max(0, Number(nightWork) || 0);
  const dR = Math.max(0, Number(dayRest) || 0);
  const nR = Math.max(0, Number(nightRest) || 0);
  const totalHours = dW + nW + dR + nR;
  const amount =
    dW * hourly * 1.25 +
    nW * hourly * 1.5 +
    dR * hourly * 1.5 +
    nR * hourly * 2.0;
  return { hourly, totalHours, amount };
}

/**
 * Moroccan Labor Code Article 231 Paid Leave:
 * 1.5 working days/month (or 2 days/month under 18) + 1.5 days per 5 years of seniority (capped at 30 days).
 */
function calcLeave({ monthsWorked, seniority, salary, under18 }) {
  const m = Math.min(12, Math.max(0, Number(monthsWorked) || 0));
  const baseDays = m * (under18 ? 2 : 1.5);
  const bonusDays = Math.floor(Math.max(0, Number(seniority) || 0) / 5) * 1.5;
  const totalDays = Math.min(30, baseDays + bonusDays);
  const cashValue = ((Math.max(0, Number(salary) || 0)) / 26) * totalDays;
  return { baseDays, bonusDays, totalDays, cashValue };
}

function switchTab(tabId) {
  activeTab = ['salary', 'severance', 'overtime', 'leave'].includes(tabId) ? tabId : 'salary';
  document.querySelectorAll('[data-tool-tab]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.toolTab === activeTab));
  });
  document.querySelectorAll('[data-tool-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.toolPanel !== activeTab;
  });
}

function renderAll() {
  document.querySelectorAll('[data-pt]').forEach((el) => {
    el.textContent = pt(locale, el.getAttribute('data-pt'));
  });
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(locale, el.getAttribute('data-i18n'));
  });

  // 1. Salary
  const sRes = calculateMoroccoPayroll(toolState.salary);
  document.getElementById('t-sal-net').textContent = formatCurrency(locale, sRes.netMonthly, 'MAD');
  document.getElementById('t-sal-annual').textContent = formatCurrency(locale, sRes.netAnnual, 'MAD');
  document.getElementById('t-sal-cnss').textContent = `-${formatCurrency(locale, sRes.cnss, 'MAD')}`;
  document.getElementById('t-sal-amo').textContent = `-${formatCurrency(locale, sRes.amo, 'MAD')}`;
  document.getElementById('t-sal-ir').textContent = `-${formatCurrency(locale, sRes.ir, 'MAD')}`;
  document.getElementById('t-sal-rate').textContent = `${formatNumber(locale, sRes.retentionRate, { maximumFractionDigits: 1 })}%`;
  document.getElementById('t-sal-eur').textContent = `🇪🇺 ~${formatCurrency(locale, sRes.eurMonthlyEquiv, 'EUR')}/mo`;
  document.getElementById('t-sal-cad').textContent = `🇨🇦 ~${formatCurrency(locale, sRes.cadAnnualEquiv, 'CAD')}/yr`;

  // 2. Severance
  const sev = calcSeverance(toolState.severance);
  document.getElementById('t-sev-amount').textContent = sev.eligible
    ? formatCurrency(locale, sev.amount, 'MAD')
    : pt(locale, 'tools.sev.ineligible');
  document.getElementById('t-sev-hours').textContent = `${formatNumber(locale, sev.hours, { maximumFractionDigits: 1 })} h`;
  document.getElementById('t-sev-hourly').textContent = formatCurrency(locale, sev.hourly, 'MAD', 2);

  // 3. Overtime
  const ot = calcOvertime(toolState.overtime);
  document.getElementById('t-ot-amount').textContent = formatCurrency(locale, ot.amount, 'MAD');
  document.getElementById('t-ot-hours').textContent = `${formatNumber(locale, ot.totalHours)} h`;
  document.getElementById('t-ot-hourly').textContent = formatCurrency(locale, ot.hourly, 'MAD', 2);

  // 4. Leave
  const lv = calcLeave(toolState.leave);
  document.getElementById('t-lv-days').textContent = `${formatNumber(locale, lv.totalDays, { maximumFractionDigits: 1 })} ${pt(locale, 'tools.lv.daysUnit')}`;
  document.getElementById('t-lv-bonus').textContent = `+${formatNumber(locale, lv.bonusDays, { maximumFractionDigits: 1 })} ${pt(locale, 'tools.lv.daysUnit')}`;
  document.getElementById('t-lv-cash').textContent = formatCurrency(locale, lv.cashValue, 'MAD');
}

function bind() {
  document.querySelectorAll('[data-tool-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.toolTab);
      window.history.replaceState({}, '', `#${btn.dataset.toolTab}`);
    });
  });

  // Salary inputs
  document.getElementById('in-sal-gross')?.addEventListener('input', (e) => {
    toolState.salary.grossMonthly = Number(e.target.value) || 0;
    renderAll();
  });
  document.getElementById('in-sal-deps')?.addEventListener('change', (e) => {
    toolState.salary.dependents = Number(e.target.value) || 0;
    renderAll();
  });
  document.getElementById('in-sal-mode')?.addEventListener('change', (e) => {
    toolState.salary.mode = e.target.value;
    renderAll();
  });

  // Severance inputs
  ['salary', 'years', 'months'].forEach((k) => {
    document.getElementById(`in-sev-${k}`)?.addEventListener('input', (e) => {
      toolState.severance[k] = Number(e.target.value) || 0;
      renderAll();
    });
  });

  // Overtime inputs
  ['salary', 'dayWork', 'nightWork', 'dayRest', 'nightRest'].forEach((k) => {
    document.getElementById(`in-ot-${k}`)?.addEventListener('input', (e) => {
      toolState.overtime[k] = Number(e.target.value) || 0;
      renderAll();
    });
  });

  // Leave inputs
  ['monthsWorked', 'seniority', 'salary'].forEach((k) => {
    document.getElementById(`in-lv-${k}`)?.addEventListener('input', (e) => {
      toolState.leave[k] = Number(e.target.value) || 0;
      renderAll();
    });
  });
  document.getElementById('in-lv-under18')?.addEventListener('change', (e) => {
    toolState.leave.under18 = e.target.checked;
    renderAll();
  });
}

bind();
switchTab(window.location.hash.replace('#', '') || 'salary');

initSharedShell({
  activePage: 'tools',
  pageTitleKey: 'tools.pageTitle',
  onLocaleChange: (loc) => {
    locale = loc;
    renderAll();
  },
});
