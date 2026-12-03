const bengaliDigits = '০১২৩৪৫৬৭৮৯';
const ocrSource = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/';
let engine;

export function bondDigits(text) {
  return String(text).normalize('NFKC').replace(/[০-৯]/g, digit => bengaliDigits.indexOf(digit)).trim();
}

export function parseBondNumber(text) {
  const number = bondDigits(text).replace(/\s/g, '');
  return /^\d{7}$/.test(number) && number !== '0000000' ? number : '';
}

function prefixSeries(text) {
  const result = text.match(/(?:^|[^\p{L}\p{N}\p{M}])([ক-হ]{2,4}|[ক-হ][ \t][ক-হ]|[A-Z]{2,4})[ \t:.-]*$/iu);
  const series = result?.[1].replace(/\s/g, '').toUpperCase() ?? '';
  return ['NO', 'BDT', 'TAKA', 'TK'].includes(series) ? '' : series;
}

export function prizeBondCandidates(text) {
  const lines = bondDigits(text).split(/\r?\n/);
  const candidates = new Map();
  for (const [index, line] of lines.entries()) {
    const pattern = /(?:^|[^0-9])(\d(?:[ \t]?\d){6})(?![ \t]?\d)/g;
    for (const match of line.matchAll(pattern)) {
      const serial = parseBondNumber(match[1]);
      if (!serial) continue;
      const start = match.index + match[0].indexOf(match[1]);
      const prefix = line.slice(0, start);
      const previous = lines[index - 1]?.trim() ?? '';
      const series = prefixSeries(prefix) || (!prefix.trim() && /^(?:[ক-হ]{2,4}|[ক-হ][ \t][ক-হ]|[A-Z]{2,4})$/iu.test(previous) ? prefixSeries(previous) : '');
      candidates.set(series + ':' + serial, { series, serial });
    }
  }
  const paired = new Set([...candidates.values()].filter(item => item.series).map(item => item.serial));
  return [...candidates.values()].filter(item => item.series || !paired.has(item.serial));
}

function loadEngine() {
  if (engine) return engine;
  engine = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = ocrSource + 'tesseract.min.js';
    script.integrity = 'sha384-r1ru3tcf6FhnCFR4B7pIFG+BhFF9LlFtz/P1y4pblWn3AGs9y3lBx5SKLNf4+rED';
    script.crossOrigin = 'anonymous';
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('The scanner could not load. Enter the series and number manually.'));
    };
    const timer = setTimeout(fail, 15000);
    script.addEventListener('error', fail, { once: true });
    script.addEventListener('load', () => {
      if (!window.Tesseract?.createWorker) return fail();
      clearTimeout(timer);
      resolve(window.Tesseract);
    }, { once: true });
    document.head.append(script);
  }).catch(error => {
    engine = null;
    throw error;
  });
  return engine;
}

export async function scanPrizeBond(file) {
  const photo = /^image\/(?:jpeg|png|webp|bmp|gif|heic|heif)$/i.test(file.type) ||
    (!file.type && /\.(?:jpe?g|png|webp|bmp|gif|heic|heif)$/i.test(file.name ?? ''));
  if (!photo || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a supported photo up to 12 MB, or enter the number manually.');
  }
  const { createWorker } = await loadEngine();
  let worker;
  let timer;
  let cancelled = false;
  const recognition = (async () => {
    worker = await createWorker('ben', 1, {
      workerPath: ocrSource + 'worker.min.js',
      corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0',
      errorHandler() {},
    });
    if (cancelled) return [];
    const { data } = await worker.recognize(file);
    const bengali = prizeBondCandidates(data.text);
    if (bengali.some(match => /^[ক-হ]+$/u.test(match.series))) return bengali;
    if (cancelled) return bengali;
    await worker.reinitialize(['ben', 'eng']);
    if (cancelled) return bengali;
    const alternate = prizeBondCandidates((await worker.recognize(file)).data.text);
    return alternate.some(match => match.series) || !bengali.length ? alternate : bengali;
  })();
  try {
    return await Promise.race([recognition, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Scanning took too long. Try a close-up of the number or enter it manually.')), 45000);
    })]);
  } finally {
    clearTimeout(timer);
    cancelled = true;
    if (worker) await worker.terminate().catch(() => {});
    else void recognition.finally(() => worker?.terminate()).catch(() => {});
  }
}
