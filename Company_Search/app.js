/**
 * Filesure Company Search
 * Client-side search over a fixed list of companies.
 * Supports fuzzy name matching, old-name matching, CIN lookup, and filters.
 */
(function () {
  'use strict';

  // -------------------------------------------------------
  // Data
  // -------------------------------------------------------
  var COMPANIES = Array.isArray(window.COMPANIES) ? window.COMPANIES.slice() : [];
  var TOTAL = COMPANIES.length;

  // -------------------------------------------------------
  // Elements
  // -------------------------------------------------------
  var qInput = document.getElementById('q');
  var clearQBtn = document.getElementById('clear-q');
  var stateFilter = document.getElementById('state-filter');
  var statusFilter = document.getElementById('status-filter');
  var sortBy = document.getElementById('sort-by');
  var resetBtn = document.getElementById('reset-filters');
  var resultsEl = document.getElementById('results');
  var summaryEl = document.getElementById('results-summary');
  var activeFiltersEl = document.getElementById('active-filters');
  var loadMoreWrap = document.getElementById('results-footer');
  var loadMoreBtn = document.getElementById('load-more');
  var footerNote = document.getElementById('results-footer-note');
  var footerCount = document.getElementById('footer-count');

  var PAGE_SIZE = 20;
  var visibleCount = PAGE_SIZE;
  var lastRenderedKey = '';

  // -------------------------------------------------------
  // Utilities
  // -------------------------------------------------------
  function escapeHTML(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalize(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function normalizeCin(str) {
    return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function tokenize(str) {
    var n = normalize(str);
    return n ? n.split(' ') : [];
  }

  function uniq(arr) {
    var seen = {};
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      if (!seen[arr[i]]) {
        seen[arr[i]] = true;
        out.push(arr[i]);
      }
    }
    return out;
  }

  function debounce(fn, delay) {
    var t = null;
    return function () {
      var args = arguments;
      var ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, delay);
    };
  }

  function formatINR(n) {
    var num = Number(n) || 0;
    // Indian grouping
    var s = String(Math.round(num));
    var last3 = s.slice(-3);
    var rest = s.slice(0, -3);
    if (rest) {
      last3 = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
    }
    return '\u20B9' + last3;
  }

  function formatDate(iso) {
    if (!iso) return '';
    var parts = String(iso).split('-');
    if (parts.length !== 3) return iso;
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var y = parts[0];
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    if (!m || !d) return iso;
    return d + ' ' + months[m - 1] + ' ' + y;
  }

  function statusClass(status) {
    var s = String(status || '').toLowerCase();
    if (s === 'active') return 'status-active';
    if (s === 'strike off') return 'status-strike-off';
    if (s === 'under liquidation') return 'status-under-liquidation';
    if (s === 'amalgamated') return 'status-amalgamated';
    return 'status-amalgamated';
  }

  function clampText(str, max) {
    str = String(str || '');
    if (str.length <= max) return str;
    return str.slice(0, max - 1) + '\u2026';
  }

  // -------------------------------------------------------
  // Levenshtein (bounded)
  // -------------------------------------------------------
  function levenshtein(a, b, maxDist) {
    if (a === b) return 0;
    var la = a.length;
    var lb = b.length;
    if (la === 0) return lb;
    if (lb === 0) return la;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;

    // ensure la <= lb for smaller memory
    if (la > lb) {
      var tmp = a; a = b; b = tmp;
      var tmp2 = la; la = lb; lb = tmp2;
    }

    var prev = new Array(la + 1);
    var curr = new Array(la + 1);
    for (var i = 0; i <= la; i++) prev[i] = i;

    for (var j = 1; j <= lb; j++) {
      curr[0] = j;
      var rowMin = curr[0];
      var bj = b.charAt(j - 1);
      for (var i2 = 1; i2 <= la; i2++) {
        var cost = a.charAt(i2 - 1) === bj ? 0 : 1;
        var val = prev[i2 - 1] + cost;
        var ins = curr[i2 - 1] + 1;
        var del = prev[i2] + 1;
        if (ins < val) val = ins;
        if (del < val) val = del;
        curr[i2] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
      var swap = prev; prev = curr; curr = swap;
    }
    return prev[la];
  }

  // -------------------------------------------------------
  // Search index
  // -------------------------------------------------------
  var STOPWORDS = {
    'private': 1, 'limited': 1, 'pvt': 1, 'ltd': 1,
    'india': 1, 'indian': 1, 'company': 1, 'co': 1,
    'and': 1, 'the': 1, 'of': 1
  };

  function meaningfulTokens(tokens) {
    var out = [];
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (t.length < 2) continue;
      if (STOPWORDS[t]) continue;
      out.push(t);
    }
    return out.length ? out : tokens.slice();
  }

  function buildIndex(company) {
    var nameNorm = normalize(company.name);
    var oldNorm = normalize(company.old_name);
    var cinNorm = normalizeCin(company.cin);
    var nameTokens = tokenize(company.name);
    var oldTokens = tokenize(company.old_name);
    var allTokens = uniq(nameTokens.concat(oldTokens));
    var nameMeaningful = meaningfulTokens(nameTokens);
    var oldMeaningful = meaningfulTokens(oldTokens);
    return {
      nameNorm: nameNorm,
      oldNorm: oldNorm,
      cinNorm: cinNorm,
      cinRaw: String(company.cin || ''),
      nameTokens: nameTokens,
      oldTokens: oldTokens,
      allTokens: allTokens,
      nameMeaningful: nameMeaningful,
      oldMeaningful: oldMeaningful,
      stateNorm: normalize(company.state),
      statusNorm: normalize(company.status),
      incorporated: company.incorporated || ''
    };
  }

  var indexed = COMPANIES.map(function (c) {
    return { c: c, idx: buildIndex(c) };
  });

  // Precompute filter options
  function buildFilterOptions() {
    var stateCounts = {};
    var statusCounts = {};
    for (var i = 0; i < COMPANIES.length; i++) {
      var s = COMPANIES[i].state;
      var st = COMPANIES[i].status;
      stateCounts[s] = (stateCounts[s] || 0) + 1;
      statusCounts[st] = (statusCounts[st] || 0) + 1;
    }
    var states = Object.keys(stateCounts).sort(function (a, b) { return a.localeCompare(b); });
    var statusOrder = ['Active', 'Strike Off', 'Under Liquidation', 'Amalgamated'];
    var statuses = Object.keys(statusCounts).sort(function (a, b) {
      var ia = statusOrder.indexOf(a);
      var ib = statusOrder.indexOf(b);
      if (ia === -1) ia = 99;
      if (ib === -1) ib = 99;
      if (ia !== ib) return ia - ib;
      return a.localeCompare(b);
    });

    // State options
    for (var j = 0; j < states.length; j++) {
      var opt = document.createElement('option');
      opt.value = states[j];
      opt.textContent = states[j];
      stateFilter.appendChild(opt);
    }
    // Status options
    for (var k = 0; k < statuses.length; k++) {
      var opt2 = document.createElement('option');
      opt2.value = statuses[k];
      opt2.textContent = statuses[k];
      statusFilter.appendChild(opt2);
    }
  }
  // -------------------------------------------------------
  // Scoring
  // -------------------------------------------------------
  function scoreCompany(rec, qRaw, qNorm, qTokens, qMeaningful, qCin) {
    var idx = rec.idx;
    var score = 0;
    var matchType = '';
    var matchedField = '';
    var hasQuery = !!qNorm;

    if (hasQuery) {
      // ---- CIN matching ----
      if (qCin && qCin.length >= 3) {
        if (idx.cinNorm === qCin) {
          score += 1200;
          matchType = 'cin-exact';
          matchedField = 'cin';
        } else if (idx.cinNorm.indexOf(qCin) === 0) {
          score += 860 + Math.min(qCin.length, 21) * 4;
          if (!matchType) { matchType = 'cin-prefix'; matchedField = 'cin'; }
        } else if (idx.cinNorm.indexOf(qCin) !== -1) {
          score += 740 + Math.min(qCin.length, 21) * 3;
          if (!matchType) { matchType = 'cin-contains'; matchedField = 'cin'; }
        } else if (qCin.length >= 6) {
          // fuzzy cin for long queries
          var cinDist = levenshtein(qCin, idx.cinNorm, 2);
          if (cinDist <= 2) {
            score += 620 - cinDist * 40;
            if (!matchType) { matchType = 'cin-fuzzy'; matchedField = 'cin'; }
          }
        }
      }

      // ---- Name matching ----
      var nameScore = scoreNameField(idx.nameNorm, idx.nameTokens, idx.nameMeaningful, qNorm, qTokens, qMeaningful);
      if (nameScore > 0) {
        score += nameScore;
        if (!matchType || nameScore > 700) {
          matchedField = 'name';
          if (nameScore >= 950) matchType = 'name-exact';
          else if (nameScore >= 760) matchType = 'name-prefix';
          else if (nameScore >= 520) matchType = 'name-contains';
          else matchType = 'name-fuzzy';
        }
      }

      // ---- Old name matching ----
      if (idx.oldNorm) {
        var oldScore = scoreNameField(idx.oldNorm, idx.oldTokens, idx.oldMeaningful, qNorm, qTokens, qMeaningful);
        if (oldScore > 0) {
          // Slightly lower than current name, but still strong
          var adjustedOld = Math.max(0, oldScore - 40);
          score += adjustedOld;
          if (!matchedField || adjustedOld > (nameScore || 0)) {
            if (!matchType || adjustedOld >= score - adjustedOld) {
              matchedField = 'old_name';
              if (oldScore >= 950) matchType = 'old-exact';
              else if (oldScore >= 760) matchType = 'old-prefix';
              else if (oldScore >= 520) matchType = 'old-contains';
              else matchType = 'old-fuzzy';
            }
          }
        }
      }

      // Small bonus for status being active when scores tie (applied later in sort too)
      if (score <= 0) return null;
    }

    return {
      rec: rec,
      score: score,
      matchType: matchType,
      matchedField: matchedField
    };
  }

  function scoreNameField(fieldNorm, tokens, meaningful, qNorm, qTokens, qMeaningful) {
    if (!fieldNorm) return 0;
    var s = 0;

    // Exact / prefix / contains on the full normalized name
    if (fieldNorm === qNorm) {
      s = Math.max(s, 980);
    } else if (fieldNorm.indexOf(qNorm) === 0) {
      s = Math.max(s, 820);
    } else if (fieldNorm.indexOf(qNorm) !== -1) {
      s = Math.max(s, 700);
    } else {
      // No-space contains (handles missing spaces/punctuation)
      var qCompact = qNorm.replace(/ /g, '');
      var fieldCompact = fieldNorm.replace(/ /g, '');
      if (qCompact.length >= 4 && fieldCompact.indexOf(qCompact) !== -1) {
        s = Math.max(s, 660);
      }
    }

    // Token-based matching
    var tokenScore = scoreTokens(tokens, meaningful, qTokens, qMeaningful);
    if (tokenScore > s) s = tokenScore;

    // Whole-query fuzzy against the full name (for short queries / typos)
    if (s < 700) {
      var maxDist = qNorm.length <= 5 ? 1 : (qNorm.length <= 9 ? 2 : 3);
      var d = levenshtein(qNorm, fieldNorm, maxDist);
      if (d <= maxDist) {
        var fuzzyWhole = 620 - (d * 60) - Math.max(0, fieldNorm.length - qNorm.length) * 2;
        if (fuzzyWhole > s) s = fuzzyWhole;
      }
      // Also compare against a compact version for names where spacing differs
      if (qNorm.length >= 5) {
        var qC = qNorm.replace(/ /g, '');
        var fC = fieldNorm.replace(/ /g, '');
        var d2 = levenshtein(qC, fC, maxDist);
        if (d2 <= maxDist) {
          var fuzzyCompact = 600 - (d2 * 60);
          if (fuzzyCompact > s) s = fuzzyCompact;
        }
      }
    }

    return s;
  }

  function scoreTokens(fieldTokens, fieldMeaningful, qTokens, qMeaningful) {
    if (!qTokens.length || !fieldTokens.length) return 0;

    var used = [];
    var matchedCount = 0;
    var fuzzyCount = 0;
    var prefixCount = 0;
    var exactCount = 0;
    var meaningfulMatched = 0;
    var totalPenalty = 0;
    var orderedHits = 0;
    var lastFieldIndex = -1;

    for (var qi = 0; qi < qTokens.length; qi++) {
      var qt = qTokens[qi];
      if (!qt) continue;
      var best = null;

      for (var fi = 0; fi < fieldTokens.length; fi++) {
        if (used[fi]) continue;
        var ft = fieldTokens[fi];
        if (!ft) continue;

        var kind = null;
        var dist = 0;
        var quality = 0;

        if (ft === qt) {
          kind = 'exact';
          quality = 100;
        } else if (ft.indexOf(qt) === 0) {
          kind = 'prefix';
          quality = 86 - Math.min(20, ft.length - qt.length);
        } else if (qt.length >= 4 && ft.indexOf(qt) !== -1) {
          kind = 'contains';
          quality = 72 - Math.min(20, ft.length - qt.length);
        } else if (qt.indexOf(ft) === 0 && ft.length >= 3) {
          kind = 'prefix-rev';
          quality = 68 - Math.min(20, qt.length - ft.length);
        } else {
          // fuzzy
          var maxDist = qt.length <= 4 ? 1 : (qt.length <= 7 ? 2 : 3);
          // Don't fuzzy-match very short tokens aggressively
          if (qt.length < 3) maxDist = 0;
          if (maxDist > 0) {
            var d = levenshtein(qt, ft, maxDist);
            if (d <= maxDist) {
              kind = 'fuzzy';
              dist = d;
              quality = 66 - (d * 18) - Math.min(10, Math.abs(ft.length - qt.length));
            }
          }
        }

        if (kind) {
          // Prefer exact/prefix and closer positions a bit
          var scoreCandidate = quality;
          if (!best || scoreCandidate > best.quality) {
            best = { fi: fi, kind: kind, dist: dist, quality: quality, qt: qt, ft: ft };
          }
        }
      }

      if (best) {
        used[best.fi] = true;
        matchedCount++;
        if (best.kind === 'exact') exactCount++;
        else if (best.kind === 'prefix' || best.kind === 'prefix-rev') prefixCount++;
        else if (best.kind === 'fuzzy') { fuzzyCount++; totalPenalty += best.dist * 10; }
        else { prefixCount++; }

        if (isMeaningfulToken(best.qt) && isMeaningfulToken(best.ft)) {
          meaningfulMatched++;
        }
        if (best.fi > lastFieldIndex) { orderedHits++; lastFieldIndex = best.fi; }
        else { lastFieldIndex = best.fi; }
      }
    }

    if (matchedCount === 0) return 0;

    // Need to cover all query tokens for a strong token match
    var coverage = matchedCount / qTokens.length;
    var meaningfulCoverage = qMeaningful.length > 0 ? (meaningfulMatched / qMeaningful.length) : coverage;

    // If nothing meaningful matched and query has meaningful tokens, be conservative
    if (qMeaningful.length > 0 && meaningfulMatched === 0) {
      // allow only if all tokens matched (including stopwords) with decent quality
      if (coverage < 1) return 0;
    }

    var base = 0;
    if (coverage === 1) {
      base = 520 + (exactCount * 30) + (prefixCount * 20) + (Math.max(0, matchedCount - fuzzyCount) * 8);
      base -= totalPenalty;
      // Bonus when the order matches
      if (orderedHits === matchedCount) base += 25;
      // Bonus when query is "substantial" (covers multiple meaningful tokens)
      if (qMeaningful.length >= 2 && meaningfulMatched === qMeaningful.length) base += 60;
      // Slight bonus for compact queries matching compact names
      if (qTokens.length === 1 && fieldTokens.length <= 4) base += 10;
    } else {
      // Partial coverage: only score if we matched most meaningful tokens
      if (meaningfulCoverage < 0.6) return 0;
      base = 260 + (meaningfulMatched * 55) + (exactCount * 18) + (prefixCount * 10);
      base -= totalPenalty;
      base -= (qTokens.length - matchedCount) * 40;
    }

    // Penalise very fuzzy-only matches
    if (exactCount === 0 && prefixCount === 0 && fuzzyCount > 0) {
      base -= 40;
    }

    // Extra guard: single short fuzzy token shouldn't match everything
    if (qTokens.length === 1 && qTokens[0].length <= 4 && exactCount === 0 && prefixCount === 0) {
      base -= 60;
    }

    return Math.max(0, base);
  }

  function isMeaningfulToken(t) {
    return t && t.length >= 2 && !STOPWORDS[t];
  }
  // -------------------------------------------------------
  // Query parsing & filtering
  // -------------------------------------------------------
  function getQuery() {
    return String(qInput.value || '').trim();
  }

  function parseQuery(raw) {
    var rawTrimmed = String(raw || '').trim();
    var norm = normalize(rawTrimmed);
    var tokens = norm ? norm.split(' ') : [];
    var meaningful = meaningfulTokens(tokens);
    var cin = normalizeCin(rawTrimmed);
    // Treat as CIN-like if it contains digits and looks like a CIN fragment
    var hasDigit = /\d/.test(rawTrimmed);
    var cinLike = hasDigit && cin.length >= 3;
    return {
      raw: rawTrimmed,
      norm: norm,
      tokens: tokens,
      meaningful: meaningful,
      cin: cinLike ? cin : '',
      cinLike: cinLike
    };
  }

  function computeResults() {
    var q = parseQuery(getQuery());
    var stateVal = stateFilter.value;
    var statusVal = statusFilter.value;
    var sortVal = sortBy.value;

    var results = [];
    for (var i = 0; i < indexed.length; i++) {
      var rec = indexed[i];
      if (stateVal && rec.c.state !== stateVal) continue;
      if (statusVal && rec.c.status !== statusVal) continue;

      if (!q.norm) {
        results.push({
          rec: rec,
          score: 0,
          matchType: '',
          matchedField: ''
        });
      } else {
        var scored = scoreCompany(rec, q.raw, q.norm, q.tokens, q.meaningful, q.cin);
        if (scored) results.push(scored);
      }
    }

    // Sort
    results.sort(function (a, b) {
      if (q.norm && sortVal === 'relevance') {
        if (b.score !== a.score) return b.score - a.score;
      }
      if (sortVal === 'name') {
        var cmp = a.rec.c.name.localeCompare(b.rec.c.name);
        if (cmp !== 0) return cmp;
      } else if (sortVal === 'newest') {
        var da = a.rec.idx.incorporated;
        var db = b.rec.idx.incorporated;
        if (db !== da) return db < da ? -1 : 1;
      } else if (sortVal === 'oldest') {
        var da2 = a.rec.idx.incorporated;
        var db2 = b.rec.idx.incorporated;
        if (da2 !== db2) return da2 < db2 ? -1 : 1;
      } else {
        // relevance default fallback when scores tie, or no query
        if (b.score !== a.score) return b.score - a.score;
      }

      // Tie-breakers: active first, then newer, then name
      var statusRank = { 'Active': 0, 'Under Liquidation': 1, 'Strike Off': 2, 'Amalgamated': 3 };
      var sa = statusRank[a.rec.c.status]; if (sa == null) sa = 9;
      var sb = statusRank[b.rec.c.status]; if (sb == null) sb = 9;
      if (sa !== sb) return sa - sb;

      var dA = a.rec.idx.incorporated;
      var dB = b.rec.idx.incorporated;
      if (dB !== dA) return dB < dA ? -1 : 1;

      return a.rec.c.name.localeCompare(b.rec.c.name);
    });

    return { results: results, q: q, stateVal: stateVal, statusVal: statusVal, sortVal: sortVal };
  }

  // -------------------------------------------------------
  // Highlighting
  // -------------------------------------------------------
  function highlightText(text, q) {
    var raw = String(text || '');
    if (!q || !q.norm) return escapeHTML(raw);

    // For CIN-like queries, highlight the CIN fragment
    if (q.cin && q.cin.length >= 3) {
      // Highlight digits/letters sequence match within CIN
      var cinNorm = normalizeCin(raw);
      var pos = cinNorm.indexOf(q.cin);
      if (pos !== -1) {
        // Map back to original string positions
        return highlightCin(raw, q.cin);
      }
    }

    // Token-based highlighting on name/old name
    var tokens = q.tokens.filter(function (t) { return t.length >= 2; });
    if (!tokens.length) return escapeHTML(raw);

    // Build a regex that matches any query token (or close prefix) at word boundaries-ish
    // We'll do a simple approach: find all occurrences of each token in the normalized-lowercased original
    var lower = raw.toLowerCase();
    var ranges = [];

    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (!t) continue;
      var start = 0;
      while (start < lower.length) {
        var idx = lower.indexOf(t, start);
        if (idx === -1) break;
        ranges.push([idx, idx + t.length]);
        start = idx + 1;
      }

      // Also try to match without spaces/punctuation in a mapped way for compact tokens
      // and try prefix matches for longer tokens (e.g. "blue" matching "Bluepeak")
      if (t.length >= 3) {
        var prefixRe = new RegExp('\\b' + escapeRegExp(t) + '[a-z0-9]*', 'gi');
        var m;
        while ((m = prefixRe.exec(raw)) !== null) {
          ranges.push([m.index, m.index + m[0].length]);
          if (prefixRe.lastIndex === m.index) prefixRe.lastIndex++;
        }
      }
    }

    if (!ranges.length) {
      // Fuzzy highlight: try to find the best matching word for a single token query
      if (q.tokens.length === 1 && q.tokens[0].length >= 4) {
        var qt = q.tokens[0];
        var wordRe = /[A-Za-z0-9]+/g;
        var wm;
        while ((wm = wordRe.exec(raw)) !== null) {
          var word = wm[0].toLowerCase();
          var maxDist = qt.length <= 5 ? 1 : 2;
          if (Math.abs(word.length - qt.length) <= maxDist) {
            var d = levenshtein(qt, word, maxDist);
            if (d <= maxDist) {
              ranges.push([wm.index, wm.index + wm[0].length]);
            }
          }
        }
      }
    }

    if (!ranges.length) return escapeHTML(raw);

    // Merge overlapping ranges
    ranges.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var merged = [];
    for (var r = 0; r < ranges.length; r++) {
      var cur = ranges[r];
      if (!merged.length || cur[0] > merged[merged.length - 1][1]) {
        merged.push([cur[0], cur[1]]);
      } else {
        if (cur[1] > merged[merged.length - 1][1]) merged[merged.length - 1][1] = cur[1];
      }
    }

    // Build HTML
    var out = '';
    var cursor = 0;
    for (var k = 0; k < merged.length; k++) {
      var a = merged[k][0];
      var b = merged[k][1];
      if (a > cursor) out += escapeHTML(raw.slice(cursor, a));
      out += '<mark>' + escapeHTML(raw.slice(a, b)) + '</mark>';
      cursor = b;
    }
    if (cursor < raw.length) out += escapeHTML(raw.slice(cursor));
    return out;
  }

  function highlightCin(raw, qCin) {
    // Map normalized CIN positions back to original string indices
    var map = [];
    var norm = '';
    for (var i = 0; i < raw.length; i++) {
      var ch = raw.charAt(i);
      var n = ch.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (n) {
        norm += n;
        map.push(i);
      }
    }
    var pos = norm.indexOf(qCin);
    if (pos === -1) return escapeHTML(raw);

    // Find the contiguous range in original string
    var startOrig = map[pos];
    var endOrig = map[pos + qCin.length - 1] + 1;

    return escapeHTML(raw.slice(0, startOrig)) + '<mark>' + escapeHTML(raw.slice(startOrig, endOrig)) + '</mark>' + escapeHTML(raw.slice(endOrig));
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  // -------------------------------------------------------
  // Rendering
  // -------------------------------------------------------
  function render() {
    var state = computeResults();
    var q = state.q;
    var list = state.results;
    var totalMatches = list.length;
    var showing = Math.min(visibleCount, totalMatches);
    var visible = list.slice(0, showing);

    renderSummary(totalMatches, q, state.stateVal, state.statusVal);
    renderActiveFilters(q, state.stateVal, state.statusVal);

    if (totalMatches === 0) {
      resultsEl.innerHTML = renderEmptyState(q, state.stateVal, state.statusVal);
      loadMoreWrap.hidden = true;
      return;
    }

    var html = '';
    for (var i = 0; i < visible.length; i++) {
      html += renderCard(visible[i], q);
    }
    resultsEl.innerHTML = html;

    // Footer / load more
    if (totalMatches > showing) {
      loadMoreWrap.hidden = false;
      loadMoreBtn.textContent = 'Show more companies';
      footerNote.textContent = 'Showing ' + showing + ' of ' + totalMatches + ' companies';
    } else {
      loadMoreWrap.hidden = true;
      footerNote.textContent = '';
    }
  }

  function renderSummary(totalMatches, q, stateVal, statusVal) {
    var hasFilters = !!(q.norm || stateVal || statusVal);
    var parts = [];

    if (!hasFilters) {
      summaryEl.innerHTML = '<strong>' + TOTAL + '</strong> companies. Search by name, former name, or CIN.';
      return;
    }

    var countText = '<strong>' + totalMatches + '</strong> ' + (totalMatches === 1 ? 'company' : 'companies');
    if (q.norm) {
      countText += ' for <strong>“' + escapeHTML(q.raw) + '”</strong>';
    }
    if (stateVal) {
      parts.push('in <strong>' + escapeHTML(stateVal) + '</strong>');
    }
    if (statusVal) {
      parts.push('with status <strong>' + escapeHTML(statusVal) + '</strong>');
    }
    if (parts.length) {
      countText += ' ' + parts.join(' ');
    }
    if (q.norm && totalMatches > 0) {
      countText += '<span class="summary-note"> · sorted by ' + escapeHTML(sortLabel(sortBy.value)) + '</span>';
    }
    summaryEl.innerHTML = countText;
  }

  function sortLabel(val) {
    if (val === 'name') return 'name';
    if (val === 'newest') return 'newest incorporated';
    if (val === 'oldest') return 'oldest incorporated';
    return 'relevance';
  }

  function renderActiveFilters(q, stateVal, statusVal) {
    var pills = [];
    if (q.norm) {
      pills.push(
        '<span class="filter-pill">' +
          '<span class="filter-pill-label">Search:</span>' +
          '<span class="filter-pill-value" title="' + escapeHTML(q.raw) + '">“' + escapeHTML(clampText(q.raw, 36)) + '”</span>' +
          '<button type="button" class="pill-remove" data-remove="q" aria-label="Remove search filter">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
          '</button>' +
        '</span>'
      );
    }
    if (stateVal) {
      pills.push(
        '<span class="filter-pill">' +
          '<span class="filter-pill-label">State:</span>' +
          '<span class="filter-pill-value">' + escapeHTML(stateVal) + '</span>' +
          '<button type="button" class="pill-remove" data-remove="state" aria-label="Remove state filter">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
          '</button>' +
        '</span>'
      );
    }
    if (statusVal) {
      pills.push(
        '<span class="filter-pill">' +
          '<span class="filter-pill-label">Status:</span>' +
          '<span class="filter-pill-value">' + escapeHTML(statusVal) + '</span>' +
          '<button type="button" class="pill-remove" data-remove="status" aria-label="Remove status filter">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
          '</button>' +
        '</span>'
      );
    }

    if (!pills.length) {
      activeFiltersEl.innerHTML = '';
      return;
    }

    activeFiltersEl.innerHTML = '<span class="active-filters-label">Active filters:</span>' + pills.join('');
  }

  function renderCard(item, q) {
    var c = item.rec.c;
    var nameHTML = highlightText(c.name, q);
    var cinHTML = highlightCinText(c.cin, q);
    var statusCls = statusClass(c.status);
    var showOldMatch = item.matchedField === 'old_name' && c.old_name && q.norm;

    var oldNameBlock = '';
    if (c.old_name) {
      var oldLabel = showOldMatch ? 'Formerly' : 'Formerly';
      var oldNameHTML = showOldMatch ? highlightText(c.old_name, q) : escapeHTML(c.old_name);
      oldNameBlock =
        '<div class="match-context">' +
          '<span class="match-context-label">' + oldLabel + ':</span>' +
          '<span class="match-context-value">' + oldNameHTML + '</span>' +
        '</div>';
    } else if (showOldMatch) {
      // shouldn't happen
      oldNameBlock = '';
    }

    // If the search matched the CIN strongly, show a small context line when helpful
    var cinContext = '';
    if (item.matchedField === 'cin' && q.cin && q.norm) {
      // CIN is already visible; no extra context needed
      cinContext = '';
    }

    return (
      '<article class="company-card">' +
        '<div class="card-top">' +
          '<div class="card-main">' +
            '<div class="card-name-row">' +
              '<h3 class="company-name">' + nameHTML + '</h3>' +
            '</div>' +
            (oldNameBlock || cinContext) +
          '</div>' +
          '<div class="card-badges">' +
            '<span class="status-badge ' + statusCls + '">' + escapeHTML(c.status) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="card-meta">' +
          metaItem('CIN', '<span class="cin-copy"><span class="mono">' + cinHTML + '</span>' +
            '<button type="button" class="copy-btn" data-copy="' + escapeHTML(c.cin) + '" aria-label="Copy CIN ' + escapeHTML(c.cin) + '" title="Copy CIN">' +
              copyIcon() +
            '</button></span>', true) +
          metaItem('State', escapeHTML(c.state)) +
          metaItem('Incorporated', escapeHTML(formatDate(c.incorporated))) +
          metaItem('Paid-up capital', escapeHTML(formatINR(c.capital))) +
        '</div>' +
      '</article>'
    );
  }

  function highlightCinText(cin, q) {
    if (q && q.cin && q.cin.length >= 3) {
      return highlightCin(cin, q.cin);
    }
    return escapeHTML(cin);
  }

  function metaItem(label, valueHTML, isHTML) {
    return (
      '<div class="meta-item">' +
        '<span class="meta-label">' + escapeHTML(label) + '</span>' +
        '<span class="meta-value">' + (isHTML ? valueHTML : escapeHTML(valueHTML)) + '</span>' +
      '</div>'
    );
  }

  function copyIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  }

  function checkIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  }
  // -------------------------------------------------------
  // Empty state
  // -------------------------------------------------------
  function renderEmptyState(q, stateVal, statusVal) {
    var hasQuery = !!q.norm;
    var hasState = !!stateVal;
    var hasStatus = !!statusVal;
    var hasAnyFilter = hasQuery || hasState || hasStatus;

    var title = 'No companies found';
    var message = '';

    if (hasQuery && (hasState || hasStatus)) {
      message = 'No companies match <strong>“' + escapeHTML(q.raw) + '”</strong>';
      var filters = [];
      if (hasState) filters.push('in <strong>' + escapeHTML(stateVal) + '</strong>');
      if (hasStatus) filters.push('with status <strong>' + escapeHTML(statusVal) + '</strong>');
      message += ' ' + filters.join(' and ') + '.';
    } else if (hasQuery) {
      message = 'We couldn’t find a company matching <strong>“' + escapeHTML(q.raw) + '”</strong>.';
    } else if (hasState || hasStatus) {
      message = 'No companies match the selected filters.';
    } else {
      message = 'Try searching by company name, a former name, or a CIN.';
    }

    // Build suggestions
    var suggestions = [];

    // Spelling suggestions (when there's a query)
    if (hasQuery) {
      var close = findCloseMatches(q, 3);
      if (close.length) {
        suggestions.push({
          label: 'Did you mean',
          chips: close.map(function (s) {
            return { text: s.label, action: 'query', value: s.value, kind: 'suggestion' };
          })
        });
      }
    }

    // Relaxation suggestions
    var relax = [];
    if (hasQuery && hasState && hasStatus) {
      relax.push({ text: 'Clear state & status filters', action: 'clear-state-status' });
    } else {
      if (hasState) relax.push({ text: 'Clear state filter', action: 'clear-state' });
      if (hasStatus) relax.push({ text: 'Clear status filter', action: 'clear-status' });
    }
    if (hasQuery && (hasState || hasStatus)) {
      relax.push({ text: 'Keep filters, change search', action: 'focus-search' });
    }
    if (hasQuery && !hasState && !hasStatus) {
      // Offer to try searching by CIN if they typed a name-like thing, or by name if numbers
      if (q.cinLike) {
        relax.push({ text: 'Try a company name instead', action: 'focus-search' });
      }
    }
    if (relax.length) {
      suggestions.push({ label: 'Try this', chips: relax });
    }

    // If no query and no filters, show example searches
    if (!hasAnyFilter) {
      suggestions.push({
        label: 'Try searching for',
        chips: [
          { text: 'Bluepeak Infra', action: 'query', value: 'Bluepeak Infra' },
          { text: 'Kaveriya Trading', action: 'query', value: 'Kaveriya Trading' },
          { text: 'U91543WB1991', action: 'query', value: 'U91543WB1991' },
          { text: 'Everline Foods', action: 'query', value: 'Everline Foods' }
        ]
      });
    } else if (hasQuery && !close.length && !relax.length) {
      // Generic examples when nothing else to suggest
      suggestions.push({
        label: 'Try searching for',
        chips: [
          { text: 'Bluepeak', action: 'query', value: 'Bluepeak' },
          { text: 'Manthan Logistics', action: 'query', value: 'Manthan Logistics' },
          { text: 'A CIN like U63241UP2023', action: 'query', value: 'U63241UP2023' }
        ]
      });
    }

    var suggestionsHTML = '';
    if (suggestions.length) {
      suggestionsHTML = '<div class="empty-suggestions">';
      for (var i = 0; i < suggestions.length; i++) {
        var group = suggestions[i];
        suggestionsHTML += '<p class="empty-suggestions-label">' + escapeHTML(group.label) + '</p>';
        suggestionsHTML += '<div class="suggestion-chips">';
        for (var j = 0; j < group.chips.length; j++) {
          var chip = group.chips[j];
          var cls = 'suggestion-chip' + (chip.action.indexOf('clear') === 0 || chip.action === 'focus-search' ? ' muted-chip' : '');
          suggestionsHTML += '<button type="button" class="' + cls + '" data-action="' + escapeHTML(chip.action) + '" data-value="' + escapeHTML(chip.value || '') + '">' + escapeHTML(chip.text) + '</button>';
        }
        suggestionsHTML += '</div>';
      }
      suggestionsHTML += '</div>';
    }

    var tipsHTML = '';
    if (hasQuery) {
      tipsHTML =
        '<div class="empty-tips">' +
          '<p class="empty-tips-title">Search tips</p>' +
          '<ul class="empty-tips-list">' +
            '<li>Check the spelling, or try fewer words (for example, just the company name without “Private Limited”).</li>' +
            '<li>Search by a former name — old names are included.</li>' +
            '<li>Paste a full or partial CIN (company number) to jump straight to a company.</li>' +
          '</ul>' +
        '</div>';
    }

    return (
      '<div class="empty-state">' +
        '<div class="empty-icon" aria-hidden="true">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
            '<circle cx="11" cy="11" r="7"></circle>' +
            '<path d="M20 20l-3.5-3.5"></path>' +
            '<path d="M8 11h6"></path>' +
          '</svg>' +
        '</div>' +
        '<h3 class="empty-title">' + escapeHTML(title) + '</h3>' +
        '<p class="empty-message">' + message + '</p>' +
        suggestionsHTML +
        tipsHTML +
      '</div>'
    );
  }

  function findCloseMatches(q, limit) {
    // Find companies whose names are "close" to the query but didn't make the cut
    // Use token-level and whole-name similarity
    var candidates = [];
    var seen = {};
    var qNorm = q.norm;
    var qTokens = q.tokens;
    var qMeaningful = q.meaningful;
    if (!qNorm || qNorm.length < 3) return [];

    for (var i = 0; i < indexed.length; i++) {
      var rec = indexed[i];
      var best = null;

      best = considerNameCandidate(best, rec.c.name, rec.idx.nameNorm, rec.idx.nameTokens, rec.idx.nameMeaningful, qNorm, qTokens, qMeaningful);
      if (rec.c.old_name) {
        best = considerNameCandidate(best, rec.c.old_name, rec.idx.oldNorm, rec.idx.oldTokens, rec.idx.oldMeaningful, qNorm, qTokens, qMeaningful);
      }

      if (best && !seen[best.label.toLowerCase()]) {
        // Avoid suggesting something that is an exact/strong match to what they typed? no, they got no results
        seen[best.label.toLowerCase()] = true;
        candidates.push(best);
      }
    }

    candidates.sort(function (a, b) { return b.score - a.score; });
    // Deduplicate by value
    var out = [];
    var seenVal = {};
    for (var k = 0; k < candidates.length && out.length < limit; k++) {
      var v = candidates[k].value.toLowerCase();
      if (seenVal[v]) continue;
      seenVal[v] = true;
      out.push(candidates[k]);
    }
    return out;
  }

  function considerNameCandidate(best, originalName, nameNorm, nameTokens, nameMeaningful, qNorm, qTokens, qMeaningful) {
    var score = 0;

    // Whole-name distance
    var maxDist = qNorm.length <= 6 ? 2 : 3;
    var d = levenshtein(qNorm, nameNorm, maxDist);
    if (d <= maxDist) {
      score = Math.max(score, 100 - d * 20);
    }

    // Compare against the "core" name (without private limited etc.) for better suggestions
    var coreName = nameMeaningful.join(' ');
    var coreNorm = coreName || nameNorm;
    if (coreNorm) {
      var d2 = levenshtein(qNorm, coreNorm, maxDist);
      if (d2 <= maxDist) {
        score = Math.max(score, 110 - d2 * 20);
      }
      // also compare query meaningful tokens joined
      var qCore = qMeaningful.join(' ');
      if (qCore && qCore !== qNorm) {
        var d3 = levenshtein(qCore, coreNorm, maxDist);
        if (d3 <= maxDist) {
          score = Math.max(score, 115 - d3 * 20);
        }
      }
    }

    // Token overlap
    var overlap = 0;
    for (var i = 0; i < qMeaningful.length; i++) {
      var qt = qMeaningful[i];
      for (var j = 0; j < nameMeaningful.length; j++) {
        var ft = nameMeaningful[j];
        if (ft === qt) { overlap += 3; break; }
        var md = qt.length <= 4 ? 1 : 2;
        if (Math.abs(ft.length - qt.length) <= md) {
          var td = levenshtein(qt, ft, md);
          if (td <= md) { overlap += (3 - td); break; }
        }
        if (ft.indexOf(qt) === 0 || qt.indexOf(ft) === 0) { overlap += 2; break; }
      }
    }
    if (overlap > 0) {
      score = Math.max(score, 40 + overlap * 15);
    }

    // Prefix match on core name
    var qCore2 = qMeaningful.join(' ') || qNorm;
    if (qCore2.length >= 3 && coreNorm.indexOf(qCore2) === 0) {
      score = Math.max(score, 120);
    }

    if (score < 45) return best;

    var suggestion = {
      label: originalName,
      value: originalName,
      score: score
    };
    if (!best || suggestion.score > best.score) return suggestion;
    return best;
  }
  // -------------------------------------------------------
  // Events
  // -------------------------------------------------------
  function onSearchInput() {
    visibleCount = PAGE_SIZE;
    syncClearButton();
    render();
    updateURL();
  }

  var debouncedSearch = debounce(onSearchInput, 180);

  function syncClearButton() {
    var hasValue = qInput.value.length > 0;
    clearQBtn.hidden = !hasValue;
  }

  function setQuery(value) {
    qInput.value = value;
    visibleCount = PAGE_SIZE;
    syncClearButton();
    render();
    updateURL();
  }

  function resetAll() {
    qInput.value = '';
    stateFilter.value = '';
    statusFilter.value = '';
    sortBy.value = 'relevance';
    visibleCount = PAGE_SIZE;
    syncClearButton();
    render();
    updateURL();
    qInput.focus();
  }

  // URL state (query params) so a search can be shared/bookmarked
  function readURL() {
    try {
      var params = new URLSearchParams(window.location.search);
      var q = params.get('q');
      var state = params.get('state');
      var status = params.get('status');
      var sort = params.get('sort');
      if (q) qInput.value = q.slice(0, 120);
      if (state && optionExists(stateFilter, state)) stateFilter.value = state;
      if (status && optionExists(statusFilter, status)) statusFilter.value = status;
      if (sort && optionExists(sortBy, sort)) sortBy.value = sort;
    } catch (e) {
      // ignore
    }
  }

  function optionExists(select, value) {
    for (var i = 0; i < select.options.length; i++) {
      if (select.options[i].value === value) return true;
    }
    return false;
  }

  function updateURL() {
    try {
      var params = new URLSearchParams();
      var q = getQuery();
      if (q) params.set('q', q);
      if (stateFilter.value) params.set('state', stateFilter.value);
      if (statusFilter.value) params.set('status', statusFilter.value);
      if (sortBy.value && sortBy.value !== 'relevance') params.set('sort', sortBy.value);
      var newURL = window.location.pathname + (params.toString() ? '?' + params.toString() : '');
      window.history.replaceState(null, '', newURL);
    } catch (e) {
      // ignore (e.g. file:// in some browsers)
    }
  }

  function bindEvents() {
    qInput.addEventListener('input', function () {
      syncClearButton();
      debouncedSearch();
    });

    qInput.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (qInput.value) {
          setQuery('');
          qInput.focus();
        }
      }
    });

    clearQBtn.addEventListener('click', function () {
      setQuery('');
      qInput.focus();
    });

    stateFilter.addEventListener('change', function () {
      visibleCount = PAGE_SIZE;
      render();
      updateURL();
    });

    statusFilter.addEventListener('change', function () {
      visibleCount = PAGE_SIZE;
      render();
      updateURL();
    });

    sortBy.addEventListener('change', function () {
      visibleCount = PAGE_SIZE;
      render();
      updateURL();
    });

    resetBtn.addEventListener('click', function () {
      resetAll();
    });

    loadMoreBtn.addEventListener('click', function () {
      visibleCount += PAGE_SIZE;
      render();
      // keep scroll position natural
    });

    // Delegate clicks for pills, suggestions, copy
    document.addEventListener('click', function (e) {
      var pillRemove = e.target.closest('[data-remove]');
      if (pillRemove) {
        var which = pillRemove.getAttribute('data-remove');
        if (which === 'q') {
          setQuery('');
          qInput.focus();
        } else if (which === 'state') {
          stateFilter.value = '';
          visibleCount = PAGE_SIZE;
          render();
          updateURL();
        } else if (which === 'status') {
          statusFilter.value = '';
          visibleCount = PAGE_SIZE;
          render();
          updateURL();
        }
        return;
      }

      var suggestion = e.target.closest('[data-action]');
      if (suggestion) {
        var action = suggestion.getAttribute('data-action');
        var value = suggestion.getAttribute('data-value') || '';
        if (action === 'query') {
          setQuery(value);
          qInput.focus();
          // scroll to top of results
          scrollToResults();
        } else if (action === 'clear-state') {
          stateFilter.value = '';
          visibleCount = PAGE_SIZE;
          render();
          updateURL();
        } else if (action === 'clear-status') {
          statusFilter.value = '';
          visibleCount = PAGE_SIZE;
          render();
          updateURL();
        } else if (action === 'clear-state-status') {
          stateFilter.value = '';
          statusFilter.value = '';
          visibleCount = PAGE_SIZE;
          render();
          updateURL();
        } else if (action === 'focus-search') {
          qInput.focus();
          qInput.select();
        }
        return;
      }

      var copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) {
        var text = copyBtn.getAttribute('data-copy');
        copyToClipboard(text, copyBtn);
        return;
      }
    });

    // Keyboard shortcut: "/" focuses search
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        var tag = (document.activeElement && document.activeElement.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (document.activeElement && document.activeElement.isContentEditable)) {
          return;
        }
        e.preventDefault();
        qInput.focus();
      }
    });
  }

  function scrollToResults() {
    var section = document.querySelector('.results-section');
    if (section) {
      var top = section.getBoundingClientRect().top + window.pageYOffset - 16;
      var current = window.pageYOffset;
      if (Math.abs(top - current) > 300) {
        window.scrollTo({ top: top, behavior: 'smooth' });
      }
    }
  }

  function copyToClipboard(text, btn) {
    if (!text) return;
    var done = function () {
      btn.classList.add('copied');
      btn.innerHTML = checkIcon();
      btn.setAttribute('title', 'Copied');
      setTimeout(function () {
        btn.classList.remove('copied');
        btn.innerHTML = copyIcon();
        btn.setAttribute('title', 'Copy CIN');
      }, 1500);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () {
        fallbackCopy(text, done);
      });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'absolute';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      done();
    } catch (e) {}
    document.body.removeChild(ta);
  }
  // -------------------------------------------------------
  // Init
  // -------------------------------------------------------
  function init() {
    if (footerCount) footerCount.textContent = String(TOTAL);

    buildFilterOptions();
    readURL();
    syncClearButton();
    bindEvents();
    render();

    // If page loaded with a query, keep focus out of the way but results visible
    // (no autofocus on mobile)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
