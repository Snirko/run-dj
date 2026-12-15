// Songs the user picked, kept in this browser's storage (IndexedDB) and never uploaded anywhere.
const Local = (() => {
  let opening;
  const db = () => opening ||= new Promise((ok, fail) => {
    const r = indexedDB.open('run-dj', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('info', { keyPath: 'id' }); r.result.createObjectStore('audio'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { opening = null; fail(r.error); };
  });
  async function tx(mode, work) {
    const t = (await db()).transaction(['info', 'audio'], mode);
    return new Promise((ok, fail) => {
      const req = work(t.objectStore('info'), t.objectStore('audio'));
      t.oncomplete = () => ok(req?.result);
      t.onabort = t.onerror = () => fail(t.error || new Error('storage'));
    });
  }
  const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac' };

  function duration(blob) {
    return new Promise((ok, fail) => {
      const a = new Audio(), url = URL.createObjectURL(blob);
      const end = f => v => { clearTimeout(timer); URL.revokeObjectURL(url); f(v); };
      const timer = setTimeout(() => end(fail)(new Error('timeout')), 15000);
      a.onloadedmetadata = () => end(ok)(a.duration);
      a.onerror = () => end(fail)(new Error('unsupported'));
      a.preload = 'metadata'; a.src = url; a.load();
    });
  }
  async function tempo(blob, ext) {
    // Decoding a long mix whole could exhaust a phone's memory. MP3 can be cut anywhere; other formats are left to tapping.
    if (blob.size > 8e6 && ext === 'mp3') { const at = Math.floor(blob.size * 0.2); blob = blob.slice(at, at + 4e6); }
    else if (blob.size > 60e6) return 0;
    const pcm = await new OfflineAudioContext(1, 1, 11025).decodeAudioData(await blob.arrayBuffer());
    const sr = pcm.sampleRate, left = pcm.getChannelData(0), right = pcm.numberOfChannels > 1 ? pcm.getChannelData(1) : left;
    const start = pcm.duration > 60 ? Math.floor(30 * sr) : 0, n = Math.min(left.length - start, Math.floor(100 * sr));
    const mono = new Float32Array(n);
    for (let i = 0; i < n; i++) mono[i] = (left[start + i] + right[start + i]) / 2;
    return detectBpm(mono, sr) || 0;
  }
  async function add(file) {
    const ext = (file.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
    const data = await file.arrayBuffer(), type = TYPES[ext] || file.type || 'audio/mpeg';
    const blob = new Blob([data], { type });
    const secs = await duration(blob);
    let bpm = 0; try { bpm = await tempo(blob, ext); } catch {}
    const name = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    const split = name.match(/^(.+?)\s+[-–]\s+(.+)$/);
    const old = (await list()).find(t => t.file === file.name && t.size === file.size);
    const info = { id: old?.id || 'local:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), local: true, file: file.name, size: file.size,
      title: split ? split[2] : name, artist: split ? split[1] : '', art: null, link: null, ms: secs * 1000, bpm, added: old?.added || Date.now() };
    await tx('readwrite', (i, a) => { i.put(info); a.put({ data, type }, info.id); });
    navigator.storage?.persist?.().catch(() => {});
  }
  const list = async () => (await tx('readonly', i => i.getAll())).sort((a, b) => a.added - b.added);
  const blob = async id => { const r = await tx('readonly', (i, a) => a.get(id)); if (!r) throw new Error('השיר לא נמצא בטלפון'); return new Blob([r.data], { type: r.type }); };
  const remove = id => tx('readwrite', (i, a) => { i.delete(id); a.delete(id); });
  return { add, list, blob, remove };
})();
