import {
  FaceLandmarker,
  FilesetResolver,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const VS = window.VS || {
  ensureStream: () =>
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: true,
    }),
};

const TEAM_MEMBERS = [
  { name: "Ahmad Rosyid", role: "Ketua Kelompok", nim: "202313126", photo: "./assets/12.jpg" },
  { name: "Aisyah Haromaini", role: "Sekretaris 1", nim: "202313109", photo: "./assets/11.jpg" },
  { name: "Sheptaniar Verga A", role: "Sekretaris 2", nim: "202313125", photo: "./assets/10.jpg" },
  { name: "Susilawati Kusuma", role: "Bendahara 1", nim: "202313123", photo: "./assets/9.jpg" },
  { name: "Nurani Cahya M", role: "Bendahara 2", nim: "202313111", photo: "./assets/8.jpg" },
  { name: "Zulfa Ni'matul Haq", role: "Humas 1", nim: "202313112", photo: "./assets/6.jpg" },
  { name: "Anisa Nur Latifah", role: "Humas 2", nim: "202313110", photo: "./assets/1.jpg" },
  { name: "Alvian Usman N", role: "Dokumentasi 1", nim: "202313121", photo: "./assets/3.jpg" },
  { name: "Sabila Fauziyah", role: "Dokumentasi 2", nim: "202313127", photo: "./assets/2.jpg" },
  { name: "Luthfiah N Azizah", role: "Perkab 1", nim: "202313122", photo: "./assets/7.jpg" },
  { name: "Rohmah Nurjanah", role: "Perkab 2", nim: "202313128", photo: "./assets/5.jpg" },
  { name: "Dina Eka Erliyani", role: "Perkab 3", nim: "202313124", photo: "./assets/4.jpg" },
];

function renderTeam() {
  const grid = document.getElementById("teamGrid");
  if (!grid) return;
  grid.innerHTML = TEAM_MEMBERS.map((m) => {
    const initials = m.name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase();
    return `
      <div class="member-card">
        <div class="member-photo">
          <img src="${m.photo}" alt="${m.name}" onerror="this.remove();" />
          <span style="display:none;">${initials}</span>
        </div>
        <div class="member-name">${m.name}</div>
        <div class="member-role">${m.role}</div>
        <div class="member-nim">NIM ${m.nim}</div>
      </div>
    `;
  }).join("");
}
renderTeam();

const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) e.target.classList.add("visible");
    });
  },
  { threshold: 0.12 }
);
document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));

const video = document.getElementById("webcam");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");
const ppgCanvas = document.getElementById("ppgCanvas");
const ppgCtx = ppgCanvas.getContext("2d");

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const statusText = document.getElementById("statusText");
const liveDot = document.getElementById("liveDot");
const scanLine = document.getElementById("scanLine");

const fatigueValue = document.getElementById("fatigueValue");
const fatigueSub = document.getElementById("fatigueSub");
const fatigueBadge = document.getElementById("fatigueBadge");
const fatigueBar = document.getElementById("fatigueBar");
const bpmValue = document.getElementById("bpmValue");
const bpmSub = document.getElementById("bpmSub");
const adviceText = document.getElementById("adviceText");

let faceLandmarker = null;
let stream = null;
let running = false;
let rafId = null;

let closedEyeFrames = 0;
let yawnFrames = 0;

const sampleCanvas = document.createElement("canvas");
const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
const greenBuffer = [];
const timeBuffer = [];
const MAX_BUFFER_MS = 12000;

const LEFT_EYE = [33, 160, 158, 133, 153, 144];
const RIGHT_EYE = [362, 385, 387, 263, 373, 380];
const MOUTH_TOP = 13;
const MOUTH_BOTTOM = 14;
const MOUTH_LEFT = 78;
const MOUTH_RIGHT = 308;
const FOREHEAD = 151;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function calcEAR(lm, idx) {
  const p = idx.map((i) => lm[i]);
  return (dist(p[1], p[5]) + dist(p[2], p[4])) / (2.0 * dist(p[0], p[3]));
}

function calcMAR(lm) {
  return dist(lm[MOUTH_TOP], lm[MOUTH_BOTTOM]) / dist(lm[MOUTH_LEFT], lm[MOUTH_RIGHT]);
}

async function initModel() {
  statusText.textContent = "Memuat model AI Face Landmarker...";
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
  );
  faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numFaces: 1,
  });
}

function updateFatigue(ear, mar) {
  closedEyeFrames = ear < 0.21 ? closedEyeFrames + 1 : Math.max(0, closedEyeFrames - 2);
  yawnFrames = mar > 0.55 ? yawnFrames + 1 : Math.max(0, yawnFrames - 2);

  fatigueSub.textContent = `EAR: ${ear.toFixed(2)} | MAR: ${mar.toFixed(2)}`;
  const level = Math.min(100, Math.max(10, Math.round(Math.max(closedEyeFrames / 25, yawnFrames / 20) * 100)));
  fatigueBar.style.width = `${level}%`;

  if (closedEyeFrames > 25 || yawnFrames > 20) {
    fatigueValue.textContent = "Terindikasi Lelah";
    fatigueBadge.textContent = "Butuh Istirahat";
    fatigueBadge.className = "chip chip-danger";
    fatigueBar.style.background = "var(--danger)";
    adviceText.textContent = "Mata sering terpejam atau menguap terdeteksi. Disarankan istirahat sejenak dan minum air putih.";
  } else if (closedEyeFrames > 10 || yawnFrames > 10) {
    fatigueValue.textContent = "Mulai Mengantuk";
    fatigueBadge.textContent = "Waspada";
    fatigueBadge.className = "chip chip-warn";
    fatigueBar.style.background = "var(--warn)";
    adviceText.textContent = "Terlihat tanda awal kantuk. Lakukan peregangan ringan atau tarik napas dalam.";
  } else {
    fatigueValue.textContent = "Segar / Fokus";
    fatigueBadge.textContent = "Kondisi Baik";
    fatigueBadge.className = "chip chip-ok";
    fatigueBar.style.background = "var(--ok)";
    adviceText.textContent = "Tingkat kewaspadaan visual terlihat normal. Pertahankan pola istirahat yang cukup.";
  }
}

function estimateBPM(now, lm) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return;

  const fh = lm[FOREHEAD];
  const box = 26;
  const sx = Math.max(0, Math.min(w - box, fh.x * w - box / 2));
  const sy = Math.max(0, Math.min(h - box, fh.y * h - box / 2));

  sampleCanvas.width = box;
  sampleCanvas.height = box;
  sampleCtx.drawImage(video, sx, sy, box, box, 0, 0, box, box);

  const imgData = sampleCtx.getImageData(0, 0, box, box).data;
  let gSum = 0;
  for (let i = 0; i < imgData.length; i += 4) gSum += imgData[i + 1];
  greenBuffer.push(gSum / (box * box));
  timeBuffer.push(now);

  while (timeBuffer.length > 0 && now - timeBuffer[0] > MAX_BUFFER_MS) {
    greenBuffer.shift();
    timeBuffer.shift();
  }

  ctx.strokeStyle = "#f5c84c";
  ctx.lineWidth = 2;
  ctx.strokeRect(sx, sy, box, box);

  if (greenBuffer.length < 60) {
    const pct = Math.min(100, Math.round((greenBuffer.length / 60) * 100));
    bpmSub.textContent = `Kalibrasi sinyal rPPG... (${pct}%)`;
    return;
  }

  const mean = greenBuffer.reduce((a, b) => a + b, 0) / greenBuffer.length;
  const signal = greenBuffer.map((v) => v - mean);
  const maxAbs = Math.max(0.5, ...signal.map(Math.abs));

  ppgCtx.clearRect(0, 0, ppgCanvas.width, ppgCanvas.height);
  ppgCtx.strokeStyle = "#38bdf8";
  ppgCtx.lineWidth = 2.2;
  ppgCtx.beginPath();
  signal.forEach((v, i) => {
    const x = (i / (signal.length - 1)) * ppgCanvas.width;
    const y = ppgCanvas.height / 2 - (v / maxAbs) * (ppgCanvas.height * 0.4);
    if (i === 0) ppgCtx.moveTo(x, y);
    else ppgCtx.lineTo(x, y);
  });
  ppgCtx.stroke();

  let peaks = 0;
  let lastPeak = -400;
  for (let i = 2; i < signal.length - 2; i++) {
    const c = signal[i];
    if (
      c > signal[i - 1] && c > signal[i - 2] &&
      c > signal[i + 1] && c > signal[i + 2] &&
      c > maxAbs * 0.25 && timeBuffer[i] - lastPeak >= 375
    ) {
      peaks++;
      lastPeak = timeBuffer[i];
    }
  }

  const dur = (timeBuffer[timeBuffer.length - 1] - timeBuffer[0]) / 1000;
  if (dur > 4 && peaks > 2) {
    const bpm = Math.round((peaks / dur) * 60);
    if (bpm >= 45 && bpm <= 165) {
      bpmValue.textContent = bpm;
      bpmSub.textContent = "Estimasi optik (tergantung cahaya & gerak)";
    }
  }
}

function loop() {
  if (!running) return;
  const now = performance.now();

  if (video.readyState >= 2) {
    if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
      overlay.width = video.videoWidth;
      overlay.height = video.videoHeight;
    }
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    const res = faceLandmarker.detectForVideo(video, now);

    if (res.faceLandmarks && res.faceLandmarks.length > 0) {
      const lm = res.faceLandmarks[0];
      updateFatigue((calcEAR(lm, LEFT_EYE) + calcEAR(lm, RIGHT_EYE)) / 2, calcMAR(lm));
      estimateBPM(now, lm);
      statusText.textContent = "Wajah terdeteksi — memproses real-time";
    } else {
      statusText.textContent = "Wajah belum terdeteksi. Hadap ke kamera.";
    }
  }
  rafId = requestAnimationFrame(loop);
}

startBtn.addEventListener("click", async () => {
  startBtn.disabled = true;
  try {
    if (!faceLandmarker) await initModel();
    stream = await VS.ensureStream();
    video.srcObject = stream;
    try { await video.play(); } catch {}
    running = true;
    liveDot.classList.add("active");
    scanLine.classList.add("active");
    stopBtn.disabled = false;
    loop();
  } catch (err) {
    statusText.textContent = "Gagal mengakses kamera: " + err.message;
    startBtn.disabled = false;
  }
});

stopBtn.addEventListener("click", () => {
  running = false;
  if (rafId) cancelAnimationFrame(rafId);
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  greenBuffer.length = 0;
  timeBuffer.length = 0;
  liveDot.classList.remove("active");
  scanLine.classList.remove("active");
  startBtn.disabled = false;
  stopBtn.disabled = true;
  statusText.textContent = "Kamera dihentikan";
});
