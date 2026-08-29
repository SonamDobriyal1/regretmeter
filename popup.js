/* ═══════════════════════════════════════════════════════════════════
   Regret Meter – popup.js
   Handles profile setup, price/rating/category retrieval from the
   content script, regret score calculation, and UI rendering.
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
const inrConversionNotice = document.getElementById('inr-conversion-notice');
const inrConversionText   = document.getElementById('inr-conversion-text');
const inrConversionDetail = document.getElementById('inr-conversion-detail');

const gaugeFill  = document.getElementById('gauge-fill');
const gaugeNeedle = document.getElementById('gauge-needle');
const gaugeScore  = document.getElementById('gauge-score');
const verdictEl   = document.getElementById('verdict');
const tipBox      = document.getElementById('tip-box');
const tipText     = document.getElementById('tip-text');

// Gauge arc total length for a half-circle of radius 80
const GAUGE_ARC_LENGTH = Math.PI * 80; // ≈ 251.3
const INR_PER_USD = 95;
const INR_TO_USD = 1 / INR_PER_USD;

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

// ── Utility: render filled/empty stars ───────────────────────────────
function renderStars(rating) {
  const full  = Math.floor(rating);
  const half  = (rating - full) >= 0.5 ? 1 : 0;
  const empty = 5 - full - half;
  return '★'.repeat(full) + (half ? '½' : '') + '☆'.repeat(empty);
}

// ══════════════════════════════════════════════════════════════════════
//  REGRET ALGORITHM
//  Returns overall score (0-100) + all sub-scores.
//  Rating (0-5) is now a factor: higher rating → lower regret risk.
// ══════════════════════════════════════════════════════════════════════
function calcRegretScore({ age, income, regretCost, price, rating, regretItem, category }) {
  // 1. Affordability ratio
  const affordPct = price / income;
  let affordScore;
  if      (affordPct < 0.01) affordScore = 5;
  else if (affordPct < 0.05) affordScore = 15;
  else if (affordPct < 0.10) affordScore = 30;
  else if (affordPct < 0.20) affordScore = 50;
  else if (affordPct < 0.35) affordScore = 68;
  else if (affordPct < 0.50) affordScore = 82;
  else                       affordScore = 95;
  affordScore = clamp(affordScore, 0, 100);

  // 2. Historical spend pattern
  const pastRatio = regretCost / income;
  let patternScore;
  if      (pastRatio < 0.05) patternScore = 10;
  else if (pastRatio < 0.15) patternScore = 30;
  else if (pastRatio < 0.30) patternScore = 55;
  else if (pastRatio < 0.50) patternScore = 75;
  else                       patternScore = 90;

  // Boost if current price ratio mirrors the past regret ratio
  const priceRatioSimilarity = Math.abs(affordPct - pastRatio) / Math.max(affordPct, pastRatio, 0.001);
  if (priceRatioSimilarity < 0.25) patternScore = clamp(patternScore + 15, 0, 100);

  // Boost if the regretted item's keywords overlap with the current product's category
  // (you may be repeating the same type of mistake)
  let categoryMatchBoost = false;
  if (regretItem && category) {
    const itemTokens = regretItem.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 2);
    const catTokens  = category.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 2);
    const overlap    = itemTokens.some(w => catTokens.some(c => c.includes(w) || w.includes(c)));
    if (overlap) {
      patternScore     = clamp(patternScore + 18, 0, 100);
      categoryMatchBoost = true;
    }
  }

  // 3. Age factor
  let ageScore;
  const ageNum = parseInt(age, 10);
  if      (ageNum < 20) ageScore = 72;
  else if (ageNum < 25) ageScore = 58;
  else if (ageNum < 35) ageScore = 40;
  else if (ageNum < 50) ageScore = 28;
  else                  ageScore = 18;

  // 4. Absolute price level (USD thresholds)
  let absScore;
  if      (price < 15)    absScore = 8;
  else if (price < 50)    absScore = 22;
  else if (price < 150)   absScore = 42;
  else if (price < 400)   absScore = 62;
  else if (price < 1000)  absScore = 78;
  else                    absScore = 92;

  // 5. Review / rating score (lower score = better product = less regret)
  //    Neutral (50) when no data is available.
  let reviewScore = 50;
  if (rating !== null && rating !== undefined) {
    if      (rating >= 4.5) reviewScore = 8;
    else if (rating >= 4.0) reviewScore = 22;
    else if (rating >= 3.5) reviewScore = 48;
    else if (rating >= 3.0) reviewScore = 68;
    else if (rating >= 2.0) reviewScore = 82;
    else                    reviewScore = 92;
  }

  // Weighted total (weights sum to 1.0)
  const overall = clamp(
    Math.round(
      affordScore  * 0.36 +
      patternScore * 0.27 +
      ageScore     * 0.13 +
      absScore     * 0.12 +
      reviewScore  * 0.12
    ),
    0, 100
  );

  return { overall, affordScore, patternScore, ageScore, absScore, reviewScore, categoryMatchBoost };
}

// ── Generate human-readable verdict ───────────────────────────────────
function getVerdict(score) {
  if (score < 20) return { text: 'Safe Buy',       color: 'green'  };
  if (score < 40) return { text: 'Probably Fine',  color: 'green'  };
  if (score < 55) return { text: 'Think Twice',    color: 'yellow' };
  if (score < 70) return { text: 'Risky Purchase', color: 'orange' };
  if (score < 85) return { text: 'Likely Regret',  color: 'orange' };
  return              { text: 'Skip It',           color: 'red'    };
}

// ── Generate tip text ─────────────────────────────────────────────────
function getTip({ score, affordPct, patternScore, age, price, income, rating, regretItem, categoryMatchBoost }) {
  const monthsToSave = Math.ceil(price / income);
  const priceStr     = formatCurrency(price);
  const ratingNote   = (rating && rating >= 4.0) ? ` (well-reviewed at ${rating.toFixed(1)}★)` : '';
  const repeatNote   = (categoryMatchBoost && regretItem)
    ? ` You previously regretted buying "${regretItem}" — this looks like a similar purchase.`
    : '';

  if (score < 30) {
    return `This purchase is well within your budget (${(affordPct * 100).toFixed(1)}% of monthly income)${ratingNote}. You're unlikely to regret it!`;
  }
  if (score < 55) {
    return `This is a moderate spend${ratingNote}. Try the 72-hour rule — wait 3 days before buying. If you still want it, go ahead.${repeatNote}`;
  }
  if (score < 70) {
    return `This purchase mirrors your past spending patterns that led to regret.${repeatNote} Consider if it solves a real problem or just an impulse.`;
  }
  if (score < 85) {
    return `At ${(affordPct * 100).toFixed(0)}% of your monthly income, ${priceStr} is a significant purchase.${repeatNote} Save for ${monthsToSave} month${monthsToSave > 1 ? 's' : ''} before committing.`;
  }
  return `High regret risk!${repeatNote} ${priceStr} would cost you ${(affordPct * 100).toFixed(0)}% of your monthly income. Your past purchase history suggests you may regret this. Consider alternatives.`;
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

  const filled = (score / 100) * GAUGE_ARC_LENGTH;
  gaugeFill.style.strokeDasharray = `${filled} ${GAUGE_ARC_LENGTH}`;
  gaugeFill.style.stroke = strokeColors[color];

  const angle = -90 + (score / 100) * 180;
  gaugeNeedle.style.transform = `rotate(${angle}deg)`;

  gaugeScore.textContent = score;
  gaugeScore.style.fill  = strokeColors[color];

  const verdict = getVerdict(score);
  verdictEl.textContent = verdict.text;
  verdictEl.className   = `verdict color-${verdict.color}`;
}

// ══════════════════════════════════════════════════════════════════════
//  RENDER FULL ANALYSIS
// ══════════════════════════════════════════════════════════════════════
function renderAnalysis(profile, price, rating, reviewCount, category) {
  const { age, income, regretCost, regretItem } = profile;
  const scores = calcRegretScore({ age, income, regretCost, price, rating, regretItem, category });
  const { overall, affordScore, patternScore, ageScore, absScore, reviewScore, categoryMatchBoost } = scores;
  const affordPct = price / income;

  animateGauge(overall);

  setBar('affordability', affordScore);
  setBar('pattern',       patternScore);
  setBar('age',           ageScore);
  setBar('absolute',      absScore);
  setReviewBar(reviewScore, rating, reviewCount);

  const tipMsg = getTip({ score: overall, affordPct, patternScore, age, price, income, rating, regretItem, categoryMatchBoost });
  tipText.textContent = tipMsg;
  tipBox.classList.remove('hidden');
}

function setBar(key, score) {
  const bar = document.getElementById(`bar-${key}`);
  const val = document.getElementById(`val-${key}`);

  bar.style.width  = `${score}%`;
  bar.className    = `bcard-bar ${barClass(score)}`;

  const labels = {
    affordability: score < 30 ? 'Affordable'  : score < 60 ? 'Stretching'  : 'Unaffordable',
    pattern:       score < 30 ? 'Disciplined' : score < 60 ? 'Mixed'       : 'Impulsive',
    age:           score < 30 ? 'Low risk'    : score < 60 ? 'Moderate'    : 'High risk',
    absolute:      score < 30 ? 'Budget item' : score < 60 ? 'Mid-range'   : 'Expensive',
  };
  val.textContent  = labels[key] || `${score}/100`;
  val.className    = `bcard-value color-${scoreColor(score)}`;
}

function setReviewBar(score, rating, reviewCount) {
  const bar      = document.getElementById('bar-reviews');
  const val      = document.getElementById('val-reviews');
  const starsEl  = document.getElementById('review-stars');
  const countEl  = document.getElementById('review-count');

  if (rating === null || rating === undefined) {
    bar.style.width = '0%';
    bar.className   = 'bcard-bar bar-neutral';
    starsEl.textContent = '—';
    countEl.textContent = '';
    val.textContent     = 'No rating data';
    val.className       = 'bcard-value color-yellow';
    return;
  }

  const ratingPct = clamp((rating / 5) * 100, 0, 100);
  bar.style.width = `${ratingPct}%`;
  bar.className   = `bcard-bar ${barClass(score)}`;

  starsEl.textContent = renderStars(rating);
  countEl.textContent = reviewCount ? `${reviewCount.toLocaleString()} ratings` : '';

  const sentiment = score < 30 ? 'Excellent' : score < 55 ? 'Good' : score < 75 ? 'Mixed' : 'Poor';
  val.textContent = `${rating.toFixed(1)} / 5 — ${sentiment}`;
  val.className   = `bcard-value color-${scoreColor(score)}`;
}

// ══════════════════════════════════════════════════════════════════════
//  CATEGORY TRACKING
// ══════════════════════════════════════════════════════════════════════
function saveCategory(category) {
  if (!category || typeof category !== 'string') return;
  const clean = category.trim();
  if (clean.length < 2 || clean.length > 60) return;

  chrome.storage.local.get(['rmCategories'], res => {
    const cats = res.rmCategories || {};
    cats[clean] = (cats[clean] || 0) + 1;
    chrome.storage.local.set({ rmCategories: cats });
  });
}

function renderTopCategories() {
  chrome.storage.local.get(['rmCategories'], res => {
    const cats    = res.rmCategories || {};
    const entries = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const section = document.getElementById('categories-section');
    const list    = document.getElementById('category-list');
    if (!section || !list) return;

    if (entries.length === 0) {
      section.classList.add('hidden');
      return;
    }

    list.innerHTML = entries
      .map(([cat, count]) =>
        `<span class="category-tag" title="${count} visit${count !== 1 ? 's' : ''}">${cat}</span>`
      )
      .join('');
    section.classList.remove('hidden');
  });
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
  document.getElementById('age').value         = profile.age        || '';
  document.getElementById('income').value      = profile.income     || '';
  document.getElementById('regret-item').value = profile.regretItem || '';
  document.getElementById('regret-cost').value = profile.regretCost || '';
}

// ── Form validation ───────────────────────────────────────────────────
function validateForm() {
  const fields = ['age', 'income', 'regret-item', 'regret-cost'];
  let valid = true;
  fields.forEach(id => {
    const el = document.getElementById(id);
    el.classList.remove('error');
    if (!el.value.trim()) {
      el.classList.add('error', 'shake');
      el.addEventListener('animationend', () => el.classList.remove('shake'), { once: true });
      valid = false;
    }
  });
  return valid;
}

// ══════════════════════════════════════════════════════════════════════
//  PRODUCT INFO DETECTION via content script
//  Returns { price, rating, reviewCount, category }
// ══════════════════════════════════════════════════════════════════════
function detectProductInfo(cb) {
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    const tab = tabs[0];
    const empty = { price: null, rawPrice: null, currency: null, rating: null, reviewCount: null, category: null };
    if (!tab || !tab.id) return cb(empty);

    chrome.tabs.sendMessage(tab.id, { action: 'GET_PRICE' }, response => {
      if (chrome.runtime.lastError) return cb(empty);
      const rawPrice = response?.price ?? null;
      const currency = response?.currency ?? null;
      const usdPrice = normalizePriceToUsd(rawPrice, currency);
      cb({
        price:       usdPrice,
        rawPrice,
        currency,
        rating:      response?.rating      ?? null,
        reviewCount: response?.reviewCount ?? null,
        category:    response?.category    ?? null,
      });
    });
  });
}

function showInrConversionNotice(rawPrice, usdPrice) {
  inrConversionText.textContent = `Price detected in INR. We convert INR to USD (~₹${INR_PER_USD} = $1) before calculating your regret score.`;
  inrConversionDetail.textContent = ` (${formatInr(rawPrice)} → ${formatCurrency(usdPrice)})`;
  inrConversionNotice.classList.remove('hidden');
}

function hideInrConversionNotice() {
  inrConversionNotice.classList.add('hidden');
  inrConversionText.textContent = '';
  inrConversionDetail.textContent = '';
}

// ── Show analysis screen ──────────────────────────────────────────────
function showAnalysis(profile, info) {
  const { price, rawPrice, currency, rating, reviewCount, category } = info;
  showScreen('screen-analysis');

  if (category) saveCategory(category);
  renderTopCategories();

  if (price && price > 0) {
    detectedPrice.textContent = formatCurrency(price);
    priceBanner.classList.remove('hidden');
    noPriceBanner.classList.add('hidden');
    if (currency === 'INR' && rawPrice) {
      showInrConversionNotice(rawPrice, price);
    } else {
      hideInrConversionNotice();
    }
    renderAnalysis(profile, price, rating, reviewCount, category);
  } else {
    priceBanner.classList.add('hidden');
    noPriceBanner.classList.remove('hidden');
    hideInrConversionNotice();
    animateGauge(0);
    setReviewBar(50, null, null);
    tipBox.classList.add('hidden');
    verdictEl.textContent = '—';
    verdictEl.className   = 'verdict';
  }
}

function normalizePriceToUsd(price, currency) {
  if (!price || price <= 0) return null;
  if (currency === 'INR') return Math.round(price * INR_TO_USD * 100) / 100;
  return price;
}

function formatCurrency(n) {
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function formatInr(n) {
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

// ══════════════════════════════════════════════════════════════════════
//  EVENT HANDLERS
// ══════════════════════════════════════════════════════════════════════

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
    detectProductInfo(info => showAnalysis(profile, info));
  });
});

editBtn.addEventListener('click', () => {
  loadProfile(profile => {
    populateForm(profile);
    showScreen('screen-setup');
  });
});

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
    hideInrConversionNotice();
    renderAnalysis(profile, val, null, null, null);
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
  detectProductInfo(info => showAnalysis(profile, info));
});
