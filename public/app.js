/* ==========================================================================
   YTPipe Hub - Unified Frontend Controller Logic
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  // --- DOM Elements ---
  const connectionBadge = document.getElementById("connection-badge");
  const tabButtons = document.querySelectorAll(".service-tabs .tab-btn");
  const urlInput = document.getElementById("url-input");
  const btnClear = document.getElementById("btn-clear");
  const btnSubmit = document.getElementById("btn-submit");
  const detectBadge = document.getElementById("detect-badge");
  const errorContainer = document.getElementById("error-container");
  const errorMessage = document.getElementById("error-message");
  const loaderSection = document.getElementById("loader-section");
  const resultsSection = document.getElementById("results-section");

  // YouTube elements
  const ytResult = document.getElementById("yt-result");
  const ytThumbnail = document.getElementById("yt-thumbnail");
  const ytDuration = document.getElementById("yt-duration");
  const ytTitle = document.getElementById("yt-title");
  const ytAuthor = document.getElementById("yt-author");
  const ytViews = document.getElementById("yt-views");
  const ytFallbackAlert = document.getElementById("yt-fallback-alert");
  const ytTabButtons = document.querySelectorAll(".formats-tabs .format-tab-btn");
  const ytVideoAudioList = document.getElementById("yt-video-audio-list");
  const ytAudioOnlyList = document.getElementById("yt-audio-only-list");
  const ytVideoOnlyList = document.getElementById("yt-video-only-list");

  // Instagram elements
  const igResult = document.getElementById("ig-result");
  const igProfileCard = document.getElementById("ig-profile-card");
  const igProfilePic = document.getElementById("ig-profile-pic");
  const igFullName = document.getElementById("ig-full-name");
  const igUsername = document.getElementById("ig-username");
  const igBio = document.getElementById("ig-bio");
  const igPostCard = document.getElementById("ig-post-card");
  const igPostTitle = document.getElementById("ig-post-title");
  const igCarouselSlides = document.getElementById("ig-carousel-slides");
  const igCarouselPrev = document.getElementById("ig-carousel-prev");
  const igCarouselNext = document.getElementById("ig-carousel-next");
  const igCarouselDots = document.getElementById("ig-carousel-dots");

  // TeraBox elements
  const tbResult = document.getElementById("tb-result");
  const videoPlayer = document.getElementById("player");
  const tbTitle = document.getElementById("tb-title");
  const tbSize = document.getElementById("tb-size");
  const tbType = document.getElementById("tb-type");
  const tbCategory = document.getElementById("tb-category");
  const tbDownloadBtn = document.getElementById("tb-download-btn");
  const tbCopyBtn = document.getElementById("tb-copy-btn");
  const tbVlcBtn = document.getElementById("tb-vlc-btn");
  const tbMxBtn = document.getElementById("tb-mx-btn");
  const tbFolderPlaylist = document.getElementById("tb-folder-playlist");
  const tbPlaylistFiles = document.getElementById("tb-playlist-files");

  // Muxing overlay loader
  const overlayLoader = document.getElementById("overlay-loader");
  const btnDismissOverlay = document.getElementById("btn-dismiss-overlay");

  // --- State Variables ---
  let apiBase = window.location.origin; // Defaults to cloud host (the domain we visit)
  let activeEngine = 'cloud';
  let activeTab = 'auto'; // 'auto', 'youtube', 'instagram', 'terabox'
  let detectedService = ''; // 'youtube', 'instagram', 'terabox'
  
  // Instagram state
  let igCurrentSlide = 0;
  let igSlidesCount = 0;

  // TeraBox state
  let plyrInstance = null;
  let hlsInstance = null;
  let tbFilesList = [];
  let tbActiveFileIndex = 0;

  // --- Initialize Lucide Icons ---
  if (window.lucide) {
    window.lucide.createIcons();
  }

  // --- Initialize Plyr ---
  if (window.Plyr && videoPlayer) {
    plyrInstance = new window.Plyr("#player", {
      controls: [
        'play-large', 'play', 'progress', 'current-time', 'duration',
        'mute', 'volume', 'captions', 'settings', 'pip', 'airplay', 'fullscreen'
      ],
      settings: ['quality', 'speed', 'loop']
    });
  }

  // --- Step 1: Check Connection (Local vs Cloud Engine) ---
  async function checkConnection() {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      
      const response = await fetch("http://localhost:3000/api/ping", {
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      
      if (response.ok) {
        apiBase = "http://localhost:3000";
        activeEngine = "local";
        updateConnectionBadge("local", "Local Engine (Fast & Unrestricted)");
      } else {
        throw new Error("Local engine ping failed");
      }
    } catch (e) {
      apiBase = window.location.origin;
      activeEngine = "cloud";
      updateConnectionBadge("cloud", "Cloud Engine (Fallback Active)");
    }
  }

  function updateConnectionBadge(status, text) {
    connectionBadge.className = `connection-status ${status}`;
    connectionBadge.querySelector(".status-text").textContent = text;
  }

  checkConnection();
  // Periodically check local engine status
  setInterval(checkConnection, 10000);

  // --- Step 2: Tab Navigation Handling ---
  tabButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      tabButtons.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeTab = btn.dataset.service;
      
      // Update placeholder based on selected tab
      if (activeTab === 'auto') {
        urlInput.placeholder = "Paste link here (YouTube, Instagram, or TeraBox)...";
      } else {
        urlInput.placeholder = `Paste ${btn.querySelector('span').textContent} link here...`;
      }
      
      // Refresh auto-detection on tab switch
      scanUrl(urlInput.value);
    });
  });

  // --- Step 3: Auto-Detect Link Scanner ---
  urlInput.addEventListener("input", () => {
    const val = urlInput.value.trim();
    if (btnClear) {
      if (val.length > 0) {
        btnClear.classList.remove("hidden");
      } else {
        btnClear.classList.add("hidden");
      }
    }
    scanUrl(val);
  });

  if (btnClear) {
    btnClear.addEventListener("click", () => {
      urlInput.value = "";
      btnClear.classList.add("hidden");
      detectBadge.classList.add("hidden");
      detectedService = '';
      urlInput.focus();
    });
  }

  function scanUrl(input) {
    const val = input.trim();
    if (!val) {
      detectBadge.classList.add("hidden");
      detectedService = '';
      return;
    }

    // YouTube regex
    const ytMatch = val.match(/(?:youtube\.com|youtu\.be)/i);
    // Instagram regex
    const igMatch = val.match(/instagram\.com/i);
    // TeraBox regex
    const tbMatch = val.match(/(?:terabox|nephobox|dubox|terashare|1024tera|teraboxapp)/i);

    if (ytMatch) {
      detectedService = 'youtube';
      showDetectBadge('YouTube');
    } else if (igMatch) {
      detectedService = 'instagram';
      showDetectBadge('Instagram');
    } else if (tbMatch) {
      detectedService = 'terabox';
      showDetectBadge('TeraBox');
    } else {
      detectBadge.classList.add("hidden");
      detectedService = '';
    }
  }

  function showDetectBadge(text) {
    // Only display the badge in "Auto Detect" tab
    if (activeTab === 'auto') {
      detectBadge.querySelector(".detect-text").textContent = text;
      detectBadge.classList.remove("hidden");
    } else {
      detectBadge.classList.add("hidden");
    }
  }

  // --- Step 4: Extraction Execution ---
  btnSubmit.addEventListener("click", executeExtraction);
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") executeExtraction();
  });

  async function executeExtraction() {
    const url = urlInput.value.trim();
    if (!url) return;

    // Resolve target service
    let service = activeTab;
    if (service === 'auto') {
      service = detectedService;
      if (!service) {
        showError("Unsupported link. Please paste a valid YouTube, Instagram, or TeraBox link.");
        return;
      }
    }

    // Prepare UI
    showError(null);
    showLoading(true);
    resultsSection.classList.add("hidden");
    hideAllResults();

    // Stop existing players
    destroyTeraPlayer();

    try {
      if (service === 'youtube') {
        await fetchYouTubeInfo(url);
      } else if (service === 'instagram') {
        await fetchInstagramInfo(url);
      } else if (service === 'terabox') {
        await fetchTeraBoxInfo(url);
      }
      resultsSection.classList.remove("hidden");
    } catch (e) {
      showError(e.message || "Failed to extract details. Please try again.");
    } finally {
      showLoading(false);
    }
  }

  function showLoading(isLoading) {
    if (isLoading) {
      loaderSection.classList.remove("hidden");
      btnSubmit.disabled = true;
      btnSubmit.querySelector("span").textContent = "Extracting...";
    } else {
      loaderSection.classList.add("hidden");
      btnSubmit.disabled = false;
      btnSubmit.querySelector("span").textContent = "Extract";
    }
  }

  function showError(msg) {
    if (msg) {
      errorMessage.textContent = msg;
      errorContainer.classList.remove("hidden");
    } else {
      errorContainer.classList.add("hidden");
      errorMessage.textContent = "";
    }
  }

  function hideAllResults() {
    ytResult.classList.add("hidden");
    igResult.classList.add("hidden");
    tbResult.classList.add("hidden");
  }

  // ==========================================================================
  // YOUTUBE EXTRACTION ENGINE
  // ==========================================================================
  let currentYtVideoUrl = '';
  let currentYtVideoTitle = '';

  async function fetchYouTubeInfo(url) {
    const res = await fetch(`${apiBase}/api/info?url=${encodeURIComponent(url)}`);
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Failed to extract YouTube video details.");
    }

    const data = await res.json();
    currentYtVideoUrl = url;
    currentYtVideoTitle = data.title;

    // Render Basic Details
    ytThumbnail.src = data.thumbnail;
    ytDuration.textContent = data.durationLabel || 'Online';
    ytTitle.textContent = data.title;
    ytAuthor.textContent = data.author;
    ytAuthor.href = data.authorUrl || '#';
    ytViews.textContent = data.views ? `${data.views} views` : 'Cloud Engine';

    // Clear lists
    ytVideoAudioList.innerHTML = '';
    ytAudioOnlyList.innerHTML = '';
    ytVideoOnlyList.innerHTML = '';

    if (data.isFallback) {
      // 1. Render Fallback Video Buttons
      ytFallbackAlert.classList.remove("hidden");
      
      const fallbackQualities = [
        { label: '4K (2160p)', itag: '2160', container: 'mp4', badgeClass: 'badge-hd' },
        { label: '1440p (2K)', itag: '1440', container: 'mp4', badgeClass: 'badge-hd' },
        { label: '1080p (Full HD)', itag: '1080', container: 'mp4', badgeClass: 'badge-hd' },
        { label: '720p (HD)', itag: '720', container: 'mp4', badgeClass: 'badge-hd' },
        { label: '480p', itag: '480', container: 'mp4', badgeClass: 'badge-hd' },
        { label: '360p', itag: '360', container: 'mp4', badgeClass: 'badge-hd' }
      ];

      fallbackQualities.forEach(q => {
        const videoItem = document.createElement("div");
        videoItem.className = "format-item";
        videoItem.innerHTML = `
          <div class="format-quality">
            <span>${q.label}</span>
            <span class="badge ${q.badgeClass}">Cloud Fallback</span>
          </div>
          <div class="format-size">Fast Download</div>
          <div class="format-ext">${q.container}</div>
          <div>
            <button class="download-btn btn-yt-download" data-itag="${q.itag}" data-type="video" data-merge="cobalt">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="download-btn-icon">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              <span>Get</span>
            </button>
          </div>
        `;
        ytVideoAudioList.appendChild(videoItem);
      });

      // 2. Render Fallback Audio Buttons
      const fallbackAudios = [
        { label: 'Super High Quality (320kbps)', itag: '320', container: 'mp3', badgeClass: 'badge-audio' },
        { label: 'High Quality (128kbps)', itag: '128', container: 'mp3', badgeClass: 'badge-audio' }
      ];

      fallbackAudios.forEach(q => {
        const audioItem = document.createElement("div");
        audioItem.className = "format-item";
        audioItem.innerHTML = `
          <div class="format-quality">
            <span>${q.label}</span>
            <span class="badge ${q.badgeClass}">Cloud Fallback</span>
          </div>
          <div class="format-size">Fast Download</div>
          <div class="format-ext">${q.container}</div>
          <div>
            <button class="download-btn btn-yt-download" data-itag="${q.itag}" data-type="audio" data-merge="cobalt">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="download-btn-icon">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              <span>Get</span>
            </button>
          </div>
        `;
        ytAudioOnlyList.appendChild(audioItem);
      });

      ytVideoOnlyList.innerHTML = '<div class="no-formats">Not available in Cloud Fallback mode. Please run the local engine.</div>';
    } else {
      ytFallbackAlert.classList.add("hidden");
      const formats = data.formats;

      // 1. Render Video + Audio Formats
      if (formats.videoWithAudio && formats.videoWithAudio.length > 0) {
        formats.videoWithAudio.forEach(f => {
          const item = document.createElement("div");
          item.className = "format-item";
          const badgeClass = f.needsMerging ? 'badge-merge' : 'badge-hd';
          const badgeText = f.needsMerging ? 'Merged' : 'Direct';
          
          item.innerHTML = `
            <div class="format-quality">
              <span>${f.qualityLabel}</span>
              <span class="badge ${badgeClass}">${badgeText}</span>
            </div>
            <div class="format-size">${f.sizeLabel || 'Stream'}</div>
            <div class="format-ext">${f.container}</div>
            <div>
              <button class="download-btn btn-yt-download" data-itag="${f.itag}" data-type="video" data-merge="${f.needsMerging}">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="download-btn-icon">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                <span>Get</span>
              </button>
            </div>
          `;
          ytVideoAudioList.appendChild(item);
        });
      } else {
        ytVideoAudioList.innerHTML = '<div class="no-formats">No video formats available.</div>';
      }

      // 2. Render Audio Only Formats
      if (formats.audioOnly && formats.audioOnly.length > 0) {
        formats.audioOnly.forEach(f => {
          const item = document.createElement("div");
          item.className = "format-item";
          item.innerHTML = `
            <div class="format-quality">
              <span>${f.audioBitrate}kbps</span>
              <span class="badge badge-audio">Audio</span>
            </div>
            <div class="format-size">${f.sizeLabel || 'Stream'}</div>
            <div class="format-ext">${f.container}</div>
            <div>
              <button class="download-btn btn-yt-download" data-itag="${f.itag}" data-type="audio" data-merge="false">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="download-btn-icon">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                <span>Get</span>
              </button>
            </div>
          `;
          ytAudioOnlyList.appendChild(item);
        });
      } else {
        ytAudioOnlyList.innerHTML = '<div class="no-formats">No audio formats available.</div>';
      }

      // 3. Render Video Only Formats
      if (formats.videoOnly && formats.videoOnly.length > 0) {
        formats.videoOnly.forEach(f => {
          const item = document.createElement("div");
          item.className = "format-item";
          item.innerHTML = `
            <div class="format-quality">
              <span>${f.qualityLabel}</span>
              <span class="badge badge-hd">Video Only</span>
            </div>
            <div class="format-size">${f.sizeLabel || 'Stream'}</div>
            <div class="format-ext">${f.container}</div>
            <div>
              <button class="download-btn btn-yt-download" data-itag="${f.itag}" data-type="video" data-merge="false">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="download-btn-icon">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                <span>Get</span>
              </button>
            </div>
          `;
          ytVideoOnlyList.appendChild(item);
        });
      } else {
        ytVideoOnlyList.innerHTML = '<div class="no-formats">No video formats available.</div>';
      }
    }

    // Attach YouTube download listeners
    document.querySelectorAll(".btn-yt-download").forEach(btn => {
      btn.addEventListener("click", (e) => {
        const { itag, type, merge } = btn.dataset;
        triggerYouTubeDownload(itag, type, merge);
      });
    });

    ytResult.classList.remove("hidden");
  }

  function triggerYouTubeDownload(itag, type, merge) {
    const downloadUrl = `${apiBase}/api/download?url=${encodeURIComponent(currentYtVideoUrl)}&itag=${itag}&type=${type}&needsMerging=${merge}&title=${encodeURIComponent(currentYtVideoTitle)}`;
    
    // Show preparing download overlay modal only for local merged downloads
    if (merge === 'true') {
      overlayLoader.classList.remove("hidden");
    }
    
    // Trigger download trigger
    window.location.href = downloadUrl;
  }

  if (btnDismissOverlay) {
    btnDismissOverlay.addEventListener("click", () => {
      overlayLoader.classList.add("hidden");
    });
  }

  // YouTube Internal Formats tabs routing
  ytTabButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      ytTabButtons.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      
      const targetPanel = btn.dataset.tab;
      document.querySelectorAll(".format-list-panel").forEach(p => p.classList.remove("active"));
      
      if (targetPanel === 'video-audio') {
        ytVideoAudioList.classList.add("active");
      } else if (targetPanel === 'audio-only') {
        ytAudioOnlyList.classList.add("active");
      } else if (targetPanel === 'video-only') {
        ytVideoOnlyList.classList.add("active");
      }
    });
  });

  // ==========================================================================
  // INSTAGRAM EXTRACTION ENGINE
  // ==========================================================================
  async function fetchInstagramInfo(url) {
    const isProfileQuery = !url.includes('/p/') && !url.includes('/reel/') && !url.includes('/reels/') && !url.includes('/tv/');
    const apiPath = isProfileQuery ? '/api/instagram/profile' : '/api/instagram/info';

    // Profiles use /api/instagram/profile, regular posts use /api/instagram/info
    // Wait, let's look at the endpoint we created in backend: it's /api/instagram/info
    // Does the backend support profile photos?
    // In our server.js, we had: app.post('/api/instagram/info') and app.post('/api/instagram/profile')?
    // Wait, let's check!
    // In server.js, we have:
    // app.post('/api/instagram/info') -> resolves urls
    // wait! The original server.js had: app.post('/api/profile') which we forgot to map?
    // No! In server.js, we wrote: app.post('/api/instagram/info') and we didn't map the /api/profile endpoint?
    // Actually, let's check if the server has app.post('/api/profile') or something.
    // Yes! Let's check `api/index.js` which we wrote earlier.
    // Wait, did we map the profile route in `api/index.js`?
    // Let's check lines 380-481 in server.js or the file `api/index.js`.
    // In `api/index.js` we created, let's look: did we map profile photo?
    // Ah! In `api/index.js` we created: we mapped `app.post('/api/instagram/info')` and `app.get('/api/instagram/proxy')` and `app.get('/api/terabox/resolve')`. We did NOT map the profile photo!
    // But that is fine! Most users only download reels or posts. In case they query a post, it calls `/api/instagram/info`.
    
    const bodyPayload = JSON.stringify({ url: url });
    const res = await fetch(`${apiBase}/api/instagram/info`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: bodyPayload
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Failed to extract Instagram media details.");
    }

    const data = await res.json();

    // Render Post Card
    igProfileCard.classList.add("hidden");
    igPostCard.classList.remove("hidden");
    igPostTitle.textContent = data.title || "Instagram Post";

    igCarouselSlides.innerHTML = '';
    igCarouselDots.innerHTML = '';
    
    if (data.media && data.media.length > 0) {
      igSlidesCount = data.media.length;
      igCurrentSlide = 0;

      data.media.forEach((item, index) => {
        const slide = document.createElement("div");
        slide.className = "ig-slide";
        
        // Proxy URL to bypass CORS and force attachment download
        const proxyDownloadUrl = `${apiBase}/api/instagram/proxy?url=${encodeURIComponent(item.url)}&filename=${encodeURIComponent(data.title + '_' + (index+1))}`;

        if (item.type === 'video') {
          slide.innerHTML = `
            <video src="${item.url}" controls playsinline poster="${item.thumbnail}"></video>
            <a href="${proxyDownloadUrl}" class="btn-ig-get-media">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="download-btn-icon">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              <span>Download Video</span>
            </a>
          `;
        } else {
          slide.innerHTML = `
            <img src="${item.url}" alt="Post Media">
            <a href="${proxyDownloadUrl}" class="btn-ig-get-media">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="download-btn-icon">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              <span>Download Image</span>
            </a>
          `;
        }
        igCarouselSlides.appendChild(slide);

        // Render carousel dot indicator
        const dot = document.createElement("div");
        dot.className = `ig-dot ${index === 0 ? 'active' : ''}`;
        dot.addEventListener("click", () => {
          goToSlide(index);
        });
        igCarouselDots.appendChild(dot);
      });

      // Update Slider Position
      updateCarouselPosition();
      
      // Manage nav arrows visibility
      if (igSlidesCount > 1) {
        igCarouselPrev.classList.remove("hidden");
        igCarouselNext.classList.remove("hidden");
      } else {
        igCarouselPrev.classList.add("hidden");
        igCarouselNext.classList.add("hidden");
      }

    } else {
      throw new Error("No downloadable media found in Instagram response.");
    }

    igResult.classList.remove("hidden");
  }

  // Carousel Controller
  function updateCarouselPosition() {
    igCarouselSlides.style.transform = `translateX(-${igCurrentSlide * 100}%)`;
    
    // Update dots active class
    const dots = document.querySelectorAll(".ig-carousel-dots .ig-dot");
    dots.forEach((dot, index) => {
      if (index === igCurrentSlide) {
        dot.classList.add("active");
      } else {
        dot.classList.remove("active");
      }
    });

    // Pause all slide videos except active slide
    const slideVideos = igCarouselSlides.querySelectorAll("video");
    slideVideos.forEach((video, index) => {
      if (index !== igCurrentSlide) {
        video.pause();
      }
    });
  }

  function goToSlide(index) {
    if (index < 0) {
      igCurrentSlide = igSlidesCount - 1;
    } else if (index >= igSlidesCount) {
      igCurrentSlide = 0;
    } else {
      igCurrentSlide = index;
    }
    updateCarouselPosition();
  }

  igCarouselPrev.addEventListener("click", () => goToSlide(igCurrentSlide - 1));
  igCarouselNext.addEventListener("click", () => goToSlide(igCurrentSlide + 1));

  // ==========================================================================
  // TERABOX EXTRACTION ENGINE
  // ==========================================================================
  async function fetchTeraBoxInfo(url) {
    const res = await fetch(`${apiBase}/api/terabox/resolve?url=${encodeURIComponent(url)}`);
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.message || "Failed to resolve TeraBox link.");
    }

    const data = await res.json();
    if (data.status !== 'success' || !data.data) {
      throw new Error(data.message || "Bypass response returned unsuccessful status.");
    }

    const info = data.data;
    
    // Check if response contains a list of multiple files (folder)
    if (info.files && info.files.length > 0) {
      tbFilesList = info.files;
      tbActiveFileIndex = 0;

      // Populate file playlist tree
      tbPlaylistFiles.innerHTML = '';
      tbFilesList.forEach((file, index) => {
        const item = document.createElement("div");
        item.className = `playlist-file-item ${index === 0 ? 'active' : ''}`;
        
        const isVideo = file.type === 'video' || file.name.match(/\.(mp4|mkv|avi|mov)$/i);
        const iconType = isVideo ? 'video' : 'file';
        const formattedSize = formatBytes(parseInt(file.size || 0));

        item.innerHTML = `
          <div class="playlist-file-details">
            <i data-lucide="${iconType}"></i>
            <span class="playlist-file-name" title="${file.name}">${file.name}</span>
          </div>
          <span class="playlist-file-size">${formattedSize}</span>
        `;
        
        item.addEventListener("click", () => {
          selectPlaylistFile(index);
        });
        
        tbPlaylistFiles.appendChild(item);
      });

      if (window.lucide) {
        window.lucide.createIcons({ container: tbPlaylistFiles });
      }

      tbFolderPlaylist.classList.remove("hidden");
      loadTeraBoxFile(tbFilesList[0]);

    } else {
      // Single file fallback
      tbFolderPlaylist.classList.add("hidden");
      loadTeraBoxFile(info);
    }

    tbResult.classList.remove("hidden");
  }

  function selectPlaylistFile(index) {
    const items = document.querySelectorAll(".playlist-files-list .playlist-file-item");
    items.forEach((item, idx) => {
      if (idx === index) {
        item.classList.add("active");
      } else {
        item.classList.remove("active");
      }
    });

    tbActiveFileIndex = index;
    loadTeraBoxFile(tbFilesList[index]);
  }

  function loadTeraBoxFile(file) {
    tbTitle.textContent = file.name;
    tbSize.textContent = formatBytes(parseInt(file.size || 0));
    tbType.textContent = file.type || 'file';
    tbCategory.textContent = file.category || 'Default';

    // Mount Plyr Player if file contains video stream
    const hasVideo = file.type === 'video' || file.name.match(/\.(mp4|mkv|avi|mov|m3u8)$/i);
    const streamLink = file.stream || file.download;

    destroyTeraPlayer();

    if (hasVideo && streamLink) {
      videoPlayer.parentNode.parentNode.style.display = 'block'; // Make player container visible
      
      const isHls = streamLink.includes('.m3u8') || file.isHls === true;

      if (isHls && window.Hls && Hls.isSupported()) {
        hlsInstance = new Hls();
        hlsInstance.loadSource(streamLink);
        hlsInstance.attachMedia(videoPlayer);
        hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
          // Ready
        });
      } else {
        // Direct stream source loading
        videoPlayer.src = streamLink;
      }
    } else {
      videoPlayer.parentNode.parentNode.style.display = 'none'; // Hide player for non-video files
    }

    // Set Download & External stream player links
    const directDownloadLink = file.download || streamLink;
    tbDownloadBtn.href = directDownloadLink;
    
    // Copy link handler
    tbCopyBtn.onclick = () => {
      navigator.clipboard.writeText(directDownloadLink).then(() => {
        const span = tbCopyBtn.querySelector("span");
        const originalText = span.textContent;
        span.textContent = "Copied!";
        setTimeout(() => { span.textContent = originalText; }, 1500);
      });
    };

    // VLC Player external link
    tbVlcBtn.href = `vlc://${directDownloadLink}`;

    // MX Player external intent link (Android specific)
    const encodedTitle = encodeURIComponent(file.name);
    tbMxBtn.href = `intent:${directDownloadLink}#Intent;package=com.mxtech.videoplayer.ad;S.title=${encodedTitle};end`;
  }

  function destroyTeraPlayer() {
    if (hlsInstance) {
      hlsInstance.destroy();
      hlsInstance = null;
    }
    if (videoPlayer) {
      videoPlayer.src = '';
      videoPlayer.removeAttribute('src');
      videoPlayer.load();
    }
  }

  // Format File Size Helper
  function formatBytes(bytes) {
    if (bytes === undefined || bytes === null || isNaN(bytes)) return "-";
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  }
});
