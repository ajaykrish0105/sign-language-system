// ── ISL Sign Detection + Claude AI Sentence Builder ──

const SignDetection = (() => {

  let model = null;
  let isRunning = false;
  let detectionLoop = null;
  let onDetectCallback = null;

  let detectedWords = [];
  let lastSign = null;
  let sameCount = 0;
  let sentenceTimer = null;
  const CONFIRM_FRAMES = 2;
  const SENTENCE_DELAY = 1500; // 4 sec pause = build sentence

  // ── Landmark Helpers ──
  function tip(lm, f)  { return lm[[4,8,12,16,20][f]]; }
  function pip(lm, f)  { return lm[[3,7,11,15,19][f]]; }
  function dip(lm, f)  { return lm[[2,6,10,14,18][f]]; }
  function mcp(lm, f)  { return lm[[1,5,9,13,17][f]]; }

  function dist(a, b) {
    return Math.sqrt((a[0]-b[0])**2 + (a[1]-b[1])**2);
  }

  function ext(lm, f) {
    if (f === 0) return dist(tip(lm,0), mcp(lm,1)) > dist(dip(lm,0), mcp(lm,1));
    return tip(lm,f)[1] < pip(lm,f)[1] - 10;
  }

  function fingers(lm) { return [0,1,2,3,4].map(f => ext(lm,f)); }
  function count(lm)   { return fingers(lm).filter(Boolean).length; }
  function touching(lm, a, b, t=35) { return dist(tip(lm,a), tip(lm,b)) < t; }

  // ── Word Classifier ──
  function classifyWord(lm) {
    const [T, I, M, R, P] = fingers(lm);
    const n = count(lm);

    if (n === 5)                              return { sign: 'HELLO',      emoji: '👋', confidence: 0.88 };
    if (T && I && !M && !R && P)              return { sign: 'I LOVE YOU', emoji: '❤️', confidence: 0.90 };
    if (T && !I && !M && !R && !P)            return { sign: 'GOOD',       emoji: '👍', confidence: 0.87 };
    if (!T && I && M && R && P)               return { sign: 'STOP',       emoji: '✋', confidence: 0.85 };
    if (!T && I && M && R && !P)              return { sign: 'WATER',      emoji: '💧', confidence: 0.82 };
    if (!T && !I && M && !R && !P)            return { sign: 'SICK',       emoji: '🤒', confidence: 0.80 };
    if (!T && !I && !M && !R && P)            return { sign: 'ME',         emoji: '👤', confidence: 0.82 };
    if (T && !I && !M && !R && P)             return { sign: 'FRIEND',     emoji: '🤙', confidence: 0.82 };
    if (T && I && M && !R && !P && touching(lm,0,1,30)) return { sign: 'EAT', emoji: '🍽️', confidence: 0.82 };
    if (n === 0)                              return { sign: 'SORRY',      emoji: '✊', confidence: 0.78 };
    if (T && I && M && !R && !P)              return { sign: 'THANK YOU',  emoji: '🙏', confidence: 0.80 };
    if (T && I && !M && !R && !P)             return { sign: 'HOME',       emoji: '🏠', confidence: 0.80 };
    if (!T && I && M && !R && !P && touching(lm,1,2,20)) return { sign: 'YES', emoji: '✅', confidence: 0.80 };
    if (!T && I && M && !R && !P)             return { sign: 'NO',         emoji: '❌', confidence: 0.82 };
    if (!T && I && !M && !R && !P)            return { sign: 'COME',       emoji: '☝️', confidence: 0.80 };
    if (!T && I && M && R && P && touching(lm,0,1,25)) return { sign: 'MORE', emoji: '➕', confidence: 0.80 };

    return null;
  }

  function classifySign(lm) {
    const word = classifyWord(lm);
    if (word && word.confidence >= 0.75) return { ...word, category: 'word' };
    return null;
  }

  // ── Claude AI: Words → Sentence ──
  async function buildSentenceWithClaude(words) {
    if (words.length === 0) return null;

    showSentenceLoading();

    try {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 100,
          messages: [{
            role: 'user',
            content: `You are helping a non-verbal person communicate using Indian Sign Language. 
They signed these words in order: ${words.join(', ')}

Convert these signed words into ONE natural, clear English sentence that expresses what they mean.
Reply with ONLY the sentence — no explanation, no quotes, no punctuation at the end.`
          }]
        })
      });

      const data = await response.json();
      const sentence = data.content?.[0]?.text?.trim();
      return sentence || words.join(' ');
    } catch (err) {
      console.error('Claude API error:', err);
      return words.join(' ');
    }
  }

  function showSentenceLoading() {
    const banner = document.getElementById('sign-banner');
    const textEl = document.getElementById('sign-text');
    if (banner && textEl) {
      banner.classList.remove('d-none');
      textEl.innerHTML = '<span style="opacity:0.7">✨ Building sentence...</span>';
    }
  }

  // ── Add word to buffer, reset sentence timer ──
  function addWord(sign, emoji) {
    const display = emoji ? `${sign}` : sign;

    // Don't repeat same word twice in a row
    if (detectedWords.length > 0 && detectedWords[detectedWords.length-1] === sign) return;

    detectedWords.push(sign);
    if (detectedWords.length > 12) detectedWords.shift();

    // Show live word strip
    updateWordStrip();

    // Reset the sentence build timer
    clearTimeout(sentenceTimer);
    sentenceTimer = setTimeout(async () => {
      if (detectedWords.length > 0) {
        const sentence = await buildSentenceWithClaude([...detectedWords]);
        if (sentence && onDetectCallback) {
          onDetectCallback({
            sign: detectedWords[detectedWords.length - 1],
            sentence,
            words: [...detectedWords],
            confidence: 0.90,
            category: 'sentence'
          });
        }
        detectedWords = [];
        updateWordStrip();
      }
    }, SENTENCE_DELAY);
  }

  function updateWordStrip() {
    const strip = document.getElementById('word-strip');
    if (!strip) return;
    if (detectedWords.length === 0) {
      strip.innerHTML = '<span style="opacity:0.4">Sign to start...</span>';
    } else {
      strip.innerHTML = detectedWords.map((w, i) =>
        `<span class="word-chip ${i === detectedWords.length-1 ? 'active' : ''}">${w}</span>`
      ).join(' <span style="opacity:0.4">→</span> ');
    }
  }

  // ── Load Model ──
  async function loadModel() {
    try {
      console.log('Loading ISL Handpose model...');
      model = await handpose.load({
        maxContinuousChecks: 5,
        detectionConfidence: 0.75,
        iouThreshold: 0.3,
        scoreThreshold: 0.65
      });
      console.log('ISL model ready ✓');
      return true;
    } catch (err) {
      console.error('Model load failed:', err);
      return false;
    }
  }

  // ── Detection Loop ──
  async function detectFrame(videoEl) {
    if (!model || !videoEl || videoEl.readyState < 2) return null;
    try {
      const predictions = await model.estimateHands(videoEl);
      if (predictions.length > 0) return classifySign(predictions[0].landmarks);
    } catch (e) {}
    return null;
  }

  function start(videoEl, callback) {
    if (isRunning) return;
    isRunning = true;
    onDetectCallback = callback;
    lastSign = null;
    sameCount = 0;
    detectedWords = [];

    // Create word strip UI
    ensureWordStrip();

    detectionLoop = setInterval(async () => {
      if (!isRunning) return;
      const result = await detectFrame(videoEl);

      if (result && result.confidence > 0.65) {
        // Live overlay on video
        const overlay = document.getElementById('local-sign-overlay');
        if (overlay) {
          overlay.style.display = 'block';
          overlay.innerHTML = `${result.emoji || ''} ${result.sign} <span style="font-size:0.7rem;opacity:0.7">${result.category}</span>`;
        }

        // Confirm sign after N consistent frames
        if (result.sign === lastSign) {
          sameCount++;
          if (sameCount === CONFIRM_FRAMES) {
            addWord(result.sign, result.emoji);
            // Reset immediately so next different sign can be detected
            lastSign = null;
            sameCount = 0;
          }
        } else {
          lastSign = result.sign;
          sameCount = 0;
        }
      } else {
        const overlay = document.getElementById('local-sign-overlay');
        if (overlay) overlay.style.display = 'none';
      }
    }, 80);
  }

  function ensureWordStrip() {
    if (document.getElementById('word-strip')) return;
    const strip = document.createElement('div');
    strip.id = 'word-strip';
    strip.style.cssText = `
      position: fixed; bottom: 90px; left: 50%; transform: translateX(-50%);
      background: rgba(15,17,25,0.92); border: 1px solid rgba(79,110,247,0.4);
      border-radius: 30px; padding: 8px 20px;
      font-family: 'Sora', sans-serif; font-size: 0.88rem;
      color: #e8eaf0; z-index: 999; backdrop-filter: blur(12px);
      display: flex; gap: 8px; align-items: center; flex-wrap: wrap;
      max-width: 80vw; justify-content: center;
      box-shadow: 0 4px 24px rgba(79,110,247,0.2);
    `;
    strip.innerHTML = '<span style="opacity:0.4">Sign to start...</span>';
    document.body.appendChild(strip);
  }

  function stop() {
    isRunning = false;
    clearTimeout(sentenceTimer);
    if (detectionLoop) { clearInterval(detectionLoop); detectionLoop = null; }
    const overlay = document.getElementById('local-sign-overlay');
    if (overlay) overlay.style.display = 'none';
    document.getElementById('word-strip')?.remove();
    detectedWords = [];
    lastSign = null;
    sameCount = 0;
  }

  function clearWords() { detectedWords = []; updateWordStrip(); }

  return { loadModel, start, stop, clearWords };
})();