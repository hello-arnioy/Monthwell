const bengaliDigits = '০১২৩৪৫৬৭৮৯';
const ocrSource = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/';
let engine;

export function bondDigits(text) {
  return String(text).normalize('NFKC').replace(/[০-৯]/g, digit => bengaliDigits.indexOf(digit)).trim();
}

export function prizeBondCandidates(text) {
  const result = new Map();
  for (const line of bondDigits(text).split(/\r?\n/)) {
    const pattern = /(?:^|[^0-9])(?:(?<series>[\u0995-\u09B9]{2,4}|[A-Z]{2,4})[\s:.-]*)?(?<serial>\d(?:[ \t]?\d){6})(?![ \t]?\d)/giu;
    for (const match of line.matchAll(pattern)) {
      const serial = match.groups.serial.replace(/\s/g, '');
      if (serial === '0000000') continue;
      const series = match.groups.series?.toUpperCase() ?? '';
      if (!result.has(serial) || series) result.set(serial, { series, serial });
    }
  }
  return [...result.values()];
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
  if (!/^image\/(?:jpeg|png|webp|bmp|gif|heic|heif)$/i.test(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a supported photo up to 12 MB, or enter the number manually.');
  }
  const { createWorker } = await loadEngine();
  let worker;
  let timer;
  let cancelled = false;
  const recognition = (async () => {
    worker = await createWorker(['ben', 'eng'], 1, {
      workerPath: ocrSource + 'worker.min.js',
      corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0',
      errorHandler() {},
    });
    if (cancelled) return [];
    const { data } = await worker.recognize(file);
    return prizeBondCandidates(data.text);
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
