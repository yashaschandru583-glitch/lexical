/**
 * dfa-diagram.js — DFA Görsel Diyagramı ve Geçiş Tablosu
 * ─────────────────────────────────────────────────────────
 * SVG tabanlı DFA durum diyagramını çizer.
 * Analiz sırasında aktif düğümü ve aktif kenarı (ok'u)
 * animasyonlu olarak vurgular.
 *
 * Özellikler:
 *  - highlightEdge(from, to) fonksiyonu mevcut.
 *    Self-loop dahil her geçiş okunu (path/line) highlight eder.
 *  - Her kenar SVG elemanına data-from ve data-to attribute'ları
 *    mevcut; böylece CSS seçici veya JS ile kolayca bulunur.
 *  - resetHighlight kenar vurgusunu sıfırlar.
 *
 * Bağımlılık: lexer.js (window.Lexer)
 * Dışa aktarım: window.DFADiagram
 */

(function (global) {
  "use strict";

  /* ── Düğüm Konumları (SVG koordinatları) ───────── */
  // Her durum için merkez x, y ve yarıçap tanımlanır
  const NODES = {
    START:    { x: 90,  y: 200, r: 38, label: "START",    sub: "start" },
    IN_ID:    { x: 270, y: 100, r: 40, label: "IN_ID",    sub: "letter/keyword" },
    IN_NUM:   { x: 270, y: 310, r: 40, label: "IN_NUM",   sub: "number" },
    IN_FLOAT: { x: 460, y: 310, r: 36, label: "IN_FLT",   sub: "decimal" },
    IN_OP:    { x: 460, y: 100, r: 40, label: "IN_OP",    sub: "operator" },
    DONE:     { x: 640, y: 200, r: 42, label: "DONE",     sub: "accept" }
  };

  /* ── Kenar (Ok) Tanımları ──────────────────────── */
  // from → to arası ok; label: üzerindeki metin; curve: eğrilik kontrol noktası
  // self: true ise kendi kendine dönen ok (self-loop)
  const EDGES = [
    // START çıkışları
    { from:"START",    to:"IN_ID",    label:"letter",       cx:170, cy:120 },
    { from:"START",    to:"IN_NUM",   label:"digit",      cx:170, cy:290 },
    { from:"START",    to:"IN_OP",    label:"operator",         cx:270, cy:190 },

    // IN_ID self-loop ve çıkış
    { from:"IN_ID",    to:"IN_ID",    label:"letter/digit", self:true },
    { from:"IN_ID",    to:"DONE",     label:"other",      cx:450, cy:140 },

    // IN_NUM geçişleri
    { from:"IN_NUM",   to:"IN_NUM",   label:"digit",      self:true },
    { from:"IN_NUM",   to:"IN_FLOAT", label:".",           cx:360, cy:330 },
    { from:"IN_NUM",   to:"DONE",     label:"other",      cx:450, cy:270 },

    // IN_FLOAT çıkışı
    { from:"IN_FLOAT", to:"IN_FLOAT", label:"digit",      self:true },
    { from:"IN_FLOAT", to:"DONE",     label:"other",      cx:550, cy:260 },

    // IN_OP self-loop ve çıkış
    { from:"IN_OP",    to:"IN_OP",    label:"operator",         self:true },
    { from:"IN_OP",    to:"DONE",     label:"other",      cx:550, cy:140 },
  ];

  /* ── Renk paleti (One Dark) ───────────────────── */
  const COLORS = {
    START:    { fill:"#0c1e3a", stroke:"#185fa5", text:"#61afef" },
    IN_ID:    { fill:"#1a1200", stroke:"#6b5000", text:"#e5c07b" },
    IN_NUM:   { fill:"#1a0e00", stroke:"#854f0b", text:"#d19a66" },
    IN_FLOAT: { fill:"#1a0a1a", stroke:"#534ab7", text:"#c678dd" },
    IN_OP:    { fill:"#001a1a", stroke:"#0f6e56", text:"#56b6c2" },
    DONE:     { fill:"#0a1a0a", stroke:"#3b6d11", text:"#98c379" },
    DEFAULT:  { fill:"#21252b", stroke:"#3a3f4b", text:"#abb2bf" }
  };

  /* ── Renk sabitleri ────────────────────────────── */
  const ACTIVE_NODE_STROKE = "#61afef";   // aktif düğüm kenarlık rengi
  const ACTIVE_EDGE_STROKE = "#61afef";   // aktif ok rengi
  const ACTIVE_EDGE_WIDTH  = 2.5;         // aktif ok genişliği
  const IDLE_EDGE_STROKE   = "#4b5263";   // normal ok rengi
  const IDLE_EDGE_WIDTH    = 1.5;         // normal ok genişliği

  const SVG_W = 750;
  const SVG_H = 420;

  /* ── SVG Yardımcıları ──────────────────────────── */

  /** Boş SVG element oluşturur */
  function svgEl(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }

  /** İki nokta arasındaki açıyı hesaplar (ok yönü için) */
  function angle(x1, y1, x2, y2) {
    return Math.atan2(y2 - y1, x2 - x1);
  }

  /** Çember üzerindeki noktayı döndürür (ok başlangıç/bitiş için) */
  function circlePoint(cx, cy, r, ang) {
    return { x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) };
  }

  /* ── SVG Diyagramını Çiz ───────────────────────── */
  function buildSVG() {
    const svg = svgEl("svg", {
      viewBox: `0 0 ${SVG_W} ${SVG_H}`,
      width: SVG_W,
      height: SVG_H
    });

    /* Defs: ok başı marker tanımları
       Normal ve aktif (highlight) olmak üzere iki ayrı marker var */
    const defs = svgEl("defs", {});
    defs.innerHTML = `
      <marker id="arrowhead" viewBox="0 0 10 10" refX="9" refY="5"
              markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M1 1L9 5L1 9" fill="none"
              stroke="${IDLE_EDGE_STROKE}" stroke-width="1.5"
              stroke-linecap="round" stroke-linejoin="round"/>
      </marker>
      <marker id="arrowhead-active" viewBox="0 0 10 10" refX="9" refY="5"
              markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M1 1L9 5L1 9" fill="none"
              stroke="${ACTIVE_EDGE_STROKE}" stroke-width="1.5"
              stroke-linecap="round" stroke-linejoin="round"/>
      </marker>`;
    svg.appendChild(defs);

    /* Başlangıç oku (▶ → START) */
    const startArrow = svgEl("line", {
      x1: 30, y1: NODES.START.y,
      x2: NODES.START.x - NODES.START.r - 2, y2: NODES.START.y,
      stroke: "#7f848e", "stroke-width": 1.5,
      "marker-end": "url(#arrowhead)"
    });
    svg.appendChild(startArrow);

    /* Kenarları (okları) çiz */
    for (const edge of EDGES) {
      // data-from ve data-to attribute'ları: highlightEdge'nin hedefi bulması için
      const g = svgEl("g", {
        class:      `edge edge-${edge.from}-${edge.to}`,
        "data-from": edge.from,
        "data-to":   edge.to
      });
      const fn = NODES[edge.from];
      const tn = NODES[edge.to];

      if (edge.self) {
        /* ── Self-loop: kendi üstüne dönen ok ── */
        const lx = fn.x;
        const ly = fn.y - fn.r - 2;

        // Self-loop path'i: üst kısmına küçük yay çizer
        const path = svgEl("path", {
          d: `M ${lx - 18} ${ly} C ${lx - 30} ${ly - 38} ${lx + 30} ${ly - 38} ${lx + 18} ${ly}`,
          fill: "none",
          stroke: IDLE_EDGE_STROKE,
          "stroke-width": IDLE_EDGE_WIDTH,
          "marker-end": "url(#arrowhead)"
        });

        // Self-loop etiketi: yayın üstünde
        const lbl = svgEl("text", {
          x: lx, y: ly - 34,
          "text-anchor": "middle",
          "font-family": "var(--font-mono,'Consolas',monospace)",
          "font-size": 10,
          fill: "#7f848e"
        });
        lbl.textContent = edge.label;

        g.appendChild(path);
        g.appendChild(lbl);

      } else if (edge.cx !== undefined) {
        /* ── Eğri ok: quadratic bezier ── */
        const ang1 = angle(fn.x, fn.y, edge.cx, edge.cy);
        const ang2 = angle(edge.cx, edge.cy, tn.x, tn.y);
        const p1   = circlePoint(fn.x, fn.y, fn.r + 2, ang1);
        const p2   = circlePoint(tn.x, tn.y, tn.r + 2, ang2 + Math.PI);

        const path = svgEl("path", {
          d: `M ${p1.x} ${p1.y} Q ${edge.cx} ${edge.cy} ${p2.x} ${p2.y}`,
          fill: "none",
          stroke: IDLE_EDGE_STROKE,
          "stroke-width": IDLE_EDGE_WIDTH,
          "marker-end": "url(#arrowhead)"
        });

        // Ok etiketi: bezier eğrisinin ortasına yakın
        const mx = 0.25 * p1.x + 0.5 * edge.cx + 0.25 * p2.x;
        const my = 0.25 * p1.y + 0.5 * edge.cy + 0.25 * p2.y;
        const lbl = svgEl("text", {
          x: mx, y: my - 5,
          "text-anchor": "middle",
          "font-family": "var(--font-mono,'Consolas',monospace)",
          "font-size": 10,
          fill: "#7f848e"
        });
        lbl.textContent = edge.label;

        g.appendChild(path);
        g.appendChild(lbl);

      } else {
        /* ── Düz ok ── */
        const ang = angle(fn.x, fn.y, tn.x, tn.y);
        const p1  = circlePoint(fn.x, fn.y, fn.r + 2, ang);
        const p2  = circlePoint(tn.x, tn.y, tn.r + 2, ang + Math.PI);
        const line = svgEl("line", {
          x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
          stroke: IDLE_EDGE_STROKE,
          "stroke-width": IDLE_EDGE_WIDTH,
          "marker-end": "url(#arrowhead)"
        });
        g.appendChild(line);
      }

      svg.appendChild(g);
    }

    /* Düğümleri çiz */
    for (const [name, n] of Object.entries(NODES)) {
      const col = COLORS[name] || COLORS.DEFAULT;
      const g = svgEl("g", {
        class: `dfa-node node-${name}`,
        style: "cursor:pointer",
        "data-state": name
      });

      /* Dış çember */
      const circle = svgEl("circle", {
        cx: n.x, cy: n.y, r: n.r,
        fill: col.fill,
        stroke: col.stroke,
        "stroke-width": 1.5
      });
      g.appendChild(circle);

      /* DONE durumu için iç çember (kabul durumu gösterimi) */
      if (name === "DONE") {
        const inner = svgEl("circle", {
          cx: n.x, cy: n.y, r: n.r - 7,
          fill: "none", stroke: col.stroke, "stroke-width": 1
        });
        g.appendChild(inner);
      }

      /* Ana etiket */
      const label = svgEl("text", {
        x: n.x, y: n.sub ? n.y - 6 : n.y + 5,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-family": "var(--font-mono,'Consolas',monospace)",
        "font-size": 13,
        "font-weight": 600,
        fill: col.text
      });
      label.textContent = n.label;
      g.appendChild(label);

      /* Alt etiket */
      if (n.sub) {
        const sub = svgEl("text", {
          x: n.x, y: n.y + 11,
          "text-anchor": "middle",
          "dominant-baseline": "central",
          "font-family": "var(--font-mono,'Consolas',monospace)",
          "font-size": 9,
          fill: "#7f848e"
        });
        sub.textContent = n.sub;
        g.appendChild(sub);
      }

      /* Tıklama olayı: bilgi göster */
      g.addEventListener("click", () => showNodeInfo(name));

      svg.appendChild(g);
    }

    return svg;
  }

  /* ── Düğüm Vurgulama Animasyonu ────────────────── */
  // Analiz sırasında aktif durumu parlak kenarla gösterir
  let lastActiveNode = null;

  /**
   * Belirtilen DFA düğümünü SVG üzerinde vurgular.
   * Önceki düğümün stilini geri yükler.
   * @param {string} stateName — vurgulanacak durum adı
   */
  function highlightNode(stateName) {
    // Önceki aktif düğümü sıfırla
    if (lastActiveNode) {
      const prev = document.querySelector(`.node-${lastActiveNode} circle`);
      if (prev) {
        const col = COLORS[lastActiveNode] || COLORS.DEFAULT;
        prev.setAttribute("stroke", col.stroke);
        prev.setAttribute("stroke-width", 1.5);
        prev.setAttribute("fill", col.fill);
      }
    }

    // Yeni aktif düğümü vurgula
    const node = document.querySelector(`.node-${stateName} circle`);
    if (node) {
      node.setAttribute("stroke", ACTIVE_NODE_STROKE);
      node.setAttribute("stroke-width", 3);
      node.setAttribute("fill", "#1a2a3a");
    }

    lastActiveNode = stateName;
  }

  /* ── Kenar (Ok) Vurgulama ──────────────────────── */
  // Aktif geçişin ok'unu (from → to) parlak renkle gösterir.
  // Self-loop (from === to) için de çalışır.
  let lastActiveEdge = null; // { from, to } — son vurgulanan kenar

  /**
   * Belirtilen geçiş kenarını (ok) SVG üzerinde vurgular.
   * Önceki kenarın stilini geri yükler.
   * @param {string} from — kaynak durum
   * @param {string} to   — hedef durum
   */
  function highlightEdge(from, to) {
    // Önceki aktif kenarı sıfırla
    if (lastActiveEdge) {
      resetEdgeStyle(lastActiveEdge.from, lastActiveEdge.to);
    }

    // from/to tanımsızsa (ör. reset sonrası) sadece sıfırla
    if (!from || !to) {
      lastActiveEdge = null;
      return;
    }

    // Hedef kenar grubunu bul: data-from ve data-to eşleşmesi
    const g = document.querySelector(`.edge[data-from="${from}"][data-to="${to}"]`);
    if (!g) {
      lastActiveEdge = null;
      return;
    }

    // Grup içindeki path veya line elemanını vurgula
    const pathEl = g.querySelector("path, line");
    if (pathEl) {
      pathEl.setAttribute("stroke", ACTIVE_EDGE_STROKE);
      pathEl.setAttribute("stroke-width", ACTIVE_EDGE_WIDTH);
      // Aktif ok başı marker'ına geç
      pathEl.setAttribute("marker-end", "url(#arrowhead-active)");
    }

    // Etiket metnini de aydınlat
    const textEl = g.querySelector("text");
    if (textEl) textEl.setAttribute("fill", ACTIVE_EDGE_STROKE);

    lastActiveEdge = { from, to };
  }

  /**
   * Belirtilen kenarı normal (idle) stiline döndürür.
   * @param {string} from
   * @param {string} to
   */
  function resetEdgeStyle(from, to) {
    const g = document.querySelector(`.edge[data-from="${from}"][data-to="${to}"]`);
    if (!g) return;

    const pathEl = g.querySelector("path, line");
    if (pathEl) {
      pathEl.setAttribute("stroke", IDLE_EDGE_STROKE);
      pathEl.setAttribute("stroke-width", IDLE_EDGE_WIDTH);
      pathEl.setAttribute("marker-end", "url(#arrowhead)");
    }

    const textEl = g.querySelector("text");
    if (textEl) textEl.setAttribute("fill", "#7f848e");
  }

  /* ── Düğüme Tıklandığında Bilgi Göster ─────────── */
  function showNodeInfo(name) {
    const info = {
      START:    "Start state. Reading of every token begins here.",
      IN_ID:    "Identifier-reading state. It remains here while letters or digits are read. When the identifier ends, it produces a KEYWORD or IDENTIFIER token.",
      IN_NUM:   "Integer-reading state. It remains here while digits are read. When a decimal point is encountered, it moves to IN_FLOAT'a geçer.",
      IN_FLOAT: "Floating-point number-reading state. It continues while digits are read and produces a FLOAT token when the number ends.",
      IN_OP:    "Operator-reading state. It reads operators such as +, -, *, /, <, >, =, and ==.",
      DONE:     "Accepting state. The token has been successfully generated. The automaton returns to START'a dönülür."
    };
    alert(`[${name}]\n\n${info[name] || "Unknown state."}`);
  }

  /* ── Geçiş Tablosunu Doldur ────────────────────── */
  function buildTransitionTable() {
    const tbl = document.getElementById("transition-table");
    if (!tbl) return;

    // Tüm karakter sınıfları (sütun başlıkları)
    const charClasses = ["LETTER", "DIGIT", "DOT", "OP", "LPAREN", "RPAREN",
                         "LBRACE", "RBRACE", "SEMI", "COMMA"];

    // Durumlar (satırlar)
    const states = ["START", "IN_ID", "IN_NUM", "IN_FLOAT", "IN_OP"];

    // Başlık satırı
    let html = "<thead><tr><th>State \\ Input</th>";
    for (const cc of charClasses) html += `<th>${cc}</th>`;
    html += "</tr></thead><tbody>";

    // Her durum için bir satır
    for (const state of states) {
      html += `<tr><td class="cell-state">${state}</td>`;
      for (const cc of charClasses) {
        const next = Lexer.TRANSITIONS[state]?.[cc];
        if (next) {
          html += `<td class="cell-next">${next}</td>`;
        } else if (["LPAREN","RPAREN","LBRACE","RBRACE","SEMI","COMMA"].includes(cc)) {
          html += `<td class="cell-none" title="Single-character token">tok</td>`;
        } else {
          html += `<td class="cell-none">—</td>`;
        }
      }
      html += "</tr>";
    }

    html += "</tbody>";
    tbl.innerHTML = html;
  }

  /* ── Geçiş Tablosunda Aktif Satırı Vurgula ─────── */
  function highlightTableRow(stateName) {
    document.querySelectorAll("#transition-table tr").forEach(r => r.classList.remove("row-active"));
    const rows   = document.querySelectorAll("#transition-table tbody tr");
    const states = ["START", "IN_ID", "IN_NUM", "IN_FLOAT", "IN_OP"];
    const idx    = states.indexOf(stateName);
    if (idx >= 0 && rows[idx]) rows[idx].classList.add("row-active");
  }

  /* ── Tüm Vurgulamaları Sıfırla ─────────────────── */
  function resetHighlight() {
    // Düğüm sıfırlama
    highlightNode("START");

    // Kenar sıfırlama — lastActiveEdge varsa geri yükle
    if (lastActiveEdge) {
      resetEdgeStyle(lastActiveEdge.from, lastActiveEdge.to);
      lastActiveEdge = null;
    }

    // Tablo satır vurgusunu kaldır
    document.querySelectorAll("#transition-table tr").forEach(r => r.classList.remove("row-active"));
  }

  /* ── Başlatma ──────────────────────────────────── */
  function init() {
    const container = document.getElementById("dfa-svg-container");
    if (container) container.appendChild(buildSVG());
    buildTransitionTable();
  }

  /* ── Dışa Aktarım ──────────────────────────────── */
  global.DFADiagram = {
    init,
    highlightNode,
    highlightEdge,    // YENİ: kenar (ok) vurgulama
    highlightTableRow,
    resetHighlight
  };

})(window);
