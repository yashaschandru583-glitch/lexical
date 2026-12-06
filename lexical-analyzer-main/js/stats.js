/**
 * stats.js — İstatistik Hesaplama ve Görselleştirme
 * ──────────────────────────────────────────────────
 * Token listesinden istatistik üretir.
 * Bar grafiği ve detay tablosunu DOM'a yazar.
 *
 * Bağımlılık: lexer.js (window.Lexer)
 * Dışa aktarım: window.Stats
 */

(function (global) {
  "use strict";

  /* ── Her token türü için bar rengi ─────────────── */
  const BAR_COLORS = {
    KEYWORD:    "#61afef",
    IDENTIFIER: "#e5c07b",
    NUMBER:     "#d19a66",
    FLOAT:      "#d19a66",
    OPERATOR:   "#c678dd",
    ASSIGN:     "#56b6c2",
    LPAREN:     "#98c379",
    RPAREN:     "#98c379",
    LBRACE:     "#e06c75",
    RBRACE:     "#e06c75",
    SEMICOLON:  "#7f848e",
    COMMA:      "#7f848e",
    UNKNOWN:    "#ff6b6b",
    EOF:        "#4b5263"
  };

  /**
   * Token listesinden istatistik objesi üretir.
   * @param {Array} tokens — Lexer.analyze() çıktısı
   * @returns {Object} istatistik objesi
   */
  function compute(tokens) {
    if (!tokens || tokens.length === 0) {
      return { total: 0, lines: 0, unique: 0, errors: 0, counts: {}, byLine: {} };
    }

    const counts  = {};     // tür → adet
    const lexemes = new Set(); // benzersiz lexeme sayısı için
    let errors = 0;
    let maxLine = 0;

    for (const tok of tokens) {
      // EOF sayılmasın istatistikte
      if (tok.type === "EOF") continue;

      counts[tok.type] = (counts[tok.type] || 0) + 1;
      lexemes.add(tok.lexeme);
      if (tok.type === "UNKNOWN") errors++;
      if (tok.line > maxLine) maxLine = tok.line;
    }

    // Büyükten küçüğe sırala
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);

    return {
      total:   tokens.filter(t => t.type !== "EOF").length,
      lines:   maxLine,
      unique:  lexemes.size,
      errors,
      counts,
      sorted   // [ [tür, adet], ... ]
    };
  }

  /**
   * İstatistik sayfasını günceller.
   * Metrik kartları, bar grafiği ve detay tablosunu doldurur.
   * @param {Array} tokens
   */
  function render(tokens) {
    const s = compute(tokens);

    /* Metrik kartları */
    setText("stat-total",  s.total);
    setText("stat-lines",  s.lines);
    setText("stat-unique", s.unique);
    setText("stat-errors", s.errors);

    /* Bar grafiği */
    renderBarChart(s);

    /* Detay tablosu */
    renderTokenTable(tokens);
  }

  /* ── Bar Grafiği ───────────────────────────────── */
  function renderBarChart(s) {
    const container = document.getElementById("bar-chart");
    if (!container) return;

    if (s.total === 0) {
      container.innerHTML = '<span class="placeholder-text">Run an analysis from the Editor tab first.</span>';
      return;
    }

    const maxVal = s.sorted[0]?.[1] || 1;
    let html = "";

    for (const [type, count] of s.sorted) {
      const pct   = Math.round((count / maxVal) * 100); // barın genişliği (%)
      const color = BAR_COLORS[type] || "#7f848e";

      html += `
        <div class="bar-row" title="${type}: ${count} adet">
          <span class="bar-label">${type}</span>
          <div class="bar-track">
            <div class="bar-fill"
                 style="width:${pct}%; background:${color};"
                 data-count="${count}">
            </div>
          </div>
          <span class="bar-count">${count}</span>
        </div>`;
    }

    container.innerHTML = html;

    // CSS animasyonu için kısa gecikme sonrası genişlik uygula
    requestAnimationFrame(() => {
      container.querySelectorAll(".bar-fill").forEach(b => {
        b.style.width = b.style.width; // trigger reflow
      });
    });
  }

  /* ── Token Detay Tablosu ───────────────────────── */
  function renderTokenTable(tokens) {
    const tbody = document.getElementById("token-table-body");
    if (!tbody) return;

    if (!tokens || tokens.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="placeholder-text">No data yet.</td></tr>';
      return;
    }

    // EOF dahil tüm tokenları göster
    const rows = tokens.map((tok, i) => {
      const color = BAR_COLORS[tok.type] || "#7f848e";
      const escaped = tok.lexeme
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

      return `
        <tr>
          <td style="color:#4b5263">${i + 1}</td>
          <td style="font-family:var(--font-mono);color:#abb2bf">${escaped}</td>
          <td>
            <span class="type-badge tok-${tok.type}"
                  style="color:${color};border-color:${color}33;background:${color}11">
              ${tok.type}
            </span>
          </td>
          <td style="color:#7f848e">${tok.line}</td>
          <td style="color:#7f848e">${tok.col}</td>
        </tr>`;
    });

    tbody.innerHTML = rows.join("");
  }

  /* ── Yardımcı ──────────────────────────────────── */
  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  /* ── Dışa Aktarım ──────────────────────────────── */
  global.Stats = { compute, render };

})(window);
