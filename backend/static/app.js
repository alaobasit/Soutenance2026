let mediaRecorder;
let audioChunks = [];
let audioBlob = null;

const recordBtn = document.getElementById('record');
const stopBtn = document.getElementById('stop');
const uploadBtn = document.getElementById('upload');
const playBtn = document.getElementById('play');
const log = document.getElementById('log');

function logMsg(s){ log.textContent = s; }

function supportedMime() {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg'
  ];
  for (const m of candidates) {
    if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

recordBtn.onclick = async () => {
  audioChunks = [];
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    logMsg('Browser does not support getUserMedia.');
    return;
  }

  // Check permission state (if supported) and provide guidance when denied
  try {
    if (navigator.permissions && navigator.permissions.query) {
      const p = await navigator.permissions.query({ name: 'microphone' });
      if (p.state === 'denied') {
        logMsg('Microphone access is blocked for this site. Open browser site settings and allow the microphone, or enable microphone access in Windows Settings. Then reload and try again.');
        return;
      }
    }
  } catch (e) {
    // ignore permission API errors and continue to request getUserMedia
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

    const mime = supportedMime();
    const opts = mime ? { mimeType: mime } : undefined;
    try {
      mediaRecorder = new MediaRecorder(stream, opts);
    } catch (err) {
      // fallback without options
      mediaRecorder = new MediaRecorder(stream);
    }

    mediaRecorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.onerror = (ev) => {
      console.error('MediaRecorder error', ev);
      logMsg('Recording error: ' + (ev?.error?.message || ev.toString()));
    };

    mediaRecorder.onstop = () => {
      audioBlob = new Blob(audioChunks, { type: audioChunks[0]?.type || 'audio/webm' });
      uploadBtn.disabled = false;
      playBtn.disabled = false;
      logMsg('Recording stopped — ready to upload.');
    };

    mediaRecorder.start();
    recordBtn.disabled = true;
    stopBtn.disabled = false;
    logMsg('Recording...');
  } catch (err) {
    console.error(err);
    // Provide more helpful guidance for common permission errors
    if (err && (err.name === 'NotAllowedError' || err.message.toLowerCase().includes('permission')) ) {
      logMsg('Could not start recording: permission denied. Check browser site permissions (click the lock icon) and Windows microphone privacy settings, then reload.');
    } else {
      logMsg('Could not start recording: ' + err.message);
    }
  }
};

stopBtn.onclick = () => {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
    // stop all tracks to release microphone
    try { mediaRecorder.stream.getTracks().forEach(t=>t.stop()); } catch(e){}
  }
  recordBtn.disabled = false;
  stopBtn.disabled = true;
};

playBtn.onclick = () => {
  if (!audioBlob) return;
  const url = URL.createObjectURL(audioBlob);
  const audio = new Audio(url);
  audio.play();
};

uploadBtn.onclick = async () => {
  if (!audioBlob) return;
  uploadBtn.disabled = true;
  logMsg('Uploading...');

  const fd = new FormData();
  const file = new File([audioBlob], 'recording.webm', { type: audioBlob.type });
  fd.append('file', file);
  fd.append('target_text', document.getElementById('target').value || '');

  try{
    const res = await fetch('/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if(res.ok){
      renderResults(data);
      logMsg('Analysis complete.');
    }else{
      logMsg('Server error: ' + (data.error || JSON.stringify(data)));
    }
  }catch(e){
    logMsg('Upload failed: ' + e.toString());
  }
  uploadBtn.disabled = false;
};

function renderResults(data){
  const results = document.getElementById('results');
  results.innerHTML = '';

  const tgt = document.createElement('div');
  tgt.innerHTML = `<strong>Target:</strong> ${escapeHtml(data.target_text)}`;
  results.appendChild(tgt);

  const tr = document.createElement('div');
  tr.innerHTML = `<strong>Transcript:</strong> ${escapeHtml(data.transcript)}`;
  results.appendChild(tr);

  // set player
  const player = document.getElementById('player');
  if(data.playback_url){
    player.src = data.playback_url;
    player.style.display = 'block';
  }

  // words table
  if(Array.isArray(data.words) && data.words.length){
    const table = document.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.innerHTML = '<tr><th style="text-align:left">#</th><th style="text-align:left">Word</th><th style="text-align:left">Start</th><th style="text-align:left">End</th><th style="text-align:left">Confidence</th><th style="text-align:left">Action</th></tr>';
    data.words.forEach((w,i)=>{
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${i+1}</td><td>${escapeHtml(w.word)}</td><td>${w.start_time.toFixed(2)}</td><td>${w.end_time.toFixed(2)}</td><td>${(w.confidence||0).toFixed(2)}</td><td></td>`;
      const actionTd = tr.querySelector('td:last-child');
      const btn = document.createElement('button');
      btn.textContent = 'Play segment';
      btn.onclick = ()=>{
        if(!player.src) return;
        player.currentTime = Math.max(0, w.start_time - 0.1);
        player.play();
      };
      actionTd.appendChild(btn);
      table.appendChild(tr);
    });
    results.appendChild(table);
  }

  // errors
  if(Array.isArray(data.errors) && data.errors.length){
    const div = document.createElement('div');
    div.style.marginTop = '1rem';
    div.innerHTML = '<strong>Potential mismatches:</strong>';
    const ul = document.createElement('ul');
    data.errors.forEach(e=>{
      const li = document.createElement('li');
      li.textContent = `pos ${e.position}: expected="${e.expected}", recognized="${e.recognized}"`;
      ul.appendChild(li);
    });
    div.appendChild(ul);
    results.appendChild(div);
  }
}

function escapeHtml(s){
  if(!s) return '';
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
