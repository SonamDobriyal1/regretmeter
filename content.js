/* ═══════════════════════════════════════════════════════════════════
   Regret Meter – content.js
   Runs on every page. Detects the product price and responds to
   messages from the popup.
   ═══════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  // ── Cached price so we only parse the DOM once per page load ────────
  let cachedPrice = null;

  // ════════════════════════════════════════════════════════════════════
  //  PLATFORM-SPECIFIC SELECTORS
  //  Each entry has a list of CSS selectors tried in order.
  // ════════════════════════════════════════════════════════════════════
  const PLATFORM_RULES = [
    // Amazon (global)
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
    // Flipkart
    {
      host: /flipkart\.com/i,
      selectors: [
        '._30jeq3._16Jk6d',
        '._30jeq3',
        '[class*="dyC4hf"]',
      ],
    },
    // eBay
    {
      host: /ebay\./i,
      selectors: [
        '.x-price-primary .ux-textspans',
        '#prcIsum',
        '#mm-saleDscPrc',
      ],
    },
    // Walmart
    {
      host: /walmart\.com/i,
      selectors: [
        '[itemprop="price"]',
        '[data-testid="price-wrap"] span',
        '.price-characteristic',
      ],
    },
    // Myntra
    {
      host: /myntra\.com/i,
      selectors: ['.pdp-price strong', '.pdp-discounted-price'],
    },
    // Meesho
    {
      host: /meesho\.com/i,
      selectors: ['h4[class*="sc-"]'],
    },
    // Snapdeal
    {
      host: /snapdeal\.com/i,
      selectors: ['#selling-price-id', '.payBlkBig'],
    },
    // Croma
    {
      host: /croma\.com/i,
      selectors: ['.amount'],
    },
    // Nykaa
    {
      host: /nykaa\.com/i,
      selectors: ['.post-card__content-price'],
    },
    // Ajio
    {
      host: /ajio\.com/i,
      selectors: ['.prod-sp'],
    },
  ];

  // ── Generic structured-data selectors (work on many sites) ──────────
  const GENERIC_SELECTORS = [
    '[itemprop="price"]',
    '[data-price]',
    '.price',
    '#price',
    '.product-price',
    '.offer-price',
    '.sale-price',
    '.current-price',
    '.final-price',
    '.price__current',
    '.woocommerce-Price-amount',
    '[class*="priceValue"]',
    '[class*="price-now"]',
    '[class*="selling-price"]',
  ];

  // ════════════════════════════════════════════════════════════════════
  //  PRICE PARSING
  // ════════════════════════════════════════════════════════════════════

  /**
   * Strip currency symbols and parse a price string to a float.
   * Returns null if parsing fails.
   */
  function parsePrice(text) {
    if (!text) return null;
    // Remove currency symbols, spaces, and comma-thousands separators
    const cleaned = text
      .replace(/[₹$€£¥₩₽＄]/g, '')
      .replace(/,/g, '')
      .replace(/\s+/g, '')
      .trim();

    // Take the first valid number found
    const match = cleaned.match(/\d+(\.\d+)?/);
    if (!match) return null;

    const val = parseFloat(match[0]);
    return isNaN(val) || val <= 0 ? null : val;
  }

  /**
   * Try a list of CSS selectors and return the first valid price found.
   */
  function trySelectors(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;

        // Try `content` attribute first (meta tags / microdata)
        let raw = el.getAttribute('content') || el.getAttribute('data-price') || el.textContent;
        const price = parsePrice(raw);
        if (price && price > 1) return price;
      } catch (_) { /* ignore malformed selectors */ }
    }
    return null;
  }

  /**
   * Extract price from JSON-LD structured data on the page.
   */
  function tryJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        // Handle both single objects and arrays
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
      } catch (_) { /* malformed JSON-LD */ }
    }
    return null;
  }

  /**
   * Try Open Graph / meta price tags.
   */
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

  /**
   * Last-resort: scan visible text for currency+number patterns.
   * Restricts to elements that look like price containers.
   */
  function tryTextScan() {
    const CURRENCY_RE = /[₹$€£¥]\s*[\d,]+(\.\d{1,2})?/g;
    const candidates = document.querySelectorAll(
      'span, div, p, strong, b, h1, h2, h3'
    );
    const prices = [];

    for (const el of candidates) {
      // Skip invisible or very large containers (likely whole pages)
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
    // Return the most-common price (handles repeated display of same price)
    const freq = {};
    prices.forEach(p => { freq[p] = (freq[p] || 0) + 1; });
    return parseFloat(Object.keys(freq).reduce((a, b) => freq[a] > freq[b] ? a : b));
  }

  // ════════════════════════════════════════════════════════════════════
  //  MAIN DETECTION FUNCTION
  // ════════════════════════════════════════════════════════════════════
  function detectPrice() {
    if (cachedPrice !== null) return cachedPrice;

    const host = window.location.hostname;

    // 1. Platform-specific selectors
    for (const rule of PLATFORM_RULES) {
      if (rule.host.test(host)) {
        const price = trySelectors(rule.selectors);
        if (price) { cachedPrice = price; return price; }
        break; // found matching platform but no price — fall through
      }
    }

    // 2. Generic selectors
    const generic = trySelectors(GENERIC_SELECTORS);
    if (generic) { cachedPrice = generic; return generic; }

    // 3. JSON-LD structured data
    const jsonLd = tryJsonLd();
    if (jsonLd) { cachedPrice = jsonLd; return jsonLd; }

    // 4. Meta tags
    const meta = tryMetaTags();
    if (meta) { cachedPrice = meta; return meta; }

    // 5. Text scan fallback
    const scanned = tryTextScan();
    if (scanned) { cachedPrice = scanned; return scanned; }

    cachedPrice = null;
    return null;
  }

  // ════════════════════════════════════════════════════════════════════
  //  MESSAGE LISTENER  (popup → content script)
  // ════════════════════════════════════════════════════════════════════
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action === 'GET_PRICE') {
      const price = detectPrice();
      sendResponse({ price });
    }
    return true; // keep channel open for async
  });

})();
