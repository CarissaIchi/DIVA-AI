(() => {
  // ===== Screen Elements =====
  const screens = {
    welcome: document.getElementById("screen-welcome"),
    rules: document.getElementById("screen-rules"),
    audio: document.getElementById("screen-audio"),
    result: document.getElementById("screen-result"),
  };

  // ===== Navigation Buttons =====
  const btnStart = document.getElementById("btn-start");
  const btnStartTest = document.getElementById("btn-start-test");
  const btnAnalyze = document.getElementById("btn-analyze");
  const btnAnalyzeText = document.getElementById("btn-analyze-text");
  const btnRetryTest = document.getElementById("btn-retry-test");

  // ===== Audio Player Elements =====
  const audioPlayer = document.getElementById("audio-player");
  const btnPlayPause = document.getElementById("btn-play-pause");
  const iconPlay = document.getElementById("icon-play");
  const iconPause = document.getElementById("icon-pause");
  const waveformBars = document.getElementById("waveform-bars");
  const audioProgressFill = document.getElementById("audio-progress-fill");
  const audioTime = document.getElementById("audio-time");
  const audioStatusHint = document.getElementById("audio-status-hint");

  // ===== Upload & Camera Elements =====
  const btnUploadPhoto = document.getElementById("btn-upload-photo");
  const photoPlaceholder = document.getElementById("photo-placeholder");
  const photoPreview = document.getElementById("photo-preview");
  const photoFilename = document.getElementById("photo-filename");
  const audioErrorBox = document.getElementById("audio-error-box");

  const inputGallery = document.getElementById("input-gallery");
  const inputCameraFallback = document.getElementById("input-camera-fallback");

  const modalUploadChoice = document.getElementById("modal-upload-choice");
  const btnCloseChoice = document.getElementById("btn-close-choice");
  const btnChooseCamera = document.getElementById("btn-choose-camera");
  const btnChooseGallery = document.getElementById("btn-choose-gallery");

  const modalCamera = document.getElementById("modal-camera");
  const btnCloseCamera = document.getElementById("btn-close-camera");
  const btnSwitchCamera = document.getElementById("btn-switch-camera");
  const btnCapturePhoto = document.getElementById("btn-capture-photo");
  const cameraVideo = document.getElementById("camera-video");
  const cameraCanvas = document.getElementById("camera-canvas");
  const cameraStatus = document.getElementById("camera-status");

  // ===== Result Elements =====
  const resultPercentage = document.getElementById("result-percentage");
  const resultBadge = document.getElementById("result-badge");
  const resultDynamicDiagnosis = document.getElementById("result-dynamic-diagnosis");
  const resultLetterCount = document.getElementById("result-letter-count");
  const resultDominant = document.getElementById("result-dominant");
  const resultReversalRatio = document.getElementById("result-reversal-ratio");
  const resultConfidence = document.getElementById("result-confidence");
  const resultLetterDetails = document.getElementById("result-letter-details");

  // ===== App State =====
  let currentAudioFilename = "";
  let selectedFile = null;
  let previewObjectUrl = null;
  let cameraStream = null;
  let facingMode = "environment";

  // Visual bar heights matching the PDF waveform look
  const WAVE_HEIGHTS = [28, 52, 38, 72, 46, 95, 62, 40, 82, 50, 96, 68, 42, 76, 48, 34, 58, 30];
  let waveBarNodes = [];

  function initWaveform() {
    waveformBars.innerHTML = "";
    waveBarNodes = WAVE_HEIGHTS.map((pct) => {
      const bar = document.createElement("span");
      bar.className = "wave-bar";
      bar.style.height = `${pct}%`;
      waveformBars.appendChild(bar);
      return bar;
    });
  }

  function showScreen(name) {
    Object.values(screens).forEach((el) => el.classList.remove("active"));
    screens[name].classList.add("active");
    if (name === "result") {
      screens.result.scrollTop = 0;
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function showError(message) {
    audioErrorBox.textContent = message;
    audioErrorBox.classList.remove("hidden");
  }

  function clearError() {
    audioErrorBox.textContent = "";
    audioErrorBox.classList.add("hidden");
  }

  // ===== Audio Helpers =====
  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function updateAudioUI(isPlaying) {
    iconPlay.classList.toggle("hidden", isPlaying);
    iconPause.classList.toggle("hidden", !isPlaying);
    btnPlayPause.setAttribute("aria-label", isPlaying ? "Jeda Audio" : "Putar Audio");
    waveformBars.classList.toggle("playing", isPlaying);
  }

  function updateAudioProgress() {
    const duration = audioPlayer.duration || 0;
    const current = audioPlayer.currentTime || 0;
    const ratio = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0;

    audioProgressFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    audioTime.textContent = `${formatTime(current)} / ${formatTime(duration)}`;
    waveformBars.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));

    const playedCount = Math.round(ratio * waveBarNodes.length);
    waveBarNodes.forEach((bar, idx) => {
      bar.classList.toggle("played", idx < playedCount);
    });
  }

  async function loadRandomAudio() {
    audioPlayer.pause();
    audioPlayer.currentTime = 0;
    updateAudioUI(false);
    updateAudioProgress();
    audioStatusHint.textContent = "Memuat audio kata...";

    try {
      const query = currentAudioFilename
        ? `?exclude=${encodeURIComponent(currentAudioFilename)}`
        : "";
      const res = await fetch(`/api/audio/random${query}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Gagal memuat audio.");
      }
      const data = await res.json();
      currentAudioFilename = data.filename;
      audioPlayer.src = data.url;
      audioPlayer.load();
      audioStatusHint.textContent = "Tekan tombol play untuk mendengarkan kata";
    } catch (err) {
      audioStatusHint.textContent = "Audio tidak dapat dimuat.";
      showError(err.message);
    }
  }

  btnPlayPause.addEventListener("click", async () => {
    clearError();
    if (!audioPlayer.src) {
      await loadRandomAudio();
    }
    if (audioPlayer.paused) {
      try {
        await audioPlayer.play();
        updateAudioUI(true);
        audioStatusHint.textContent = "Mendengarkan audio... tuliskan kata di kertas";
      } catch {
        showError("Browser memblokir pemutaran audio. Coba klik tombol play lagi.");
      }
    } else {
      audioPlayer.pause();
      updateAudioUI(false);
      audioStatusHint.textContent = "Audio dijeda. Tekan play untuk melanjutkan";
    }
  });

  audioPlayer.addEventListener("loadedmetadata", updateAudioProgress);
  audioPlayer.addEventListener("timeupdate", updateAudioProgress);
  audioPlayer.addEventListener("ended", () => {
    updateAudioUI(false);
    updateAudioProgress();
    audioStatusHint.textContent = "Audio selesai. Kamu dapat memutar ulang atau unggah foto";
  });

  // Allow clicking on waveform to seek audio progress
  waveformBars.addEventListener("click", (e) => {
    if (!audioPlayer.duration) return;
    const rect = waveformBars.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    audioPlayer.currentTime = ratio * audioPlayer.duration;
    updateAudioProgress();
  });

  // ===== Photo Selection & Preview =====
  function setSelectedPhoto(file) {
    if (!file) return;
    clearError();
    selectedFile = file;

    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    previewObjectUrl = URL.createObjectURL(file);

    photoPreview.src = previewObjectUrl;
    photoPreview.classList.remove("hidden");
    photoPlaceholder.classList.add("hidden");
    photoFilename.textContent = file.name || "foto_tulisan.jpg";
    photoFilename.classList.remove("hidden");
  }

  function resetPhotoState() {
    selectedFile = null;
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    photoPreview.src = "";
    photoPreview.classList.add("hidden");
    photoPlaceholder.classList.remove("hidden");
    photoFilename.textContent = "";
    photoFilename.classList.add("hidden");
    inputGallery.value = "";
    inputCameraFallback.value = "";
    clearError();
  }

  // ===== Upload Choice Modal =====
  function openChoiceModal() {
    modalUploadChoice.classList.remove("hidden");
  }

  function closeChoiceModal() {
    modalUploadChoice.classList.add("hidden");
  }

  btnUploadPhoto.addEventListener("click", openChoiceModal);
  btnCloseChoice.addEventListener("click", closeChoiceModal);
  modalUploadChoice.addEventListener("click", (e) => {
    if (e.target === modalUploadChoice) closeChoiceModal();
  });

  btnChooseGallery.addEventListener("click", () => {
    closeChoiceModal();
    inputGallery.click();
  });

  inputGallery.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedPhoto(e.target.files[0]);
    }
  });

  inputCameraFallback.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedPhoto(e.target.files[0]);
    }
  });

  // ===== Camera Modal (WebRTC + Fallback) =====
  function stopCameraStream() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    cameraVideo.srcObject = null;
  }

  function closeCameraModal() {
    stopCameraStream();
    modalCamera.classList.add("hidden");
  }

  async function startCamera() {
    stopCameraStream();
    cameraStatus.textContent = "Membuka kamera...";

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      closeCameraModal();
      inputCameraFallback.click();
      return;
    }

    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode } },
        audio: false,
      });
      cameraVideo.srcObject = cameraStream;
      await cameraVideo.play();
      cameraStatus.textContent = "Arahkan kamera ke tulisan tangan lalu tekan Ambil Foto.";
    } catch {
      closeCameraModal();
      inputCameraFallback.click();
    }
  }

  btnChooseCamera.addEventListener("click", () => {
    closeChoiceModal();
    modalCamera.classList.remove("hidden");
    startCamera();
  });

  btnCloseCamera.addEventListener("click", closeCameraModal);
  modalCamera.addEventListener("click", (e) => {
    if (e.target === modalCamera) closeCameraModal();
  });

  btnSwitchCamera.addEventListener("click", () => {
    facingMode = facingMode === "environment" ? "user" : "environment";
    startCamera();
  });

  btnCapturePhoto.addEventListener("click", () => {
    if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) return;

    cameraCanvas.width = cameraVideo.videoWidth;
    cameraCanvas.height = cameraVideo.videoHeight;
    const ctx = cameraCanvas.getContext("2d");
    ctx.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);

    cameraCanvas.toBlob(
      (blob) => {
        if (!blob) return;
        const capturedFile = new File([blob], `kamera_${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        setSelectedPhoto(capturedFile);
        closeCameraModal();
      },
      "image/jpeg",
      0.92
    );
  });

  // ===== Predict & Render Result =====
  function translateReaderError(detail) {
    const map = {
      "File is empty!": "File gambar kosong. Silakan unggah foto kembali.",
      "File is not a valid image!": "File bukan gambar yang valid.",
      "Photo is not handwrite!": "Foto tidak terdeteksi sebagai tulisan tangan di atas kertas.",
      "Handwrite is not found!": "Tulisan tangan tidak ditemukan pada foto. Pastikan kontras tulisan jelas.",
      "Please provide a proper handwrite photo": "Pencahayaan foto terlalu gelap. Gunakan kertas putih dengan cahaya cukup.",
      "Photo is too compact and cannot find handwrite.": "Foto terlalu ramai/padat sehingga huruf sulit dideteksi. Foto hanya bagian tulisan saja.",
      "Handwrite is not detected.": "Huruf tulisan tangan tidak terdeteksi. Silakan foto ulang dengan lebih jelas.",
      "Please provide one word photo only.": "Harap unggah foto yang hanya berisi satu kata saja.",
      "Please provide one word photo only": "Harap unggah foto yang hanya berisi satu kata saja.",
    };
    return map[detail] || detail || "Terjadi kesalahan saat menganalisis foto.";
  }

  function formatClassName(name) {
    const labels = {
      normal: "Normal",
      reversal: "Terbalik (Reversal)",
      corrected: "Terkoreksi (Corrected)",
    };
    return labels[name] || name;
  }

  function renderResult(data) {
    const risk = data.risk || {};
    const uncertainty = data.uncertainty || {};
    const percent = Number(risk.score_risk_percentage ?? 0);
    const category = risk.category || (percent > 50 ? "high" : "low");
    const letterCount = data.letter_count ?? 0;
    const revRatioPct = ((Number(risk.ratio_letter_reversal ?? 0)) * 100).toFixed(1);
    const meanConfPct = ((Number(uncertainty.mean_confidence ?? 0)) * 100).toFixed(1);

    resultPercentage.textContent = `${percent}%`;

    resultBadge.classList.remove("badge-low", "badge-high", "badge-uncertain");

    if (category === "uncertain") {
      resultBadge.textContent = "Hasil Belum Pasti — Silakan Coba Lagi";
      resultBadge.classList.add("badge-uncertain");
      resultDynamicDiagnosis.innerHTML =
        `Berdasarkan analisis terhadap <strong>${letterCount} huruf</strong>, tingkat ketidakpastian model cukup tinggi ` +
        `(rata-rata keyakinan <strong>${meanConfPct}%</strong>) dengan skor sementara <strong>${percent}%</strong>. ` +
        `Hasil belum dapat disimpulkan secara pasti. Silakan tekan <strong>Ulangi Tes</strong> dan ambil foto tulisan tangan ` +
        `di atas kertas putih polos dengan pencahayaan terang serta fokus yang jelas.`;
    } else if (category === "high" || percent > 50) {
      resultBadge.textContent = "High Risk of Dyslexia";
      resultBadge.classList.add("badge-high");
      resultDynamicDiagnosis.innerHTML =
        `Hasil screening menunjukkan persentase kemungkinan disleksia sebesar <strong>${percent}%</strong> (&gt; 50%), ` +
        `sehingga masuk kategori <strong>High Risk of Dyslexia</strong> (kemungkinan terdapat indikasi disleksia). ` +
        `Dari <strong>${letterCount} huruf</strong> yang dianalisis, terdeteksi rasio huruf terbalik sebesar ` +
        `<strong>${revRatioPct}%</strong> dengan pola dominan <strong>${formatClassName(data.dominant_prediction)}</strong>. ` +
        `Disarankan untuk melakukan evaluasi lanjutan bersama psikolog pendidikan atau tenaga profesional.`;
    } else {
      resultBadge.textContent = "Low Risk of Dyslexia";
      resultBadge.classList.add("badge-low");
      resultDynamicDiagnosis.innerHTML =
        `Hasil screening menunjukkan persentase kemungkinan disleksia sebesar <strong>${percent}%</strong> (&le; 50%), ` +
        `sehingga masuk kategori <strong>Low Risk of Dyslexia</strong> (risiko rendah terhadap indikasi disleksia). ` +
        `Dari <strong>${letterCount} huruf</strong> yang dianalisis, rasio huruf terbalik tercatat sebesar ` +
        `<strong>${revRatioPct}%</strong> dengan pola dominan <strong>${formatClassName(data.dominant_prediction)}</strong>.`;
    }

    resultLetterCount.textContent = `${letterCount} huruf`;
    resultDominant.textContent = formatClassName(data.dominant_prediction || "-");
    resultReversalRatio.textContent = `${revRatioPct}%`;
    resultConfidence.textContent = `${meanConfPct}%`;

    resultLetterDetails.innerHTML = "";
    const details = Array.isArray(data.detail_per_letter) ? data.detail_per_letter : [];
    details.forEach((item) => {
      const chip = document.createElement("span");
      chip.className = `letter-chip pred-${item.prediction}`;
      const confPct = Math.round(Number(item.confidence ?? 0) * 100);
      chip.textContent = `Huruf #${item.letter_index}: ${formatClassName(item.prediction)} (${confPct}%)`;
      resultLetterDetails.appendChild(chip);
    });
  }

  // ===== Main Flow Event Listeners =====
  // Welcome -> Rules
  btnStart.addEventListener("click", () => {
    showScreen("rules");
  });

  // Rules -> Audio
  btnStartTest.addEventListener("click", () => {
    resetPhotoState();
    showScreen("audio");
    loadRandomAudio();
  });

  // Audio -> Analyze -> Result
  btnAnalyze.addEventListener("click", async () => {
    clearError();
    if (!selectedFile) {
      showError("Silakan unggah atau ambil foto tulisan tanganmu terlebih dahulu.");
      return;
    }

    audioPlayer.pause();
    updateAudioUI(false);

    btnAnalyze.disabled = true;
    btnAnalyzeText.textContent = "Menganalisa...";

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/predict", {
        method: "POST",
        body: formData,
      });

      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(translateReaderError(payload.detail));
      }

      renderResult(payload);
      showScreen("result");
    } catch (err) {
      showError(err.message || "Gagal memproses analisa.");
    } finally {
      btnAnalyze.disabled = false;
      btnAnalyzeText.textContent = "Analisa";
    }
  });

  // Result -> Audio 1 (Ulangi Tes)
  btnRetryTest.addEventListener("click", () => {
    resetPhotoState();
    showScreen("audio");
    loadRandomAudio();
  });

  // Close modals on Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!modalUploadChoice.classList.contains("hidden")) closeChoiceModal();
      if (!modalCamera.classList.contains("hidden")) closeCameraModal();
    }
  });

  // Initialize UI
  initWaveform();
})();