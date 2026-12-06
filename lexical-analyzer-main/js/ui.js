/**
 * ui.js — Kullanıcı Arayüzü Kontrolcüsü
 * ─────────────────────────────────────────────────────
 * Tüm DOM olaylarını, sekme yönetimini, animasyon döngüsünü
 * ve dosya okuma işlemlerini yönetir.
 *
 * Özellikler:
 *  - Analyze butonu çalışırken "⏸ Pause"a dönüşür,
 *    duraklatılınca tekrar "▶ Analyze" olur (toggle mekanizması).
 *  - "Adım Adım" butonu kaldırıldı; yerine "◀ Back" ve "Next ▶"
 *    butonları mevcut. Manuel adım modunda her iki yönde de gezinti
 *    mümkündür (geri adım snapshot listesiyle sağlanır).
 *  - DFA sekmesindeki alt araç çubuğu (dfa-toolbar) da aynı
 *    playback fonksiyonlarını tetikler; iki çubuk her zaman senkron.
 *
 * Bağımlılıklar (bu sıraya göre yüklenmeli):
 *   1. lexer.js      → window.Lexer
 *   2. dfa-diagram.js → window.DFADiagram
 *   3. stats.js      → window.Stats
 */

(function () {
  "use strict";

  /* ── Token Renk Stilleri ───────────────────────── */
  // Chip bileşenine CSS sınıfı eklenir; renk style.css'te tanımlıdır
  const TOKEN_CLASS = {
    KEYWORD:    "tok-KEYWORD",
    IDENTIFIER: "tok-IDENTIFIER",
    NUMBER:     "tok-NUMBER",
    FLOAT:      "tok-FLOAT",
    OPERATOR:   "tok-OPERATOR",
    ASSIGN:     "tok-ASSIGN",
    LPAREN:     "tok-LPAREN",
    RPAREN:     "tok-RPAREN",
    LBRACE:     "tok-LBRACE",
    RBRACE:     "tok-RBRACE",
    SEMICOLON:  "tok-SEMICOLON",
    COMMA:      "tok-COMMA",
    UNKNOWN:    "tok-UNKNOWN",
    EOF:        "tok-EOF"
  };

  /* ── Uygulama Durumu ───────────────────────────── */
  let allTokens    = [];   // son analizin token listesi
  let allSteps     = [];   // son analizin adım listesi
  let stepIndex    = 0;    // adım adım modunda mevcut pozisyon
  let snapshots    = [];   // geri adım için DOM anlık görüntüleri
  let animTimer    = null; // setInterval referansı (otomatik analiz)
  let isRunning    = false;  // animasyon aktif mi?
  let isPaused     = false;  // duraklatıldı mı (veriler hazır ama timer yok)?
  let isStepMode   = false;  // manuel adım modunda mıyız?

  /* ── DOM Referansları ──────────────────────────── */
  const $ = id => document.getElementById(id);

  const srcEditor    = $("source-editor");
  const lineNumbers  = $("line-numbers");
  const btnAnalyze   = $("btn-analyze");
  const btnBack      = $("btn-back");        // yeni: geri adım
  const btnForward   = $("btn-forward");     // yeni: ileri adım
  const btnReset     = $("btn-reset");
  const btnLoadFile  = $("btn-load-file");
  const fileInput    = $("file-input");
  const btnClearEd   = $("btn-clear-editor");
  const btnExportJSON= $("btn-export-json");
  const btnClearLog  = $("btn-clear-log");
  const speedSlider  = $("speed-slider");
  const speedLabel   = $("speed-label");
  const progressFill = $("progress-fill");
  const tokenChips   = $("token-chips");
  const stepLog      = $("step-log");
  const stState      = $("st-state");
  const stChar       = $("st-char");
  const stLexeme     = $("st-lexeme");
  const stToken      = $("st-token");
  const tokenCount   = $("token-count");

  /* DFA sekmesindeki aynı işlevi gören araç çubuğu elemanları */
  const dfaBtnAnalyze = $("dfa-btn-analyze");
  const dfaBtnBack    = $("dfa-btn-back");
  const dfaBtnForward = $("dfa-btn-forward");
  const dfaBtnReset   = $("dfa-btn-reset");
  const dfaSpeedSlider= $("dfa-speed-slider");
  const dfaSpeedLabel = $("dfa-speed-label");
  const dfaProgressFill=$("dfa-progress-fill");

  /* ══════════════════════════════════════════════
     SEKME YÖNETİMİ
  ══════════════════════════════════════════════ */

  /**
   * Sekme değiştirme fonksiyonu.
   * @param {string} name — "editor" | "dfa" | "stats"
   */
  function switchTab(name) {
    // Tüm sekme butonlarını ve içeriklerini sıfırla
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(s => s.classList.remove("active"));

    // Seçilen sekmeyi aktif et
    const btn = document.querySelector(`.tab-btn[data-tab="${name}"]`);
    const sec = $(`tab-${name}`);
    if (btn) btn.classList.add("active");
    if (sec) sec.classList.add("active");

    // İstatistik sekmesi açılınca güncel veriyle yenile
    if (name === "stats" && allTokens.length > 0) {
      Stats.render(allTokens);
    }
  }

  // Sekme butonlarına tıklama olaylarını bağla
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  /* ══════════════════════════════════════════════
     EDİTÖR — SATIR NUMARALARI
  ══════════════════════════════════════════════ */

  /**
   * Editördeki satır sayısına göre satır numaralarını günceller.
   */
  function updateLineNumbers() {
    const lines = srcEditor.value.split("\n").length;
    lineNumbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n");
  }

  srcEditor.addEventListener("input",  updateLineNumbers);
  srcEditor.addEventListener("scroll", () => {
    // Satır numaralarının scroll pozisyonunu editörle senkronize et
    lineNumbers.scrollTop = srcEditor.scrollTop;
  });

  // Tab tuşunu 4 boşluk olarak ekle (editör deneyimi için)
  srcEditor.addEventListener("keydown", e => {
    if (e.key === "Tab") {
      e.preventDefault();
      const s = srcEditor.selectionStart;
      const v = srcEditor.value;
      srcEditor.value = v.slice(0, s) + "    " + v.slice(srcEditor.selectionEnd);
      srcEditor.selectionStart = srcEditor.selectionEnd = s + 4;
      updateLineNumbers();
    }
  });

  /* ══════════════════════════════════════════════
     DOSYADAN VERİ OKUMA
  ══════════════════════════════════════════════ */

  // Dosya Aç butonuna tıklandığında gizli input'u tetikle
  btnLoadFile.addEventListener("click", () => fileInput.click());

  /**
   * Seçilen dosyayı okur.
   * .txt → düz metin olarak yükler
   * .json → { "source": "..." } formatını destekler
   */
  fileInput.addEventListener("change", e => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();

    reader.onload = ev => {
      const content = ev.target.result;

      try {
        if (file.name.endsWith(".json")) {
          // JSON formatı: { "source": "kod buraya" }
          const parsed = JSON.parse(content);
          srcEditor.value = typeof parsed === "string"
            ? parsed
            : (parsed.source || JSON.stringify(parsed, null, 2));
        } else {
          // Düz metin (.txt veya diğerleri)
          srcEditor.value = content;
        }
        updateLineNumbers();
        showToast(`✓ File loaded: ${file.name}`);
      } catch {
        showToast("⚠ JSON parsing error. Loaded as plain text.");
        srcEditor.value = content;
        updateLineNumbers();
      }
    };

    reader.onerror = () => showToast("✗ Could not read the file.");
    reader.readAsText(file, "UTF-8");

    // Aynı dosyayı tekrar seçebilmek için input'u sıfırla
    fileInput.value = "";
  });

  /* ══════════════════════════════════════════════
     ANALİZ MOTORu
  ══════════════════════════════════════════════ */

  /**
   * Lexer'ı çalıştırıp adım listesini hazırlar.
   * Analiz verisi zaten hazırsa (duraklatılmış mod) tekrar çalıştırmaz.
   * @returns {boolean} hazırlık başarılı mı?
   */
  function prepareAnalysis() {
    if (allSteps.length > 0) return true; // zaten hazır

    const source = srcEditor.value;
    if (!source.trim()) {
      showToast("⚠ Please enter source code to analyze.");
      return false;
    }

    resetState(false);

    const result = Lexer.analyze(source);
    allTokens = result.tokens;
    allSteps  = result.steps;
    stepIndex = 0;
    snapshots = []; // geri adım geçmişini temizle

    const realCount = allTokens.filter(t => t.type !== "EOF").length;
    tokenCount.textContent = `${realCount} token`;
    tokenChips.innerHTML = "";

    return true;
  }

  /**
   * Analyze / Pause toggle fonksiyonu.
   * - Çalışmıyorsa: analizi başlatır (veya devam ettirir).
   * - Çalışıyorsa: duraklatır (timer durdurulur, veri korunur).
   */
  function toggleAnalysis() {
    if (isRunning) {
      // ── DURAKLAT ──────────────────────────────────
      pauseAnalysis();
    } else {
      // ── BAŞLAT / DEVAM ET ──────────────────────────
      if (!prepareAnalysis()) return;
      isStepMode = false;
      resumeAnalysis();
    }
  }

  /**
   * Animasyon timer'ını başlatır veya yeniden başlatır.
   * Hız kaydırıcısından mevcut hızı okur.
   */
  function resumeAnalysis() {
    if (stepIndex >= allSteps.length) {
      showToast("Analysis is already complete. Please reset.");
      return;
    }

    isRunning = true;
    isPaused  = false;
    updateAnalyzeButtons("pause"); // butonu "Pause" moduna al

    const speed = parseInt(speedSlider.value);
    animTimer = setInterval(() => {
      if (stepIndex >= allSteps.length) {
        // Animasyon bitti
        clearInterval(animTimer);
        animTimer = null;
        isRunning = false;
        isPaused  = false;
        updateAnalyzeButtons("start"); // butonu "Analyze" moduna geri al
        const realCount = allTokens.filter(t => t.type !== "EOF").length;
        showToast(`✓ Analiz tamamlandı — ${realCount} tokens generated.`);
        return;
      }
      saveSnapshot();         // geri adım için anlık görüntü kaydet
      applyStep(allSteps[stepIndex]);
      stepIndex++;
    }, speed);
  }

  /**
   * Animasyonu durdurur; veriler ve konum korunur.
   */
  function pauseAnalysis() {
    if (animTimer) { clearInterval(animTimer); animTimer = null; }
    isRunning = false;
    isPaused  = true;
    updateAnalyzeButtons("start"); // butonu tekrar "Analyze" yap
    showToast("⏸ Paused. Press Analyze'e basın.");
  }

  /**
   * Her iki araç çubuğundaki Analyze butonlarını senkron günceller.
   * @param {"start"|"pause"} mode
   */
  function updateAnalyzeButtons(mode) {
    if (mode === "pause") {
      if (btnAnalyze)   { btnAnalyze.textContent   = "⏸ Pause"; btnAnalyze.classList.add("btn-paused"); }
      if (dfaBtnAnalyze){ dfaBtnAnalyze.textContent = "⏸ Pause"; dfaBtnAnalyze.classList.add("btn-paused"); }
    } else {
      if (btnAnalyze)   { btnAnalyze.textContent   = "▶ Analyze"; btnAnalyze.classList.remove("btn-paused"); }
      if (dfaBtnAnalyze){ dfaBtnAnalyze.textContent = "▶ Analyze"; dfaBtnAnalyze.classList.remove("btn-paused"); }
    }
  }

  /* ── Back / Next Adım ─────────────────────────── */

  /**
   * Mevcut UI durumunun basit bir anlık görüntüsünü (snapshot) kaydeder.
   * Back adım atılırken bu görüntü geri yüklenir.
   * Not: DOM tam klonlamak yerine sadece değişen alanları saklarız.
   */
  function saveSnapshot() {
    snapshots.push({
      stepIndex:      stepIndex,
      stState:        stState.textContent,
      stChar:         stChar.textContent,
      stLexeme:       stLexeme.textContent,
      stToken:        stToken.textContent,
      chipsHTML:      tokenChips.innerHTML,
      logHTML:        stepLog.innerHTML,
      progressWidth:  progressFill.style.width,
      tokenCountText: tokenCount.textContent
    });
    // Belleği sınırlı tut — son 200 adım yeterli
    if (snapshots.length > 200) snapshots.shift();
  }

  /**
   * Next adım (manuel mod).
   * Analiz verisi yoksa önce hazırlar.
   */
  function stepForward() {
    // Otomatik animasyon çalışıyorsa önce durdur
    if (isRunning) pauseAnalysis();

    if (!prepareAnalysis()) return;
    isStepMode = true;

    if (stepIndex >= allSteps.length) {
      showToast("Analysis is already complete. Please reset.");
      return;
    }

    saveSnapshot();
    applyStep(allSteps[stepIndex]);
    stepIndex++;
  }

  /**
   * Back adım (manuel mod).
   * Kaydedilmiş anlık görüntüyü geri yükler.
   */
  function stepBack() {
    // Otomatik animasyon çalışıyorsa önce durdur
    if (isRunning) pauseAnalysis();

    if (snapshots.length === 0) {
      showToast("⚠ Cannot go back any further.");
      return;
    }

    // Son snapshot'u geri yükle
    const snap = snapshots.pop();
    stepIndex            = snap.stepIndex;
    stState.textContent  = snap.stState;
    stChar.textContent   = snap.stChar;
    stLexeme.textContent = snap.stLexeme;
    stToken.textContent  = snap.stToken;
    tokenChips.innerHTML = snap.chipsHTML;
    stepLog.innerHTML    = snap.logHTML;
    progressFill.style.width = snap.progressWidth;
    tokenCount.textContent   = snap.tokenCountText;

    // DFA diyagramını snapshot'taki adıma göre güncelle
    if (stepIndex > 0) {
      const prevStep = allSteps[stepIndex - 1];
      DFADiagram.highlightNode(prevStep.toState);
      DFADiagram.highlightTableRow(prevStep.fromState);
      DFADiagram.highlightEdge(prevStep.fromState, prevStep.toState);
    } else {
      DFADiagram.resetHighlight();
    }
  }

  /**
   * Tek bir adımı DOM'a uygular.
   * DFA durumunu, log'u, chip'leri ve diyagramı günceller.
   * @param {Object} step — lexer.js'den gelen adım nesnesi
   */
  function applyStep(step) {
    /* DFA durum göstergelerini güncelle */
    stState.textContent  = step.toState  || "—";
    stChar.textContent   = step.char     || "—";
    stLexeme.textContent = step.lexeme   || "—";

    if (step.kind === "token" && step.tokenType) {
      stToken.textContent = `${step.tokenType}: "${step.lexeme}"`;
    }

    /* DFA diyagramında aktif düğümü ve ok'u vurgula */
    DFADiagram.highlightNode(step.toState);
    DFADiagram.highlightTableRow(step.fromState);
    // Self-loop dahil tüm kenar geçişlerini highlight et
    DFADiagram.highlightEdge(step.fromState, step.toState);

    /* Adım logu girişi ekle */
    const entry = document.createElement("div");
    entry.className = `log-entry log-${step.kind}`;
    if (stepIndex >= allSteps.length - 1) entry.classList.add("log-current");
    entry.textContent = `${stepIndex + 1}. ${step.note}`;
    stepLog.appendChild(entry);
    stepLog.scrollTop = stepLog.scrollHeight;

    // Log çok uzarsa başından sil
    while (stepLog.children.length > 80) stepLog.removeChild(stepLog.firstChild);

    /* Token chip ekle (sadece token üretim adımlarında) */
    if (step.kind === "token" && step.tokenType && step.tokenType !== "EOF") {
      addTokenChip(step.tokenType, step.lexeme);
    }

    /* İlerleme çubuğu — her iki çubuğu da güncelle */
    const pct = allSteps.length ? Math.round(((stepIndex + 1) / allSteps.length) * 100) : 0;
    const pctStr = pct + "%";
    progressFill.style.width = pctStr;
    if (dfaProgressFill) dfaProgressFill.style.width = pctStr;
  }

  /**
   * Token chip (renkli etiket) oluşturup token alanına ekler.
   * @param {string} type   — token türü
   * @param {string} lexeme — lexeme metni
   */
  function addTokenChip(type, lexeme) {
    const cls   = TOKEN_CLASS[type] || "tok-UNKNOWN";
    const chip  = document.createElement("span");
    chip.className  = `tok-chip ${cls} just-added`;
    chip.textContent = lexeme;
    chip.title       = type;
    tokenChips.appendChild(chip);

    // Animasyon sınıfını kaldır
    chip.addEventListener("animationend", () => chip.classList.remove("just-added"));

    // Alan görünür tutmak için scroll
    tokenChips.scrollTop = tokenChips.scrollHeight;
  }

  /* ══════════════════════════════════════════════
     SIFIRLAMA
  ══════════════════════════════════════════════ */

  /**
   * Tüm analiz durumunu ve DOM'u sıfırlar.
   * @param {boolean} clearEditor — editörü de temizle?
   */
  function resetState(clearEditor) {
    // Çalışan animasyonu durdur
    if (animTimer) { clearInterval(animTimer); animTimer = null; }
    isRunning  = false;
    isPaused   = false;
    isStepMode = false;

    // Durum değişkenlerini sıfırla
    allTokens = [];
    allSteps  = [];
    stepIndex = 0;
    snapshots = [];

    // Buton görünümünü sıfırla
    updateAnalyzeButtons("start");

    // DOM sıfırlama
    stState.textContent  = "START";
    stChar.textContent   = "—";
    stLexeme.textContent = "—";
    stToken.textContent  = "—";
    tokenCount.textContent = "0 token";
    progressFill.style.width = "0%";
    if (dfaProgressFill) dfaProgressFill.style.width = "0%";

    tokenChips.innerHTML = '<span class="placeholder-text">Analiz başlatın...</span>';
    stepLog.innerHTML    = '<span class="placeholder-text">—</span>';

    DFADiagram.resetHighlight();

    if (clearEditor) {
      srcEditor.value = "";
      updateLineNumbers();
    }
  }

  /* ══════════════════════════════════════════════
     JSON DIŞA AKTARIMI
  ══════════════════════════════════════════════ */

  /**
   * Üretilen token listesini JSON dosyası olarak indirir.
   */
  function exportJSON() {
    if (allTokens.length === 0) {
      showToast("⚠ Önce analiz yapın.");
      return;
    }

    const data = {
      meta: {
        tool:      "Lexical Analyzer — DFA Tabanlı Token Tarayıcı",
        timestamp: new Date().toISOString(),
        totalTokens: allTokens.length
      },
      tokens: allTokens
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = "tokens.json";
    a.click();
    URL.revokeObjectURL(url);

    showToast("✓ tokens.json indirildi.");
  }

  /* ══════════════════════════════════════════════
     TOAST BİLDİRİMİ
  ══════════════════════════════════════════════ */

  let toastTimer = null;

  /**
   * Ekranın altında kısa süreli bildirim gösterir.
   * @param {string} msg — gösterilecek metin
   */
  function showToast(msg) {
    const toast = $("toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
  }

  /* ══════════════════════════════════════════════
     HIZ KAYDIRICI YARDIMCISI
  ══════════════════════════════════════════════ */

  /**
   * Hız değiştiğinde timer'ı yeniden başlatır (çalışıyorsa).
   * Her iki hız kaydırıcısını da senkronize tutar.
   * @param {number} newSpeed — ms cinsinden yeni hız
   */
  function onSpeedChange(newSpeed) {
    // Her iki kaydırıcıyı ve etiketi senkronize et
    if (speedSlider)    speedSlider.value     = newSpeed;
    if (speedLabel)     speedLabel.textContent = newSpeed + "ms";
    if (dfaSpeedSlider) dfaSpeedSlider.value   = newSpeed;
    if (dfaSpeedLabel)  dfaSpeedLabel.textContent = newSpeed + "ms";

    // Animasyon çalışıyorsa yeni hızla yeniden başlat
    if (isRunning && animTimer) {
      clearInterval(animTimer);
      animTimer = setInterval(() => {
        if (stepIndex >= allSteps.length) {
          clearInterval(animTimer); animTimer = null;
          isRunning = false;
          updateAnalyzeButtons("start");
          const realCount = allTokens.filter(t => t.type !== "EOF").length;
          showToast(`✓ Analiz tamamlandı — ${realCount} tokens generated.`);
          return;
        }
        saveSnapshot();
        applyStep(allSteps[stepIndex]);
        stepIndex++;
      }, newSpeed);
    }
  }

  /* ══════════════════════════════════════════════
     OLAY DİNLEYİCİLERİ
  ══════════════════════════════════════════════ */

  // Editör sekmesi butonları
  if (btnAnalyze) btnAnalyze.addEventListener("click",    toggleAnalysis);
  if (btnBack)    btnBack.addEventListener("click",       stepBack);
  if (btnForward) btnForward.addEventListener("click",    stepForward);
  if (btnReset)   btnReset.addEventListener("click",      () => resetState(false));

  // DFA sekmesi araç çubuğu butonları — aynı fonksiyonları çağırır
  if (dfaBtnAnalyze) dfaBtnAnalyze.addEventListener("click",    toggleAnalysis);
  if (dfaBtnBack)    dfaBtnBack.addEventListener("click",       stepBack);
  if (dfaBtnForward) dfaBtnForward.addEventListener("click",    stepForward);
  if (dfaBtnReset)   dfaBtnReset.addEventListener("click",      () => resetState(false));

  // Dosya ve editör butonları
  btnClearEd.addEventListener("click",    () => resetState(true));
  btnExportJSON.addEventListener("click", exportJSON);
  btnClearLog.addEventListener("click",   () => {
    stepLog.innerHTML = '<span class="placeholder-text">—</span>';
  });

  // Hız kaydırıcıları — her ikisi de aynı fonksiyona yönlendirilir
  if (speedSlider) {
    speedSlider.addEventListener("input", () => onSpeedChange(parseInt(speedSlider.value)));
  }
  if (dfaSpeedSlider) {
    dfaSpeedSlider.addEventListener("input", () => onSpeedChange(parseInt(dfaSpeedSlider.value)));
  }

  /* ══════════════════════════════════════════════
     BAŞLATMA
  ══════════════════════════════════════════════ */

  /**
   * Sayfa yüklenince çalışır.
   * DFA diyagramını çizer, satır numaralarını hazırlar.
   */
  function init() {
    DFADiagram.init();
    updateLineNumbers();
    showToast("Uygulama hazır. Analyze butonuna tıklayın.");
  }

  // DOM tamamen yüklendikten sonra başlat
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
