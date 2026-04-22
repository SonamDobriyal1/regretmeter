/* ═══════════════════════════════════════════════════════════════════
   Regret Meter – popup.js
   Handles profile setup, price retrieval from content script,
   regret score calculation, and animated UI rendering.
   ═══════════════════════════════════════════════════════════════════ */

// ── DOM refs ─────────────────────────────────────────────────────────
const screenSetup    = document.getElementById('screen-setup');
const screenAnalysis = document.getElementById('screen-analysis');
const profileForm    = document.getElementById('profile-form');

const priceBanner   = document.getElementById('price-banner');
const detectedPrice = document.getElementById('detected-price');
const noPriceBanner = document.getElementById('no-price-banner');
const manualInput   = document.getElementById('manual-price');
const manualBtn     = document.getElementById('use-manual-price');
const editBtn       = document.getElementById('edit-profile');
const resetBtn      = document.getElementById('reset-analysis');

const gaugeFill     = document.getElementById('gauge-fill');
const gaugeNeedle   = document.getElementById('gauge-needle');
const gaugeScore    = document.getElementById('gauge-score');
const verdictEl     = document.getElementById('verdict');
const tipBox        = document.getElementById('tip-box');
const tipText       = document.getElementById('tip-text');

// Gauge arc total length for a half-circle of radius 80
const GAUGE_ARC_LENGTH = Math.PI * 80; // ≈ 251.3

// ── Utility: show/hide screens ────────────────────────────────────────
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ── Utility: color class for a 0–100 score ────────────────────────────
function scoreColor(score) {
  if (score < 30) return 'green';
  if (score < 55) return 'yellow';
  if (score < 75) return 'orange';
  return 'red';
}

// ── Utility: bar colour class ─────────────────────────────────────────
function barClass(pct) {
  if (pct < 30) return 'bar-green';
  if (pct < 55) return 'bar-yellow';
  if (pct < 75) return 'bar-orange';
  return 'bar-red';
}

// ── Utility: clamp ────────────────────────────────────────────────────
function clamp(val, min, max) { return Math.max(min, Math.min(max, val)); }

// ══════════════════════════════════════════════════════════════════════
//  REGRET ALGORITHM
//  Returns an object with overall score (0-100) and sub-scores.
// ══════════════════════════════════════════════════════════════════════
function calcRegretScore({ age, income, regretCost, price }) {
  // 1. Affordability ratio: price as % of monthly income
  const affordPct  = price / income;           // e.g. 0.15 = 15%
  let affordScore;
  if      (affordPct < 0.01) affordScore = 5;
  else if (affordPct < 0.05) affordScore = 15;
  else if (affordPct < 0.10) affordScore = 30;
  else if (affordPct < 0.20) affordScore = 50;
  else if (affordPct < 0.35) affordScore = 68;
  else if (affordPct < 0.50) affordScore = 82;
  else                       affordScore = 95;
  affordScore = clamp(affordScore, 0, 100);

  // 2. Historical spend pattern: past regret cost vs income
  const pastRatio = regretCost / income;
  let patternScore;
  if      (pastRatio < 0.05) patternScore = 10;
  else if (pastRatio < 0.15) patternScore = 30;
  else if (pastRatio < 0.30) patternScore = 55;
  else if (pastRatio < 0.50) patternScore = 75;
  else                       patternScore = 90;

  // Extra: if current purchase is similar ratio to the past regret, amplify
  const similarity = Math.abs(affordPct - pastRatio) / Math.max(affordPct, pastRatio, 0.001);
  if (similarity < 0.25) patternScore = clamp(patternScore + 15, 0, 100);

  // 3. Age factor
  let ageScore;
  const ageNum = parseInt(age, 10);
  if      (ageNum < 20) ageScore = 72;
  else if (ageNum < 25) ageScore = 58;
  else if (ageNum < 35) ageScore = 40;
  else if (ageNum < 50) ageScore = 28;
  else                  ageScore = 18;

  // 4. Absolute price level
  let absScore;
  if      (price < 500)   absScore = 8;
  else if (price < 2000)  absScore = 22;
  else if (price < 10000) absScore = 42;
  else if (price < 30000) absScore = 62;
  else if (price < 75000) absScore = 78;
  else                    absScore = 92;

  // Weighted total
  const overall = clamp(
    Math.round(
      affordScore  * 0.40 +
      patternScore * 0.30 +
      ageScore     * 0.15 +
      absScore     * 0.15
    ),
    0, 100
  );

  return { overall, affordScore, patternScore, ageScore, absScore };
}

// ── Generate human-readable verdict ───────────────────────────────────
function getVerdict(score) {
  if (score < 20) return { text: '✅ Safe Buy',            color: 'green'  };
  if (score < 40) return { text: '👍 Probably Fine',       color: 'green'  };
  if (score < 55) return { text: '🤔 Think Twice',         color: 'yellow' };
  if (score < 70) return { text: '⚠️ Risky Purchase',      color: 'orange' };
  if (score < 85) return { text: '🚨 Likely Regret',       color: 'orange' };
  return              { text: '❌ Skip It!',               color: 'red'    };
}

// ── Generate tip text ─────────────────────────────────────────────────
function getTip({ score, affordPct, patternScore, age, price, income }) {
  const monthsToSave = Math.ceil(price / income);

  if (score < 30) {
    return `This purchase is well within your budget (${(affordPct * 100).toFixed(1)}% of monthly income). You're unlikely to regret it!`;
  }
  if (score < 55) {
    return `This is a moderate spend. Try the 72-hour rule — wait 3 days before buying. If you still want it, go ahead.`;
  }
  if (score < 70) {
    return `This purchase mirrors your past spending patterns that led to regret. Consider if it solves a real problem or just an impulse.`;
  }
  if (score < 85) {
    return `At ${(affordPct * 100).toFixed(0)}% of your monthly income, this is a significant purchase. Save for ${monthsToSave} month${monthsToSave > 1 ? 's' : ''} before committing.`;
  }
  return `High regret risk! This would cost you ${(affordPct * 100).toFixed(0)}% of your monthly income. Your past purchase history suggests you may regret this. Consider alternatives.`;
}

// ══════════════════════════════════════════════════════════════════════
//  GAUGE ANIMATION
// ══════════════════════════════════════════════════════════════════════
function animateGauge(score) {
  const color = scoreColor(score);
  const strokeColors = {
    green:  '#22c55e',
    yellow: '#eab308',
    orange: '#f97316',
    red:    '#ef4444',
  };

  // Arc: dasharray fills proportionally from 0 to GAUGE_ARC_LENGTH
  const filled = (score / 100) * GAUGE_ARC_LENGTH;
  gaugeFill.style.strokeDasharray = `${filled} ${GAUGE_ARC_LENGTH}`;
  gaugeFill.style.stroke = strokeColors[color];

  // Needle: rotates from -90° (left, 0%) to +90° (right, 100%)
  //         around the arc centre (100, 100 in SVG coords)
  const angle = -90 + (score / 100) * 180;
  gaugeNeedle.style.transform = `rotate(${angle}deg)`;

  // Score number
  gaugeScore.textContent = score;
  gaugeScore.style.fill = strokeColors[color];

  // Verdict
  const verdict = getVerdict(score);
  verdictEl.textContent = verdict.text;
  verdictEl.className = `verdict color-${verdict.color}`;
}

// ══════════════════════════════════════════════════════════════════════
//  RENDER FULL ANALYSIS
// ══════════════════════════════════════════════════════════════════════
function renderAnalysis(profile, price) {
  const { age, income, regretCost } = profile;
  const scores = calcRegretScore({ age, income, regretCost, price });
  const { overall, affordScore, patternScore, ageScore, absScore } = scores;
  const affordPct = price / income;

  animateGauge(overall);

  // Breakdown bars
  setBar('affordability', affordScore);
  setBar('pattern',       patternScore);
  setBar('age',           ageScore);
  setBar('absolute',      absScore);

  // Tip
  const tipMsg = getTip({ score: overall, affordPct, patternScore, age, price, income });
  tipText.textContent = tipMsg;
  tipBox.classList.remove('hidden');
}

function setBar(key, score) {
  const bar = document.getElementById(`bar-${key}`);
  const val = document.getElementById(`val-${key}`);
  const color = barClass(score);

  bar.style.width = `${score}%`;
  bar.className = `bcard-bar ${color}`;

  const labels = {
    affordability: score < 30 ? 'Affordable'   : score < 60 ? 'Stretching'  : 'Unaffordable',
    pattern:       score < 30 ? 'Disciplined'  : score < 60 ? 'Mixed'       : 'Impulsive',
    age:           score < 30 ? 'Low risk'     : score < 60 ? 'Moderate'    : 'High risk',
    absolute:      score < 30 ? 'Budget item'  : score < 60 ? 'Mid-range'   : 'Expensive',
  };
  val.textContent = labels[key] || `${score}/100`;
  val.className = `bcard-value color-${scoreColor(score)}`;
}

// ══════════════════════════════════════════════════════════════════════
//  PROFILE FORM – Save / Load
// ══════════════════════════════════════════════════════════════════════
function loadProfile(cb) {
  chrome.storage.local.get(['rmProfile'], res => cb(res.rmProfile || null));
}

function saveProfile(profile, cb) {
  chrome.storage.local.set({ rmProfile: profile }, cb);
}

function populateForm(profile) {
  if (!profile) return;
  document.getElementById('age').value         = profile.age         || '';
  document.getElementById('income').value      = profile.income      || '';
  document.getElementById('regret-item').value = profile.regretItem  || '';
  document.getElementById('regret-cost').value = profile.regretCost  || '';
}

// ── Form validation ───────────────────────────────────────────────────
function validateForm() {
  const fields = ['age', 'income', 'regret-item', 'regret-cost'];
  let valid = true;
  fields.forEach(id => {
    const el = document.getElementById(id);
    el.classList.remove('error');
    if (!el.value.trim()) {
      el.classList.add('error');
      el.classList.add('shake');
      el.addEventListener('animationend', () => el.classList.remove('shake'), { once: true });
      valid = false;
    }
  });
  return valid;
}

// ══════════════════════════════════════════════════════════════════════
//  PRICE DETECTION via content script
// ══════════════════════════════════════════════════════════════════════
function detectPrice(cb) {
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    const tab = tabs[0];
    if (!tab || !tab.id) return cb(null);

    // Ask the content script for the price it found
    chrome.tabs.sendMessage(tab.id, { action: 'GET_PRICE' }, response => {
      if (chrome.runtime.lastError) return cb(null);
      cb(response?.price ?? null);
    });
  });
}

// ── Show analysis screen with price ──────────────────────────────────
function showAnalysis(profile, price) {
  showScreen('screen-analysis');

  if (price && price > 0) {
    detectedPrice.textContent = formatCurrency(price);
    priceBanner.classList.remove('hidden');
    noPriceBanner.classList.add('hidden');
    renderAnalysis(profile, price);
  } else {
    priceBanner.classList.add('hidden');
    noPriceBanner.classList.remove('hidden');
    // Reset gauge
    animateGauge(0);
    tipBox.classList.add('hidden');
    verdictEl.textContent = '—';
  }
}

function formatCurrency(n) {
  return n >= 1000
    ? `₹${n.toLocaleString('en-IN')}`
    : `$${n.toLocaleString('en-US')}`;
}

// ══════════════════════════════════════════════════════════════════════
//  EVENT HANDLERS
// ══════════════════════════════════════════════════════════════════════

// ── Profile form submit ───────────────────────────────────────────────
profileForm.addEventListener('submit', e => {
  e.preventDefault();
  if (!validateForm()) return;

  const profile = {
    age:        parseInt(document.getElementById('age').value, 10),
    income:     parseFloat(document.getElementById('income').value),
    regretItem: document.getElementById('regret-item').value.trim(),
    regretCost: parseFloat(document.getElementById('regret-cost').value),
  };

  saveProfile(profile, () => {
    detectPrice(price => showAnalysis(profile, price));
  });
});

// ── Edit profile button ───────────────────────────────────────────────
editBtn.addEventListener('click', () => {
  loadProfile(profile => {
    populateForm(profile);
    showScreen('screen-setup');
  });
});

// ── Manual price entry ────────────────────────────────────────────────
manualBtn.addEventListener('click', () => {
  const val = parseFloat(manualInput.value);
  if (!val || val <= 0) {
    manualInput.classList.add('error', 'shake');
    manualInput.addEventListener('animationend', () => manualInput.classList.remove('shake'), { once: true });
    return;
  }
  loadProfile(profile => {
    if (!profile) return;
    detectedPrice.textContent = formatCurrency(val);
    priceBanner.classList.remove('hidden');
    noPriceBanner.classList.add('hidden');
    renderAnalysis(profile, val);
  });
});

// ── Reset / analyse another ───────────────────────────────────────────
resetBtn.addEventListener('click', () => {
  loadProfile(profile => {
    if (!profile) { showScreen('screen-setup'); return; }
    detectPrice(price => showAnalysis(profile, price));
  });
});

// ══════════════════════════════════════════════════════════════════════
//  INIT – run on popup open
// ══════════════════════════════════════════════════════════════════════
loadProfile(profile => {
  if (!profile) {
    showScreen('screen-setup');
    return;
  }
  detectPrice(price => showAnalysis(profile, price));
});
