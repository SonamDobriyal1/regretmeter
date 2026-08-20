/* ═══════════════════════════════════════════════════════════════════
   Regret Meter – content.js
   Runs on every page. Detects the product price, star rating,
   review count, and category; responds to messages from the popup.
   ═══════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  // ── Cache so we only parse the DOM once per page load ────────────────
  let cachedPriceResult = undefined; // { price, currency } | { price: null, currency: null }
  let cachedRating   = undefined;  // undefined = not yet detected
  let cachedCount    = undefined;
  let cachedCategory = undefined;

  // ════════════════════════════════════════════════════════════════════
  //  PRICE – PLATFORM-SPECIFIC SELECTORS
  // ════════════════════════════════════════════════════════════════════
  const PLATFORM_RULES = [
    {
      host: /amazon\./i,
      selectors: [
        '.a-price .a-offscreen',
        '#priceblock_ourprice',
        '#priceblock_dealprice',
        '#price_inside_buybox',
        '.priceToPay .a-offscreen',
        '.apexPriceToPay .a-offscreen',
      ],
    },
    {
      host: /flipkart\.com/i,
      selectors: ['._30jeq3._16Jk6d', '._30jeq3', '[class*="dyC4hf"]'],
    },
    {
      host: /ebay\./i,
      selectors: ['.x-price-primary .ux-textspans', '#prcIsum', '#mm-saleDscPrc'],
    },
    {
      host: /walmart\.com/i,
      selectors: ['[itemprop="price"]', '[data-testid="price-wrap"] span', '.price-characteristic'],
    },
    { host: /myntra\.com/i,   selectors: ['.pdp-price strong', '.pdp-discounted-price'] },
    { host: /meesho\.com/i,   selectors: ['h4[class*="sc-"]'] },
    { host: /snapdeal\.com/i, selectors: ['#selling-price-id', '.payBlkBig'] },
    { host: /croma\.com/i,    selectors: ['.amount'] },
    { host: /nykaa\.com/i,    selectors: ['.post-card__content-price'] },
    { host: /ajio\.com/i,     selectors: ['.prod-sp'] },
  ];

  const GENERIC_SELECTORS = [
    '[itemprop="price"]', '[data-price]', '.price', '#price',
    '.product-price', '.offer-price', '.sale-price', '.current-price',
    '.final-price', '.price__current', '.woocommerce-Price-amount',
    '[class*="priceValue"]', '[class*="price-now"]', '[class*="selling-price"]',
  ];

  // ════════════════════════════════════════════════════════════════════
  //  RATING – PLATFORM-SPECIFIC SELECTORS
  // ════════════════════════════════════════════════════════════════════
  const PLATFORM_RATING_RULES = [
    {
      host: /amazon\./i,
      ratingSelectors: [
        '#acrPopover .a-icon-alt',
        '[data-hook="average-star-rating"] .a-icon-alt',
        '#averageCustomerReviews .a-icon-alt',
        'span[data-hook="rating-out-of-text"]',
      ],
      countSelectors: [
        '#acrCustomerReviewText',
        '[data-hook="total-review-count"]',
      ],
    },
    {
      host: /flipkart\.com/i,
      ratingSelectors: ['._3LWZlK', 'div[class*="XQDdHH"]', 'div[class*="ipqd2A"]'],
      countSelectors:  ['._2_R_DZ span', 'span[class*="Wphh3N"]'],
    },
    {
      host: /ebay\./i,
      ratingSelectors: ['[class*="reviews-star"] [class*="rating"]', '.ebay-review-start-rating'],
      countSelectors:  ['[class*="review-item-count"]'],
    },
    {
      host: /walmart\.com/i,
      ratingSelectors: ['[itemprop="ratingValue"]', '[class*="stars-reviews-count"]'],
      countSelectors:  ['[itemprop="reviewCount"]'],
    },
    {
      host: /myntra\.com/i,
      ratingSelectors: ['.index-overallRating div'],
      countSelectors:  ['.index-ratingsCount'],
    },
    {
      host: /ajio\.com/i,
      ratingSelectors: ['.prod-ratingsContainer .prod-ratings'],
      countSelectors:  ['.prod-reviewsCount'],
    },
    {
      host: /croma\.com/i,
      ratingSelectors: ['[class*="rating-value"]'],
      countSelectors:  ['[class*="review-count"]'],
    },
  ];

  const GENERIC_RATING_SELECTORS = [
    '[itemprop="ratingValue"]', '[data-rating]',
    '.star-rating', '.rating-value', '.product-rating',
    '.review-score', '.average-rating', '.rating-number',
  ];

  const GENERIC_COUNT_SELECTORS = [
    '[itemprop="reviewCount"]', '[itemprop="ratingCount"]',
    '.review-count', '.rating-count', '.reviews-count',
  ];

  // ════════════════════════════════════════════════════════════════════
  //  PRICE PARSING
  // ════════════════════════════════════════════════════════════════════
  const RUPEE_MARKERS = /₹|\u20B9|(?:Rs\.?\s*)|INR\s*/gi;
  const PRICE_PATTERNS = [
    /(?:₹|\u20B9|Rs\.?\s*|INR\s*)\s*[\d,]+(?:\.\d{1,2})?/gi,
    /[\d,]+(?:\.\d{1,2})?\s*(?:₹|\u20B9|Rs\.?)/gi,
    /[$€£¥]\s*[\d,]+(?:\.\d{1,2})?/gi,
  ];

  function parsePriceText(text) {
    if (!text) return null;
    const cleaned = String(text)
      .replace(RUPEE_MARKERS, '')
      .replace(/[$€£¥₩₽＄]|USD\s*|EUR\s*|GBP\s*/gi, '')
      .replace(/,/g, '')
      .replace(/\s+/g, '')
      .trim();
    const match = cleaned.match(/\d+(\.\d+)?/);
    if (!match) return null;
    const val = parseFloat(match[0]);
    return isNaN(val) || val <= 0 ? null : val;
  }

  function detectCurrencyFromText(text) {
    if (!text) return null;
    if (/₹|\u20B9|(?:Rs\.?\s)|INR/i.test(text)) return 'INR';
    if (/\$|USD/i.test(text)) return 'USD';
    if (/€|EUR/i.test(text)) return 'EUR';
    if (/£|GBP/i.test(text)) return 'GBP';
    return null;
  }

  function guessCurrencyFromHost() {
    const host = window.location.hostname;
    if (/amazon\.in|flipkart|myntra|snapdeal|meesho|ajio|croma|nykaa|paytm|jiomart|bigbasket|tatacliq/i.test(host)) {
      return 'INR';
    }
    return 'USD';
  }

  function priceResult(price, rawText) {
    if (!price || price <= 1) return null;
    return {
      price,
      currency: detectCurrencyFromText(rawText) || guessCurrencyFromHost(),
    };
  }

  function extractPriceFromElement(el) {
    if (!el) return null;
    const sources = [
      el.getAttribute('content'),
      el.getAttribute('data-price'),
      el.getAttribute('aria-label'),
      el.textContent,
    ].filter(Boolean);

    for (const raw of sources) {
      const price = parsePriceText(raw);
      const result = priceResult(price, raw);
      if (result) return result;
    }
    return null;
  }

  function trySelectors(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;
        const result = extractPriceFromElement(el);
        if (result) return result;
      } catch (_) {}
    }
    return null;
  }

  function tryJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        const entries = Array.isArray(data) ? data : [data];
        for (const entry of entries) {
          const schema = entry['@type'];
          if (!schema) continue;
          const types = Array.isArray(schema) ? schema : [schema];
          if (types.some(t => /product|offer/i.test(t))) {
            const offers = entry.offers;
            const offer = Array.isArray(offers) ? offers[0] : offers;
            const rawPrice = offer?.price ?? entry.price;
            if (rawPrice == null) continue;
            const price = parseFloat(rawPrice);
            const currency = offer?.priceCurrency || entry.priceCurrency || guessCurrencyFromHost();
            const result = priceResult(price, `${currency} ${rawPrice}`);
            if (result) return result;
          }
        }
      } catch (_) {}
    }
    return null;
  }

  function tryMetaTags() {
    const selectors = [
      'meta[property="product:price:amount"]',
      'meta[name="twitter:data1"]',
      'meta[property="og:price:amount"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const raw = el.getAttribute('content') || '';
        const price = parsePriceText(raw);
        const result = priceResult(price, raw);
        if (result) return result;
      }
    }
    return null;
  }

  function tryTextScan() {
    const hits = [];
    const candidates = document.querySelectorAll(
      'span, div, p, strong, b, h1, h2, h3, [class*="price"], [class*="Price"], .a-offscreen, [itemprop="price"]'
    );

    for (const el of candidates) {
      const text = (el.textContent || '').trim();
      if (!text || text.length > 80) continue;

      for (const re of PRICE_PATTERNS) {
        re.lastIndex = 0;
        const matches = text.match(re);
        if (!matches) continue;
        for (const m of matches) {
          const price = parsePriceText(m);
          const result = priceResult(price, m);
          if (result) hits.push(result);
        }
      }

      // Plain number on Indian shopping sites (no symbol in element)
      if (/[\d,]{3,}/.test(text) && guessCurrencyFromHost() === 'INR') {
        const price = parsePriceText(text);
        const result = priceResult(price, `INR ${text}`);
        if (result) hits.push(result);
      }
    }

    if (!hits.length) return null;

    const freq = {};
    hits.forEach(({ price }) => { freq[price] = (freq[price] || 0) + 1; });
    const bestPrice = parseFloat(Object.keys(freq).reduce((a, b) => freq[a] > freq[b] ? a : b));
    return hits.find(h => h.price === bestPrice) || hits[0];
  }

  function tryBodyRegex() {
    const body = document.body?.innerText || '';
    if (!body) return null;

    const hits = [];
    for (const re of PRICE_PATTERNS) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(body)) !== null) {
        const price = parsePriceText(match[0]);
        const result = priceResult(price, match[0]);
        if (result) hits.push(result);
      }
    }

    if (!hits.length) return null;
    const freq = {};
    hits.forEach(({ price }) => { freq[price] = (freq[price] || 0) + 1; });
    const bestPrice = parseFloat(Object.keys(freq).reduce((a, b) => freq[a] > freq[b] ? a : b));
    return hits.find(h => h.price === bestPrice) || hits[0];
  }

  // ════════════════════════════════════════════════════════════════════
  //  RATING PARSING
  // ════════════════════════════════════════════════════════════════════
  function parseRating(text) {
    if (!text) return null;
    const t = text.trim();

    // "4.5 out of 5 stars" or "4.5/5"
    const outOf = t.match(/(\d+(?:\.\d+)?)\s*(?:out\s+of|\/)\s*5/i);
    if (outOf) return Math.min(5, parseFloat(outOf[1]));

    // Plain number from content/value attributes
    const num = parseFloat(t.replace(/[^\d.]/g, ''));
    if (!isNaN(num) && num > 0 && num <= 5)   return num;
    if (!isNaN(num) && num > 5 && num <= 100) return +(num / 20).toFixed(1); // 100-scale → /5

    return null;
  }

  function tryRatingSelectors(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;
        const raw = el.getAttribute('content') || el.getAttribute('data-rating') || el.textContent;
        const r = parseRating(raw);
        if (r !== null) return r;
      } catch (_) {}
    }
    return null;
  }

  function tryCountSelectors(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;
        const digits = el.textContent.replace(/[,\s]/g, '').match(/\d+/);
        if (digits) {
          const n = parseInt(digits[0], 10);
          if (n > 0) return n;
        }
      } catch (_) {}
    }
    return null;
  }

  function tryRatingJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        const entries = Array.isArray(data) ? data : [data];
        for (const entry of entries) {
          const rv = entry.aggregateRating?.ratingValue;
          if (rv != null) {
            const r = parseFloat(rv);
            if (!isNaN(r) && r > 0) return r > 5 ? +(r / 20).toFixed(1) : r;
          }
        }
      } catch (_) {}
    }
    return null;
  }

  function tryCountJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        const entries = Array.isArray(data) ? data : [data];
        for (const entry of entries) {
          const rc = entry.aggregateRating?.reviewCount ?? entry.aggregateRating?.ratingCount;
          if (rc != null) {
            const n = parseInt(rc, 10);
            if (n > 0) return n;
          }
        }
      } catch (_) {}
    }
    return null;
  }

  // ════════════════════════════════════════════════════════════════════
  //  CATEGORY DETECTION
  // ════════════════════════════════════════════════════════════════════
  function detectCategory() {
    if (cachedCategory !== undefined) return cachedCategory;

    // 1. JSON-LD BreadcrumbList (most reliable)
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        const entries = Array.isArray(data) ? data : [data];
        for (const entry of entries) {
          const types = [].concat(entry['@type'] || []);
          if (types.includes('BreadcrumbList')) {
            const items = entry.itemListElement;
            if (items && items.length >= 2) {
              const name = items[1].name || items[1].item?.name;
              if (name) { cachedCategory = name.trim(); return cachedCategory; }
            }
          }
          if (entry.category) { cachedCategory = String(entry.category).trim(); return cachedCategory; }
        }
      } catch (_) {}
    }

    // 2. Platform-specific breadcrumbs
    const host = window.location.hostname;
    const BREADCRUMB_RULES = [
      { host: /amazon\./i,     sel: '#wayfinding-breadcrumbs_feature_div li:first-child a, .a-breadcrumb li:first-child a' },
      { host: /flipkart\.com/i, sel: 'div[class*="_1MR4o5"] a:nth-child(2), ul[class*="K8s-0e"] a:nth-child(2)' },
      { host: /myntra\.com/i,  sel: '.breadcrumbs-container a:nth-child(2)' },
      { host: /ajio\.com/i,    sel: '.breadcrumb a:nth-child(2)' },
    ];
    for (const rule of BREADCRUMB_RULES) {
      if (rule.host.test(host)) {
        try {
          const el = document.querySelector(rule.sel);
          if (el) { cachedCategory = el.textContent.trim(); return cachedCategory; }
        } catch (_) {}
        break;
      }
    }

    // 3. Generic breadcrumb
    const generic = [
      '[aria-label="breadcrumb"] a:nth-child(2)',
      'nav[class*="breadcrumb"] a:nth-child(2)',
      '.breadcrumbs a:nth-child(2)',
      '.breadcrumb-list a:nth-child(2)',
    ];
    for (const sel of generic) {
      try {
        const el = document.querySelector(sel);
        if (el) { cachedCategory = el.textContent.trim(); return cachedCategory; }
      } catch (_) {}
    }

    // 4. Meta tag
    const meta = document.querySelector('meta[property="product:category"], meta[name="category"]');
    if (meta) {
      const c = meta.getAttribute('content');
      if (c) { cachedCategory = c.trim(); return cachedCategory; }
    }

    cachedCategory = null;
    return null;
  }

  // ════════════════════════════════════════════════════════════════════
  //  MAIN DETECTION FUNCTIONS
  // ════════════════════════════════════════════════════════════════════
  function detectPrice() {
    if (cachedPriceResult !== undefined) return cachedPriceResult;

    const host = window.location.hostname;
    let result = null;

    for (const rule of PLATFORM_RULES) {
      if (rule.host.test(host)) {
        result = trySelectors(rule.selectors);
        if (result) break;
      }
    }

    if (!result) result = trySelectors(GENERIC_SELECTORS);
    if (!result) result = tryJsonLd();
    if (!result) result = tryMetaTags();
    if (!result) result = tryTextScan();
    if (!result) result = tryBodyRegex();

    cachedPriceResult = result || { price: null, currency: null };
    return cachedPriceResult;
  }

  function detectRatingAndCount() {
    if (cachedRating !== undefined) return { rating: cachedRating, reviewCount: cachedCount };

    const host = window.location.hostname;
    let rating = null;
    let reviewCount = null;

    // Platform-specific
    for (const rule of PLATFORM_RATING_RULES) {
      if (rule.host.test(host)) {
        rating      = tryRatingSelectors(rule.ratingSelectors);
        reviewCount = tryCountSelectors(rule.countSelectors);
        break;
      }
    }

    // Generic CSS fallback
    if (rating      === null) rating      = tryRatingSelectors(GENERIC_RATING_SELECTORS);
    if (reviewCount === null) reviewCount = tryCountSelectors(GENERIC_COUNT_SELECTORS);

    // JSON-LD fallback
    if (rating      === null) rating      = tryRatingJsonLd();
    if (reviewCount === null) reviewCount = tryCountJsonLd();

    cachedRating = rating;
    cachedCount  = reviewCount;
    return { rating, reviewCount };
  }

  // ════════════════════════════════════════════════════════════════════
  //  MESSAGE LISTENER  (popup → content script)
  // ════════════════════════════════════════════════════════════════════
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action === 'GET_PRICE') {
      const { price, currency }        = detectPrice();
      const { rating, reviewCount }  = detectRatingAndCount();
      const category                 = detectCategory();
      sendResponse({ price, currency, rating, reviewCount, category });
    }
    return true;
  });

})();
