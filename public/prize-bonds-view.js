import { bondValue, validBalance } from './balances.js';
import { parseBondNumber, scanPrizeBond } from './prize-bonds.js';
import { matchPrizeBondDraws, prizeBondDraws } from './prize-bond-draws.js';

const drawDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
const dateLabel = date => drawDate.format(new Date(date + 'T00:00:00Z'));
const bondLabel = bond => [bond.series, bond.serial].filter(Boolean).join(' ');

export function setupPrizeBonds({ $, node, icon, money, readSession, driveStatus, openDrive, createId, persist }) {
  const dialog = $('prizeBondDialog');
  const form = $('prizeBondForm');
  const details = form.elements;
  const results = $('prizeBondResultsForm');
  const video = $('prizeBondVideo');
  const note = $('prizeBondScanNote');
  const choices = $('prizeBondScanChoices');
  let editing;
  let removalPending = false;
  let scanVersion = 0;
  let cameraVersion = 0;
  let matchingSaved = false;

  const savedBonds = () => readSession().entries.filter(entry => entry.type === 'prizebond');
  const latest = prizeBondDraws[0];
  const oldest = prizeBondDraws.at(-1);
  const labeledDraw = draw => 'Draw ' + draw.number + ' · ' + dateLabel(draw.date);
  $('prizeBondCoverage').textContent = 'Bangladesh Bank’s eight listed draws through ' + dateLabel(latest.date) + '.';
  $('prizeBondDraw').replaceChildren(new Option('All listed draws', 'all'),
    ...prizeBondDraws.map(draw => new Option(labeledDraw(draw), String(draw.number))));

  function showError(message) {
    $('prizeBondError').textContent = message;
    $('prizeBondError').hidden = !message;
  }

  function closeCamera() {
    cameraVersion++;
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    $('prizeBondCamera').hidden = true;
    $('prizeBondCapture').hidden = true;
    $('prizeBondCapture').disabled = true;
  }

  function clearChoices() {
    choices.replaceChildren();
    choices.hidden = true;
  }

  function resetResults() {
    matchingSaved = false;
    $('prizeBondResultsOutput').hidden = true;
    $('prizeBondResultsList').replaceChildren();
  }

  function reset(clearDraft = true) {
    resetResults();
    results.reset();
    if (clearDraft) {
      scanVersion++;
      closeCamera();
      if (dialog.open) dialog.close();
    }
  }

  function openForm(entry, camera = false) {
    if (readSession().saving) return;
    editing = entry ?? null;
    removalPending = false;
    scanVersion++;
    form.reset();
    clearChoices();
    showError('');
    details.series.value = entry?.series ?? '';
    details.serial.value = entry?.serial ?? '';
    note.textContent = 'Frame the printed series and number together.';
    $('prizeBondTitle').textContent = entry ? 'Edit prize bond' : 'Add ৳100 prize bond';
    $('deletePrizeBond').hidden = !entry;
    $('deletePrizeBond').textContent = 'Delete bond';
    $('prizeBondDeleteNote').hidden = true;
    dialog.showModal();
    if (camera) void openCamera();
    else details.series.focus();
  }

  async function openCamera() {
    if (!dialog.open || readSession().saving) return;
    closeCamera();
    if (document.documentElement.dataset.native || !navigator.mediaDevices?.getUserMedia) {
      $('prizeBondCameraFile').click();
      return;
    }
    const attempt = cameraVersion;
    note.textContent = 'Opening your camera…';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
      });
      if (attempt !== cameraVersion || !dialog.open) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      $('prizeBondCamera').hidden = false;
      $('prizeBondCapture').hidden = false;
      $('prizeBondCapture').disabled = true;
      note.textContent = 'Fit the series and all seven digits inside the frame.';
      await video.play();
      if (attempt === cameraVersion) $('prizeBondCapture').disabled = false;
    } catch {
      if (attempt !== cameraVersion) return;
      closeCamera();
      note.textContent = 'Camera unavailable. Choose a photo or enter the details manually.';
    }
  }

  function capture() {
    if (!video.videoWidth) return;
    const canvas = document.createElement('canvas');
    // The guide occupies the middle of the preview, which uses the same aspect ratio as the video.
    const { videoWidth: width, videoHeight: height } = video;
    const cropWidth = Math.round(width * 0.92);
    const cropHeight = Math.round(height * 0.58);
    const scale = Math.min(1, 1800 / cropWidth);
    canvas.width = Math.round(cropWidth * scale);
    canvas.height = Math.round(cropHeight * scale);
    canvas.getContext('2d').drawImage(video, (width - cropWidth) / 2, (height - cropHeight) / 2,
      cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
    const version = ++scanVersion;
    closeCamera();
    canvas.toBlob(file => {
      if (!file || version !== scanVersion || !dialog.open) return;
      void readPhoto(file);
    }, 'image/jpeg', 0.95);
  }

  function fillScan(match) {
    details.serial.value = match.serial;
    details.series.value = match.series;
    note.textContent = match.series ? 'Series and number filled. Check them against your bond before saving.' :
      'Number filled. Enter the series printed beside it.';
    clearChoices();
    showError('');
  }

  async function readPhoto(file) {
    closeCamera();
    const attempt = ++scanVersion;
    const entered = { series: details.series.value, serial: details.serial.value };
    clearChoices();
    showError('');
    note.textContent = 'Reading the photo on this device…';
    try {
      const candidates = await scanPrizeBond(file);
      if (attempt !== scanVersion || !dialog.open) return;
      const withSeries = candidates.filter(match => match.series);
      const best = withSeries.length ? withSeries : candidates;
      const unchanged = entered.series === details.series.value && entered.serial === details.serial.value;
      if (best.length === 1 && unchanged) fillScan(best[0]);
      else if (best.length) {
        note.textContent = best.length === 1 ? 'Use the scanned details to replace what you entered.' :
          'Several numbers were found. Select the one printed on your bond.';
        choices.hidden = false;
        for (const match of best.slice(0, 10)) {
          const use = node('button', bondLabel(match), 'button light');
          use.type = 'button';
          use.addEventListener('click', () => fillScan(match));
          choices.append(use);
        }
      } else {
        note.textContent = 'The number could not be read. Try a closer, sharper photo or enter it manually.';
      }
    } catch (error) {
      if (attempt === scanVersion && dialog.open) note.textContent = error.message || 'Could not scan this photo. Enter the details manually.';
    }
  }

  async function store(remove) {
    const active = readSession();
    const status = driveStatus();
    if (active.saving || status.busy) return;
    if (!active.drive || status.expired) return openDrive();
    if (!active.loaded || active.error) return showError('Refresh from Drive before saving prize bonds.');
    const id = editing?.id ?? createId();
    const entry = {
      id, kind: 'savings', type: 'prizebond', name: '৳100 prize bond', currency: 'BDT',
      balance: bondValue, monthly: 0, date: '',
      series: details.series.value.trim().normalize('NFC').toUpperCase(),
      serial: parseBondNumber(details.serial.value),
    };
    if (!remove && !validBalance(entry)) return showError('Enter the series and all seven digits printed on the bond.');
    if (!remove && active.entries.some(item => item.type === 'prizebond' && item.id !== id &&
        item.series === entry.series && item.serial === entry.serial)) return showError('That prize bond is already in your saved list.');
    closeCamera();
    scanVersion++;
    const entries = editing ? active.entries.flatMap(item => item.id === id ? (remove ? [] : [entry]) : [item]) : [...active.entries, entry];
    await persist(entries, dialog, form, $('prizeBondError'), remove ? 'Prize bond removed.' : 'Prize bond saved to Google Drive.');
  }

  function render() {
    const bonds = savedBonds();
    const { drive, loaded } = readSession();
    const { expired } = driveStatus();
    $('prizeBondSummary').textContent = !drive ? 'Connect Google Drive to save your bonds.' :
      !loaded ? 'Loading prize bonds from Drive…' :
        bonds.length + (bonds.length === 1 ? ' bond' : ' bonds') + ' · ' + money(bonds.length * bondValue, 'BDT') + ' total face value';
    $('prizeBondEmpty').hidden = !drive || !loaded || Boolean(bonds.length);
    $('checkSavedBonds').disabled = !loaded || !bonds.length || expired;
    $('prizeBondList').replaceChildren(...bonds.map(bond => {
      const row = node('li', null, 'bond-item');
      const fields = node('div', null, 'bond-identifiers');
      const series = node('span');
      series.append(node('small', 'Series'), node('strong', bond.series));
      const number = node('span');
      number.append(node('small', 'Seven-digit number'), node('strong', bond.serial));
      fields.append(series, number);
      const edit = icon(node('button', null, 'icon-button'), 'edit');
      edit.type = 'button';
      edit.title = 'Edit prize bond';
      edit.setAttribute('aria-label', 'Edit bond ' + bondLabel(bond));
      edit.disabled = expired;
      edit.addEventListener('click', () => openForm(bond));
      row.append(fields, edit);
      return row;
    }));
    if (matchingSaved) showMatches(bonds, true);
  }

  function showMatches(bonds, saved) {
    const selected = $('prizeBondDraw').value;
    const draws = selected === 'all' ? prizeBondDraws : prizeBondDraws.filter(draw => draw.number === Number(selected));
    const matches = bonds.flatMap(bond => matchPrizeBondDraws(bond.serial, draws).map(result => ({ bond, result })));
    const resultStatus = $('prizeBondResultStatus');
    const coverage = draws.length === 1 ? labeledDraw(draws[0]) :
      'draws ' + oldest.number + '–' + latest.number + ' (' + dateLabel(oldest.date) + ' to ' + dateLabel(latest.date) + ')';
    const label = saved ? bonds.length + (bonds.length === 1 ? ' saved bond' : ' saved bonds') : bondLabel(bonds[0]);
    resultStatus.textContent = matches.length ? matches.length + (matches.length === 1 ? ' number match' : ' number matches') + ' for ' + label + '.' :
      'No number match for ' + label + ' in ' + coverage + '.';
    $('prizeBondResultsOutput').hidden = false;
    const list = $('prizeBondResultsList');
    list.hidden = !matches.length;
    list.replaceChildren(...matches.map(({ bond, result }) => {
      const item = node('li', null, 'bond-result');
      const source = node('a', labeledDraw({ number: result.draw, date: result.date }), 'text-button');
      source.href = result.source;
      source.target = '_blank';
      source.rel = 'noopener';
      const title = node('strong', bondLabel(bond) + ' · ' + result.tier);
      item.append(title, node('span', money(result.amount * 100, 'BDT') + ' per eligible series'), source);
      return item;
    }));
  }

  $('addPrizeBond').addEventListener('click', () => openForm());
  $('scanPrizeBond').addEventListener('click', () => openForm(null, true));
  $('prizeBondTakePhoto').addEventListener('click', () => { void openCamera(); });
  $('prizeBondCapture').addEventListener('click', capture);
  $('prizeBondChoosePhoto').addEventListener('click', () => {
    closeCamera();
    $('prizeBondPhoto').click();
  });
  for (const id of ['prizeBondCameraFile', 'prizeBondPhoto']) $(id).addEventListener('change', event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void readPhoto(file);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && video.srcObject) closeCamera();
  });
  dialog.addEventListener('close', () => {
    closeCamera();
    scanVersion++;
  });
  dialog.addEventListener('cancel', event => { if (readSession().saving) event.preventDefault(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    void store(false);
  });
  $('deletePrizeBond').addEventListener('click', () => {
    if (!removalPending) {
      removalPending = true;
      $('deletePrizeBond').textContent = 'Confirm delete';
      $('prizeBondDeleteNote').hidden = false;
      return;
    }
    void store(true);
  });
  results.addEventListener('submit', event => {
    event.preventDefault();
    matchingSaved = false;
    const number = parseBondNumber(results.elements.number.value);
    if (!number) {
      resetResults();
      $('prizeBondResultsOutput').hidden = false;
      $('prizeBondResultsList').hidden = true;
      $('prizeBondResultStatus').textContent = 'Enter all seven digits, including any leading zero.';
      results.elements.number.focus();
      return;
    }
    results.elements.number.value = number;
    showMatches([{ serial: number }], false);
  });
  $('checkSavedBonds').addEventListener('click', () => {
    const bonds = savedBonds();
    if (!bonds.length) return;
    matchingSaved = true;
    showMatches(bonds, true);
  });
  results.elements.draw.addEventListener('change', () => {
    if (matchingSaved) showMatches(savedBonds(), true);
    else resetResults();
  });

  return { render, reset };
}
