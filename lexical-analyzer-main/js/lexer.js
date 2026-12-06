/**
 * lexer.js — DFA Tabanlı Lexical Analyzer Motoru
 * ─────────────────────────────────────────────────
 * Bu dosya tamamen UI'dan bağımsızdır.
 * Dışa aktarılan tek obje: window.Lexer
 *
 * Kullanım:
 *   const { tokens, steps } = Lexer.analyze("int x = 5;");
 */

(function (global) {
  "use strict";

  /* ── Anahtar Kelimeler ─────────────────────────── */
  const KEYWORDS = new Set([
    "if", "else", "while", "for", "return",
    "int", "float", "string", "bool",
    "true", "false", "print"
  ]);

  /* ── DFA Durum Tanımları ───────────────────────── */
  // Her durum bir string sabittir.
  const S = {
    START:    "START",
    IN_ID:    "IN_ID",      // identifier / keyword okuma
    IN_NUM:   "IN_NUM",     // tam sayı okuma
    IN_FLOAT: "IN_FLOAT",   // ondalık sayı okuma
    IN_OP:    "IN_OP",      // operatör okuma
    DONE:     "DONE",       // kabul durumu
    ERROR:    "ERROR"       // hata durumu
  };

  /**
   * Bir karakteri karakter sınıfına çevirir.
   * Döndürülen sınıflar DFA geçiş tablosunun anahtarlarıdır.
   */
  function classifyChar(ch) {
    if (/[a-zA-Z_]/.test(ch)) return "LETTER";   // harf veya alt çizgi
    if (/[0-9]/.test(ch))     return "DIGIT";    // rakam
    if (ch === ".")            return "DOT";      // ondalık nokta
    if (/[+\-*/<>=!&|]/.test(ch)) return "OP";   // operatör karakteri
    if (ch === "(")  return "LPAREN";
    if (ch === ")")  return "RPAREN";
    if (ch === "{")  return "LBRACE";
    if (ch === "}")  return "RBRACE";
    if (ch === ";")  return "SEMI";
    if (ch === ",")  return "COMMA";
    if (/\s/.test(ch)) return "WS";              // boşluk (DFA'ya girmez)
    return "UNKNOWN";
  }

  /**
   * DFA Geçiş Tablosu
   * Format: { [mevcutDurum]: { [karakterSınıfı]: sonrakiDurum } }
   *
   * Dikkat: Boşluklar (WS) bu tabloya girmez; tokenizer döngüsünde
   * önceden filtrelenir.
   */
  const TRANSITIONS = {
    [S.START]: {
      LETTER: S.IN_ID,
      DIGIT:  S.IN_NUM,
      OP:     S.IN_OP
    },
    [S.IN_ID]: {
      LETTER: S.IN_ID,   // harf geldikçe IN_ID'de kal
      DIGIT:  S.IN_ID    // rakam da identifier'ın parçası olabilir
    },
    [S.IN_NUM]: {
      DIGIT: S.IN_NUM,   // rakam geldikçe IN_NUM'da kal
      DOT:   S.IN_FLOAT  // nokta görününce float'a geç
    },
    [S.IN_FLOAT]: {
      DIGIT: S.IN_FLOAT  // ondalık kısımda rakam geldikçe devam
    },
    [S.IN_OP]: {
      OP: S.IN_OP        // >=, ==, != gibi çift karakterli operatörler için
    }
  };

  /**
   * Kabul durumları ve her birinde hangi token türü üretileceği.
   * Fonksiyon olarak tanımlandı → lexeme'e göre KEYWORD/IDENTIFIER ayrımı yapılır.
   */
  const ACCEPT = {
    [S.IN_ID]:    (lex) => KEYWORDS.has(lex) ? "KEYWORD" : "IDENTIFIER",
    [S.IN_NUM]:   ()    => "NUMBER",
    [S.IN_FLOAT]: ()    => "FLOAT",
    [S.IN_OP]:    (lex) => lex === "=" ? "ASSIGN" : "OPERATOR"
  };

  /**
   * Tek karakter → token türü eşlemesi.
   * Bu karakterler DFA'ya girmez, doğrudan token üretilir.
   */
  const SINGLE_CHAR = {
    LPAREN: "LPAREN",
    RPAREN: "RPAREN",
    LBRACE: "LBRACE",
    RBRACE: "RBRACE",
    SEMI:   "SEMICOLON",
    COMMA:  "COMMA"
  };

  /* ── Token Nesne Fabrikası ─────────────────────── */
  function makeToken(type, lexeme, line, col) {
    return { type, lexeme, line, col };
  }

  /* ── Adım Nesnesi Fabrikası ────────────────────── */
  // Adımlar, animasyon ve log için kullanılır.
  function makeStep(kind, char, fromState, toState, lexeme, tokenType, note, line, col) {
    return { kind, char, fromState, toState, lexeme, tokenType, note, line, col };
  }

  /**
   * Ana tokenizer fonksiyonu.
   *
   * @param {string} source — Analiz edilecek kaynak kodu
   * @returns {{ tokens: Token[], steps: Step[] }}
   *   tokens: Üretilen token listesi
   *   steps:  DFA animasyonu için adım listesi
   */
  function analyze(source) {
    const tokens = [];   // üretilen tokenlar
    const steps  = [];   // animasyon adımları

    let i    = 0;        // kaynak içindeki mevcut konum
    let line = 1;        // mevcut satır numarası
    let col  = 1;        // mevcut sütun numarası

    /* ── Ana Okuma Döngüsü ───────────────────────── */
    while (i < source.length) {
      const ch = source[i];
      const cc = classifyChar(ch);

      /* Boşluk karakterleri: DFA'ya sokmadan atla */
      if (cc === "WS") {
        steps.push(makeStep(
          "skip", ch === "\n" ? "\\n" : ch === "\t" ? "\\t" : "·",
          S.START, S.START, "", null,
          "Boşluk atlandı → DFA'ya girmiyor (ε yok)",
          line, col
        ));
        if (ch === "\n") { line++; col = 1; } else col++;
        i++;
        continue;
      }

      /* Tek karakterli tokenlar (parantez, süslü parantez vb.)
         Bunlar için DFA geçişi yapılmaz, direkt token üretilir */
      if (SINGLE_CHAR[cc]) {
        const tok = makeToken(SINGLE_CHAR[cc], ch, line, col);
        tokens.push(tok);
        steps.push(makeStep(
          "token", ch, S.START, S.DONE, ch, tok.type,
          `Tek karakter → ${tok.type}`,
          line, col
        ));
        col++; i++;
        continue;
      }

      /* Bilinmeyen karakter */
      if (cc === "UNKNOWN") {
        const tok = makeToken("UNKNOWN", ch, line, col);
        tokens.push(tok);
        steps.push(makeStep(
          "token", ch, S.START, S.ERROR, ch, "UNKNOWN",
          `Bilinmeyen karakter: '${ch}'`,
          line, col
        ));
        col++; i++;
        continue;
      }

      /* ── DFA ile Token Okuma ─────────────────────
         START durumundan başlayarak karakter karakter ilerle,
         geçiş yoksa dur ve kabul durumunu kontrol et */
      let state      = S.START;
      let lexeme     = "";
      const startCol = col;
      const startLn  = line;

      while (i < source.length) {
        const c2  = source[i];
        const cc2 = classifyChar(c2);

        // Boşluk veya tanımsız geçiş → token bitti, dur
        if (cc2 === "WS" || cc2 === "UNKNOWN") break;
        if (SINGLE_CHAR[cc2]) break;  // tek char token sınırı

        const nextState = TRANSITIONS[state]?.[cc2];

        if (!nextState) break;  // geçiş yok → dur

        // Geçiş adımını kaydet (animasyon için)
        steps.push(makeStep(
          "step", c2, state, nextState, lexeme + c2, null,
          `${state} + ${cc2} → ${nextState}`,
          line, col
        ));

        // Durumu güncelle
        state   = nextState;
        lexeme += c2;
        col++;
        i++;
      }

      /* Kabul durumu kontrolü */
      if (state in ACCEPT) {
        const type = ACCEPT[state](lexeme);
        const tok  = makeToken(type, lexeme, startLn, startCol);
        tokens.push(tok);
        steps.push(makeStep(
          "token", "", state, S.DONE, lexeme, type,
          `✓ Token üretildi → ${type}: "${lexeme}"`,
          startLn, startCol
        ));
      } else if (lexeme.length > 0) {
        // Geçiş yapıldı ama kabul durumuna gelinmedi
        const tok = makeToken("UNKNOWN", lexeme, startLn, startCol);
        tokens.push(tok);
        steps.push(makeStep(
          "token", "", state, S.ERROR, lexeme, "UNKNOWN",
          `Hata: kabul durumu yok → "${lexeme}"`,
          startLn, startCol
        ));
      } else {
        // Hiç geçiş yapılamadı (START'ta takıldı)
        const tok = makeToken("UNKNOWN", ch, startLn, startCol);
        tokens.push(tok);
        steps.push(makeStep(
          "token", ch, S.START, S.ERROR, ch, "UNKNOWN",
          `Hata: geçiş yok → '${ch}'`,
          startLn, startCol
        ));
        i++; col++;
      }
    }

    /* Kaynak kod bitti → EOF token ekle */
    tokens.push(makeToken("EOF", "EOF", line, col));
    steps.push(makeStep(
      "token", "", S.START, S.DONE, "EOF", "EOF",
      "Analiz tamamlandı → EOF",
      line, col
    ));

    return { tokens, steps };
  }

  /* ── Dışa Aktarım ──────────────────────────────── */
  // window.Lexer üzerinden diğer dosyalara erişim sağlanır
  global.Lexer = {
    analyze,
    KEYWORDS,
    TRANSITIONS,
    ACCEPT,
    SINGLE_CHAR,
    STATES: S,
    classifyChar
  };

})(window);
