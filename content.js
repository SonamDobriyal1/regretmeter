/* ═══════════════════════════════════════════════════════════════════
   Regret Meter – content.js
   Runs on every page. Detects the product price, star rating,
   review count, and category; responds to messages from the popup.
   ═══════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  // ── Cache so we only parse the DOM once per page load ────────────────
  let cachedPrice    = null;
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
  function parsePrice(text) {
    if (!text) return null;
    const cleaned = text.replace(/[₹$€£¥₩₽＄]/g, '').replace(/,/g, '').replace(/\s+/g, '').trim();
    const match = cleaned.match(/\d+(\.\d+)?/);
    if (!match) return null;
    const val = parseFloat(match[0]);
    return isNaN(val) || val <= 0 ? null : val;
  }

  function trySelectors(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;
        const raw = el.getAttribute('content') || el.getAttribute('data-price') || el.textContent;
        const price = parsePrice(raw);
        if (price && price > 1) return price;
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
            const price = entry.offers?.price ?? entry.price;
            if (price) return parseFloat(price);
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
        const price = parsePrice(el.getAttribute('content'));
        if (price) return price;
      }
    }
    return null;
  }

  function tryTextScan() {
    const CURRENCY_RE = /[₹$€£¥]\s*[\d,]+(\.\d{1,2})?/g;
    const candidates  = document.querySelectorAll('span, div, p, strong, b, h1, h2, h3');
    const prices      = [];
    for (const el of candidates) {
      if (!el.offsetParent) continue;
      const text = el.textContent.trim();
      if (text.length > 80) continue;
      const matches = text.match(CURRENCY_RE);
      if (matches) {
        for (const m of matches) {
          const p = parsePrice(m);
          if (p && p > 10) prices.push(p);
        }
      }
    }
    if (!prices.length) return null;
    const freq = {};
    prices.forEach(p => { freq[p] = (freq[p] || 0) + 1; });
    return parseFloat(Object.keys(freq).reduce((a, b) => freq[a] > freq[b] ? a : b));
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
    if (cachedPrice !== null) return cachedPrice;
    const host = window.location.hostname;

    for (const rule of PLATFORM_RULES) {
      if (rule.host.test(host)) {
        const price = trySelectors(rule.selectors);
        if (price) { cachedPrice = price; return price; }
        break;
      }
    }

    const generic = trySelectors(GENERIC_SELECTORS);
    if (generic) { cachedPrice = generic; return generic; }

    const jsonLd = tryJsonLd();
    if (jsonLd) { cachedPrice = jsonLd; return jsonLd; }

    const meta = tryMetaTags();
    if (meta) { cachedPrice = meta; return meta; }

    const scanned = tryTextScan();
    if (scanned) { cachedPrice = scanned; return scanned; }

    cachedPrice = null;
    return null;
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
      const price                    = detectPrice();
      const { rating, reviewCount }  = detectRatingAndCount();
      const category                 = detectCategory();
      sendResponse({ price, rating, reviewCount, category });
    }
    return true;
  });

})();
