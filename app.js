const $ = id => document.getElementById(id);
const audio = $('audio');
const MIN = 0.7, MAX = 1.42; // a bit over half an octave each way, so any target BPM is reachable via x2 or /2
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

let tracks = [], shown = [], current = null, base = 0, rate = 1, loadId = 0, prefetched = null, seeking = false, taps = [];
let lock = store.get('lock', false), target = store.get('target', 0);
const fixed = store.get('bpm', {}); // tempo corrections made by the user, per track

// Tempo and pitch move together, like a turntable
for (const k of ['preservesPitch', 'webkitPreservesPitch', 'mozPreservesPitch']) if (k in audio) audio[k] = false;

const time = s => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const say = html => { $('msg').hidden = !html; $('msg').innerHTML = html || ''; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const safeUrl = u => /^https:\/\//.test(u || '') ? u : '';

function setRate(r, remember = true) {
  rate = Math.min(MAX, Math.max(MIN, r));
  audio.defaultPlaybackRate = audio.playbackRate = rate;
  $('speed').value = rate;
  if (base && remember) { target = base * rate; store.set('target', target); }
  drawTempo(); drawTime();
}
function drawTempo() {
  const pct = (rate - 1) * 100, p = (pct >= 0 ? '+' : '−') + Math.abs(pct).toFixed(1) + '%';
  $('bpm').textContent = base ? Math.round(base * rate) : current ? Math.round(rate * 100) + '%' : '--';
  $('orig').innerHTML = !current ? 'BPM' : base ? `BPM · מקורי ${Math.round(base * 10) / 10} · <bdi dir="ltr">${p}</bdi>` : 'לא זוהה קצב, הקש לפי הביט';
  $('speed').setAttribute('aria-valuetext', $('bpm').textContent + (base ? ' BPM' : ''));
}
function drawTime() {
  const d = isFinite(audio.duration) ? audio.duration : 0;
  $('cur').textContent = time(audio.currentTime / rate); $('dur').textContent = time(d / rate);
  if (!seeking) $('seek').value = d ? audio.currentTime / d : 0;
  if (d && 'mediaSession' in navigator) try { navigator.mediaSession.setPositionState({ duration: d, playbackRate: rate, position: Math.min(audio.currentTime, d) }); } catch {}
}
function drawPlay() {
  const on = !audio.paused;
  $('icon').setAttribute('d', on ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4v16l13-8z');
  $('play').setAttribute('aria-label', on ? 'השהה' : 'נגן');
}
const enable = on => { for (const id of ['play', 'stop', 'speed', 'seek', 'up', 'down', 'reset', 'half', 'tap']) $(id).disabled = !on; };

async function fetchTrack(t) {
  if (t.local) return { id: t.id, bpm: t.bpm || 0, blob: await Local.blob(t.id) };
  const r = await fetch('api/audio/' + t.id);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'הטעינה נכשלה');
  return { id: t.id, bpm: +r.headers.get('X-Bpm') || 0, blob: await r.blob() };
}
function applyBase(b) {
  base = b;
  if (lock && target && base) { // fold by octaves: an 85 BPM song fits a 170 stride
    while (target / base > Math.SQRT2) base *= 2;
    while (target / base < Math.SQRT1_2) base /= 2;
    setRate(target / base, false);
  } else setRate(1, false);
}
async function load(t, autoplay) {
  const my = ++loadId;
  audio.pause(); enable(false); current = t; base = 0; rate = 1;
  $('title').textContent = t.title; $('artist').textContent = 'טוען…';
  const art = safeUrl(t.art); $('art').hidden = !art; if (art) $('art').src = art.replace('-large.', '-t300x300.');
  const link = safeUrl(t.link); $('sc').hidden = !link; if (link) $('sc').href = link;
  say(''); drawTempo(); mark();
  $('next').disabled = $('prev').disabled = tracks.length < 2;
  try {
    let p = prefetched?.id === t.id ? prefetched.promise : fetchTrack(t);
    prefetched = null;
    const got = await p;
    if (my !== loadId) return;
    if (audio.src) URL.revokeObjectURL(audio.src);
    audio.src = URL.createObjectURL(got.blob);
    $('artist').textContent = t.artist;
    enable(true); applyBase(fixed[t.id] || got.bpm);
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, artwork: art ? [{ src: art.replace('-large.', '-t500x500.'), sizes: '500x500' }] : [] });
    if (autoplay) play();
  } catch (e) {
    if (my !== loadId) return;
    $('artist').textContent = t.artist; say(esc(e instanceof TypeError ? 'אין חיבור למחשב' : e.message));
  }
}
async function play() {
  try { await audio.play(); audio.playbackRate = rate; if (current && !prefetched) prefetch(); }
  catch (e) { if (e.name === 'NotAllowedError') say('השיר מוכן, לחץ על נגן'); else if (e.name !== 'AbortError') say('לא ניתן לנגן את השיר'); }
}
// The next song is fetched while this one plays, so the change also works with the screen locked
function prefetch() {
  const t = step(1);
  if (!t || t === current) return;
  const promise = fetchTrack(t);
  const slot = prefetched = { id: t.id, promise };
  promise.catch(() => { if (prefetched === slot) prefetched = null; });
}
function step(d) { const i = tracks.findIndex(t => t.id === current?.id); return tracks.length ? tracks[(i + d + tracks.length) % tracks.length] : null; }
const go = d => { const t = step(d); if (t) load(t, true); };
function stop() { audio.pause(); audio.currentTime = 0; drawTime(); }

function mark() { for (const b of $('list').querySelectorAll('.song')) b.setAttribute('aria-current', b.dataset.id === current?.id); }
function drawList() {
  const q = $('q').value.trim().toLowerCase();
  shown = tracks.filter(t => !q || (t.title + ' ' + t.artist).toLowerCase().includes(q));
  $('list').innerHTML = shown.map(t => `<li><button class="song" data-id="${esc(t.id)}">${safeUrl(t.art) ? `<img src="${esc(t.art)}" alt="" loading="lazy">` : '<span class="noart"></span>'}<span class="t"><b dir="auto">${esc(t.title)}</b><span class="a" dir="auto">${esc(t.artist)}</span></span><span class="d">${t.local && (fixed[t.id] || t.bpm) ? Math.round(fixed[t.id] || t.bpm) + ' BPM' : time(t.ms / 1000)}</span></button>${t.local ? `<button class="del" data-del="${esc(t.id)}" aria-label="${esc('הסר את ' + t.title)}">×</button>` : ''}</li>`).join('')
    || `<li id="empty">${q ? 'לא נמצא שיר כזה' : 'אין עדיין שירים. לחץ על "הוסף שירים" ובחר קבצים מהטלפון.'}</li>`;
  mark();
}
// Songs stored on the phone come first; the PC server (SoundCloud or demo beats) is optional
async function loadList() {
  let local = [], d = null;
  try { local = await Local.list(); } catch { say('הדפדפן לא מאפשר לשמור שירים. אם אתה בגלישה פרטית, צא ממנה.'); }
  tracks = local; drawList();
  try { const r = await fetch('api/tracks', { signal: AbortSignal.timeout(20000) }); if (r.ok) d = await r.json(); } catch {}
  if (!d || (!d.connected && local.length)) return;
  tracks = [...local, ...d.tracks]; drawList();
  if (current) $('next').disabled = $('prev').disabled = tracks.length < 2;
}

$('list').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (!b.dataset.del) return load(tracks.find(t => t.id === b.dataset.id), false);
  const t = tracks.find(t => t.id === b.dataset.del);
  if (!confirm(`להסיר את "${t.title}" מהנגן? הקובץ המקורי בטלפון לא יימחק.`)) return;
  try {
    await Local.remove(t.id);
    delete fixed[t.id]; store.set('bpm', fixed);
    if (prefetched?.id === t.id) prefetched = null;
    tracks = tracks.filter(x => x !== t); drawList();
  } catch { say('לא הצלחתי להסיר את השיר'); }
};
$('add').onclick = () => $('files').click();
$('files').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  const failed = []; $('add').disabled = true;
  for (const [i, f] of files.entries()) {
    say(`מוסיף שיר ${i + 1} מתוך ${files.length}…`);
    try { await Local.add(f); } catch (err) { failed.push(f.name + (err.name === 'QuotaExceededError' ? ' (אין מספיק מקום)' : '')); }
  }
  $('add').disabled = false;
  await loadList();
  say(failed.length ? 'לא ניתן להוסיף: ' + esc(failed.join(', ')) : '');
};
$('q').oninput = drawList;
$('play').onclick = () => audio.paused ? play() : audio.pause();
$('stop').onclick = stop;
$('next').onclick = () => go(1);
$('prev').onclick = () => go(-1);
$('speed').oninput = e => { const r = +e.target.value; setRate(base ? Math.round(base * r) / base : r); };
const nudge = d => setRate(base ? (Math.round(base * rate) + d) / base : rate + d / 100);
$('up').onclick = () => nudge(1);
$('down').onclick = () => nudge(-1);
$('reset').onclick = () => setRate(1);
$('seek').oninput = e => { seeking = true; if (isFinite(audio.duration)) $('cur').textContent = time(e.target.value * audio.duration / rate); };
$('seek').onchange = e => { seeking = false; if (isFinite(audio.duration)) audio.currentTime = e.target.value * audio.duration; };
$('lock').onclick = () => { lock = !lock; store.set('lock', lock); if (lock && base) { target = base * rate; store.set('target', target); } $('lock').setAttribute('aria-pressed', lock); };
// Corrections change the label only: the music keeps playing at the same speed
function correct(b) { base = b; fixed[current.id] = b; store.set('bpm', fixed); setRate(rate); }
$('half').onclick = () => { if (base) correct(base < 100 ? base * 2 : base / 2); };
$('tap').onclick = () => {
  const now = performance.now();
  if (taps.length && now - taps.at(-1) > 2000) taps = [];
  taps.push(now); taps = taps.slice(-16);
  if (taps.length >= 6) correct(Math.round(600000 * (taps.length - 1) / (now - taps[0]) / rate) / 10);
};

for (const ev of ['play', 'pause']) audio.addEventListener(ev, () => { drawPlay(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing'; });
audio.addEventListener('timeupdate', drawTime);
audio.addEventListener('loadedmetadata', () => { audio.playbackRate = rate; drawTime(); });
audio.addEventListener('ended', () => go(1));
if ('mediaSession' in navigator) for (const [a, f] of [['play', play], ['pause', () => audio.pause()], ['stop', stop], ['nexttrack', () => go(1)], ['previoustrack', () => go(-1)]]) try { navigator.mediaSession.setActionHandler(a, f); } catch {}

$('speed').style.setProperty('--zero', (1 - MIN) / (MAX - MIN) * 100 + '%');
$('lock').setAttribute('aria-pressed', lock);
loadList();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
