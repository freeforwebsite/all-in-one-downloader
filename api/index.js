const express = require('express');
const cors = require('cors');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const dns = require('dns');
const axios = require('axios');
const dotenv = require('dotenv');

// Prefer IPv4 for DNS resolution to prevent timeout issues in sandboxed/restricted environments
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}

dotenv.config();

// ==========================================================================
// 1. Instagram API Patching & Initialization
// ==========================================================================
let instagramPro = null;
let InstagramDownloader = null;
let jerryInstagram = null;

try {
  const ApiClient = require('@xncn/instagramdownloaderpro/dist/api/Api.js');
  const api = ApiClient.default || ApiClient;
  api.get = async function (path) {
    try {
      console.log(`[Patched API] Fetching: https://www.picuki.com${path}`);
      const response = await axios.get(`https://www.picuki.com${path}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Accept-Encoding': 'gzip, deflate, br',
          'Connection': 'keep-alive'
        }
      });
      return { data: response.data };
    } catch (err) {
      console.error(`[Patched API] Request failed for path ${path}:`, err.message);
      throw err;
    }
  };

  const { InstagramService } = require('@xncn/instagramdownloaderpro');
  instagramPro = new InstagramService();
  InstagramDownloader = require('@xncn/instadownloader');
  const instagramApi = require('@jerrycoder/instagram-api');
  jerryInstagram = instagramApi.instagram;
} catch (err) {
  console.error('Failed to initialize Instagram Downloader libraries:', err.message);
}

// ==========================================================================
// 2. Express Server Setup
// ==========================================================================
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Path settings for local / cloud yt-dlp binaries
const binDir = process.env.VERCEL ? os.tmpdir() : path.join(__dirname, '../bin');
const ytdlpPath = path.join(binDir, os.platform() === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const ffmpegDir = path.dirname(require('ffmpeg-static'));

// Ensure the bin directory exists
if (!fs.existsSync(binDir)) {
  fs.mkdirSync(binDir, { recursive: true });
}

// Check for globally installed yt-dlp or fallback to local
async function ensureYtdlp() {
  if (os.platform() === 'win32') {
    if (fs.existsSync(ytdlpPath)) {
      return ytdlpPath;
    }
  } else {
    try {
      cp.execSync('which yt-dlp', { stdio: 'ignore' });
      return 'yt-dlp';
    } catch (e) {
      if (fs.existsSync(ytdlpPath)) {
        return ytdlpPath;
      }
    }
  }

  console.log(`yt-dlp not found. Downloading latest build from GitHub for ${os.platform()}...`);
  await downloadYtdlp();
  return ytdlpPath;
}

// Bootstraps yt-dlp binary from GitHub releases
async function downloadYtdlp() {
  const latestRelease = await getLatestRelease();
  const fileUrl = `https://github.com/yt-dlp/yt-dlp/releases/download/${latestRelease}/${os.platform() === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'}`;
  
  return new Promise((resolve, reject) => {
    https.get(fileUrl, (res) => {
      if (res.statusCode === 302 || res.statusCode === 301) {
        https.get(res.headers.location, (redirectRes) => {
          pipeDownload(redirectRes, resolve, reject);
        });
      } else {
        pipeDownload(res, resolve, reject);
      }
    }).on('error', reject);
  });
}

function pipeDownload(res, resolve, reject) {
  const fileStream = fs.createWriteStream(ytdlpPath);
  res.pipe(fileStream);
  fileStream.on('finish', () => {
    fileStream.close();
    fs.chmodSync(ytdlpPath, '755');
    console.log('yt-dlp downloaded successfully.');
    resolve();
  });
  fileStream.on('error', (err) => {
    fs.unlink(ytdlpPath, () => reject(err));
  });
}

async function getLatestRelease() {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.github.com',
      path: '/repos/yt-dlp/yt-dlp/releases/latest',
      headers: { 'User-Agent': 'Mozilla/5.0' }
    };
    https.get(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve(parsed.tag_name || 'latest');
        } catch (e) {
          resolve('latest');
        }
      });
    }).on('error', reject);
  });
}

// Bootstrap check
ensureYtdlp().catch(err => console.error('Bootstrap of yt-dlp failed:', err.message));

// ==========================================================================
// 3. API Endpoints: Shared & Diagnostic
// ==========================================================================
app.get('/api/ping', (req, res) => {
  res.json({ status: 'pong', message: 'Local Multi-Downloader Engine Online!' });
});

// ==========================================================================
// 4. API Endpoints: YouTube Engine
// ==========================================================================
app.get('/api/info', async (req, res) => {
  const videoUrl = req.query.url;

  if (!videoUrl) {
    return res.status(400).json({ error: 'YouTube URL is required' });
  }

  try {
    const activeYtdlpPath = await ensureYtdlp();

    const args = [
      '--js-runtimes', 'node',
      '--dump-json',
      '--no-playlist',
      '--no-warnings',
      '--no-check-certificate'
    ];
    const cookiesPath = path.join(__dirname, '../cookies.txt');
    console.log('API Info: Cookies file found:', fs.existsSync(cookiesPath));
    if (fs.existsSync(cookiesPath)) {
      args.push('--cookies', cookiesPath);
    }
    if (process.env.PROXY_URL) {
      args.push('--proxy', process.env.PROXY_URL);
    }
    args.push(videoUrl);

    const child = cp.spawn(activeYtdlpPath, args, { windowsHide: true });

    let stdoutData = '';
    let stderrData = '';

    child.stdout.on('data', (data) => {
      stdoutData += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderrData += data.toString();
    });

    child.on('close', async (code) => {
      if (code !== 0) {
        console.error('yt-dlp info failed with code:', code, 'stderr:', stderrData);
        
        // Cloud Fallback: Try YouTube OEmbed to get basic metadata if yt-dlp is blocked
        try {
          const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`;
          const oembedRes = await new Promise((resolve, reject) => {
            https.get(oembedUrl, (response) => {
              let body = '';
              response.on('data', chunk => body += chunk);
              response.on('end', () => {
                try {
                  resolve(JSON.parse(body));
                } catch (e) {
                  reject(e);
                }
              });
            }).on('error', reject);
          });

          const match = videoUrl.match(/(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:[^\/\n\s]+\/\S+\/|(?:v|e(?:mbed)?)\/|\S*?[?&]v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
          const videoId = match ? match[1] : '';

          return res.json({
            isFallback: true,
            title: oembedRes.title || 'YouTube Video',
            author: oembedRes.author_name || 'Unknown Channel',
            thumbnail: oembedRes.thumbnail_url || (videoId ? `https://img.youtube.com/vi/${videoId}/mqdefault.jpg` : ''),
            formats: []
          });
        } catch (oembedError) {
          console.error('OEmbed fallback failed:', oembedError.message);
        }

        const cookiesExist = fs.existsSync(path.join(__dirname, '../cookies.txt'));
        return res.status(400).json({ 
          error: `Failed to extract video details: ${stderrData.trim() || 'Process exited with code ' + code}`,
          cookiesExist: cookiesExist 
        });
      }

      try {
        const info = JSON.parse(stdoutData);
        const duration = parseInt(info.duration || 0);

        const formatsList = info.formats || [];

        const uniqueVideoWithAudio = [];
        const videoOnly = [];
        const audioOnly = [];

        const seenAudio = new Set();
        const seenVideoOnly = new Set();
        const seenMuxed = new Set();
        const seenMerged = new Set();

        const formatBytes = (bytes) => {
          if (!bytes) return 'Stream';
          return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
        };

        let bestAudioBitrate = 128;
        let bestAudioSizePerSec = (128 * 1024) / 8;
        for (const f of formatsList) {
          if (f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none')) {
            const abr = f.abr || f.tbr || 128;
            if (abr > bestAudioBitrate) {
              bestAudioBitrate = abr;
              bestAudioSizePerSec = (abr * 1024) / 8;
            }
          }
        }

        for (const f of formatsList) {
          const hasAudio = f.acodec && f.acodec !== 'none';
          const hasVideo = f.vcodec && f.vcodec !== 'none';

          if (hasAudio && !hasVideo) {
            const bitrate = Math.round(f.abr || f.tbr || 128);
            const ext = f.ext || 'm4a';
            const key = `${ext}_${bitrate}`;

            if (!seenAudio.has(key)) {
              seenAudio.add(key);
              const size = f.filesize || f.filesize_approx || null;
              audioOnly.push({
                itag: f.format_id,
                container: ext,
                audioBitrate: bitrate,
                sizeBytes: size,
                sizeLabel: formatBytes(size)
              });
            }
          }

          let height = f.height || null;
          if (!height && f.resolution) {
            const match = f.resolution.match(/(\d+)x(\d+)/);
            if (match) height = parseInt(match[2]);
          }
          if (!height && f.format_note) {
            const match = f.format_note.match(/(\d+)p/);
            if (match) height = parseInt(match[1]);
          }
          if (!height && hasVideo) {
            height = 360;
          }

          if (hasVideo) {
            const ext = f.ext || 'mp4';
            const fps = f.fps || 30;
            const fpsLabel = fps > 30 ? `${fps}` : '';
            
            let label = `${height}p${fpsLabel}`;
            if (height >= 4320) label += ' (8K)';
            else if (height >= 2160) label += ' (4K)';
            else if (height >= 1440) label += ' (2K)';
            else if (height >= 1080) label += ' (FHD)';
            else if (height >= 720) label += ' (HD)';

            const size = f.filesize || f.filesize_approx || null;

            if (hasAudio) {
              const key = `${height}_${ext}`;
              if (!seenMuxed.has(key)) {
                seenMuxed.add(key);
                uniqueVideoWithAudio.push({
                  itag: f.format_id,
                  container: ext,
                  qualityLabel: label,
                  height: height,
                  fps: fps,
                  sizeBytes: size,
                  sizeLabel: formatBytes(size),
                  needsMerging: false
                });
              }
            }

            if (!hasAudio) {
              const key = `${height}_${ext}_${fps}`;
              if (!seenVideoOnly.has(key)) {
                seenVideoOnly.add(key);
                videoOnly.push({
                  itag: f.format_id,
                  container: ext,
                  qualityLabel: label,
                  height: height,
                  fps: fps,
                  sizeBytes: size,
                  sizeLabel: formatBytes(size)
                });
              }
            }
          }
        }

        for (const v of videoOnly) {
          const key = `${v.height}_${v.container}`;
          const hasMuxed = uniqueVideoWithAudio.some(m => m.height === v.height && m.container === v.container);
          
          if (!hasMuxed && !seenMerged.has(key)) {
            seenMerged.add(key);
            
            let estimatedSize = v.sizeBytes;
            if (estimatedSize) {
              estimatedSize += Math.round(bestAudioSizePerSec * duration);
            }

            uniqueVideoWithAudio.push({
              itag: v.itag,
              container: v.container,
              qualityLabel: v.qualityLabel,
              height: v.height,
              fps: v.fps,
              sizeBytes: estimatedSize || null,
              sizeLabel: formatBytes(estimatedSize),
              needsMerging: true
            });
          }
        }

        uniqueVideoWithAudio.sort((a, b) => {
          if (b.height !== a.height) return b.height - a.height;
          return b.fps - a.fps;
        });
        audioOnly.sort((a, b) => b.audioBitrate - a.audioBitrate);
        videoOnly.sort((a, b) => {
          if (b.height !== a.height) return b.height - a.height;
          return b.fps - a.fps;
        });

        res.json({
          title: info.title || 'YouTube Video',
          description: info.description ? info.description.substring(0, 200) + '...' : '',
          duration: duration,
          durationLabel: new Date(duration * 1000).toISOString().substr(11, 8).replace(/^00:/, ''),
          author: info.uploader || 'Unknown Channel',
          authorUrl: info.channel_url || '#',
          thumbnail: info.thumbnail || 'https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?w=800',
          views: parseInt(info.view_count || 0).toLocaleString(),
          formats: {
            videoWithAudio: uniqueVideoWithAudio,
            audioOnly: audioOnly,
            videoOnly: videoOnly
          }
        });

      } catch (err) {
        console.error('Failed to parse yt-dlp JSON output:', err);
        res.status(500).json({ error: 'Failed to process video metadata from YouTube' });
      }
    });

  } catch (error) {
    console.error('Error in /api/info:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.get('/api/download', async (req, res) => {
  const { url, itag, type, needsMerging, title } = req.query;
  const cookiesPath = path.join(__dirname, '../cookies.txt');

  if (!url || !itag) {
    return res.status(400).send('YouTube URL and format itag are required');
  }

  // Cloud/Fallback mode: route through public Cobalt API instances
  if (needsMerging === 'cobalt') {
    try {
      const isAudioOnly = (type === 'audio');
      console.log(`Cloud Fallback requested. Querying Cobalt API for url: ${url}, audio: ${isAudioOnly}, quality: ${itag}`);
      const cobaltUrl = await getCobaltDownloadUrl(url, isAudioOnly, itag);
      if (cobaltUrl) {
        console.log(`Cloud Fallback Success! Redirecting to: ${cobaltUrl}`);
        return res.redirect(cobaltUrl);
      } else {
        return res.status(500).send('Failed to generate download link via cloud fallback. Please run the local engine.');
      }
    } catch (err) {
      console.error('Cobalt fallback error:', err);
      return res.status(500).send('Internal Server Error during cloud fallback');
    }
  }

  try {
    const activeYtdlpPath = await ensureYtdlp();

    // Use client-provided title or fallback to avoid a slow blocking yt-dlp execution
    const rawTitle = title || 'video';
    const safeTitle = rawTitle.replace(/[^\w\s-]/gi, '').trim() || 'video';

    // Determine output file container/name
    let ext = 'mp4';
    let contentType = 'video/mp4';
    let formatSpec = itag;

    if (type === 'audio') {
      ext = 'mp3';
      contentType = 'audio/mpeg';
      formatSpec = `${itag}/bestaudio`;
    } else if (needsMerging === 'true' || type === 'merged') {
      ext = 'mp4';
      contentType = 'video/mp4';
      formatSpec = `${itag}+bestaudio/best`;
    }

    // Set streaming headers for inline attachment download
    res.header('Content-Disposition', `attachment; filename="${encodeURIComponent(safeTitle)}.${ext}"`);
    res.header('Content-Type', contentType);

    // Prepare yt-dlp arguments to stream straight to stdout (-o -)
    const args = [
      '--js-runtimes', 'node',
      '-f', formatSpec,
      '--ffmpeg-location', ffmpegDir,
      '-o', '-',
      '-N', '8',
      '--no-check-certificate'
    ];
    if (fs.existsSync(cookiesPath)) {
      args.push('--cookies', cookiesPath);
    }
    if (process.env.PROXY_URL) {
      args.push('--proxy', process.env.PROXY_URL);
    }

    if (type === 'audio') {
      args.push('--extract-audio', '--audio-format', 'mp3', '--audio-quality', '0');
    } else if (needsMerging === 'true' || type === 'merged') {
      args.push(
        '--merge-output-format', 'mp4',
        '--postprocessor-args', 'Merger:-f mp4 -movflags frag_keyframe+empty_moov'
      );
    }

    args.push(url);

    console.log(`Starting real-time stream piping: yt-dlp ${args.join(' ')}`);

    const downloadProcess = cp.spawn(activeYtdlpPath, args, { windowsHide: true });

    // Pipe the standard output stream of yt-dlp directly into the HTTP response stream!
    downloadProcess.stdout.pipe(res);

    downloadProcess.stderr.on('data', (data) => {
      const log = data.toString();
      if (log.includes('[download]') && log.includes('%')) {
        // Stream logs optionally visible inside backend diagnostics
      }
    });

    downloadProcess.on('close', (code) => {
      if (code !== 0) {
        console.error('yt-dlp download failed with code:', code);
      }
      res.end();
    });

    res.on('close', () => {
      // Terminate process if user cancels browser download
      if (downloadProcess) {
        downloadProcess.kill();
      }
    });

  } catch (error) {
    console.error('Download route handler failed:', error);
    if (!res.headersSent) {
      res.status(500).send('Server Error: ' + error.message);
    }
  }
});

// ==========================================================================
// 5. API Endpoints: Instagram Downloader Engine
// ==========================================================================
app.post('/api/instagram/info', async (req, res) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({ error: 'Instagram URL is required' });
  }

  console.log(`[Instagram API] Processing download request for URL: ${url}`);

  try {
    let result = null;
    let errorLog = [];

    // Method 0: jerrycoder-instagram-api (Highly stable worker)
    if (jerryInstagram) {
      try {
        console.log('[Instagram API] Attempting download with jerrycoder-instagram-api...');
        const downloadData = await jerryInstagram(url);
        if (downloadData) {
          result = parseJerrycoderResponse(downloadData, url);
        }
      } catch (e) {
        console.error('[Instagram API] jerrycoder-instagram-api failed:', e.message);
        errorLog.push({ method: 'jerrycoder-instagram-api', error: e.message });
      }
    }

    // Method 1: instagramdownloaderpro
    if (instagramPro && (!result || result.media.length === 0)) {
      try {
        console.log('[Instagram API] Attempting download with instagramdownloaderpro...');
        const downloadData = await instagramPro.downloadService.Download(url);
        if (downloadData) {
          result = parseProResponse(downloadData, url);
        }
      } catch (e) {
        console.error('[Instagram API] instagramdownloaderpro failed:', e.message);
        errorLog.push({ method: 'instagramdownloaderpro', error: e.message });
      }
    }

    // Method 2: instadownloader (fallback)
    if (InstagramDownloader && (!result || result.media.length === 0)) {
      try {
        console.log('[Instagram API] Attempting download with instadownloader (fallback)...');
        const downloaderFn = InstagramDownloader.default || InstagramDownloader;
        const fallbackData = await downloaderFn({
          url: url,
          retryCount: 2
        });
        if (fallbackData) {
          result = parseFallbackResponse(fallbackData, url);
        }
      } catch (e) {
        console.error('[Instagram API] instadownloader failed:', e.message);
        errorLog.push({ method: 'instadownloader', error: e.message });
      }
    }

    // Method 3: Direct parsing as a final fallback
    if (!result || result.media.length === 0) {
      try {
        console.log('[Instagram API] Attempting direct embed scrape...');
        result = await directEmbedScrape(url);
      } catch (e) {
        console.error('[Instagram API] Direct embed scrape failed:', e.message);
        errorLog.push({ method: 'directEmbedScrape', error: e.message });
      }
    }

    if (result && result.media && result.media.length > 0) {
      return res.json(result);
    }

    return res.status(422).json({
      error: 'Could not extract download links. Make sure it is a public post, reel, or photo.',
      details: errorLog
    });

  } catch (error) {
    console.error('[Instagram API] General server error during download:', error);
    res.status(500).json({ error: 'Server error processing the request' });
  }
});

// Proxy Instagram Media Downloads to bypass CORS
app.get('/api/instagram/proxy', async (req, res) => {
  const { url, filename } = req.query;

  if (!url) {
    return res.status(400).send('URL is required');
  }

  const targetUrl = decodeURIComponent(url);
  console.log(`[Instagram Proxy] Proxying download from: ${targetUrl}`);

  try {
    const response = await axios({
      method: 'get',
      url: targetUrl,
      responseType: 'stream',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': '*/*',
        'Accept-Encoding': 'gzip, deflate, br',
        'Connection': 'keep-alive',
        'Referer': 'https://www.instagram.com/'
      },
      timeout: 15000
    });

    const contentType = response.headers['content-type'] || 'application/octet-stream';
    res.setHeader('Content-Type', contentType);

    let extension = 'bin';
    if (contentType.includes('video/mp4') || targetUrl.includes('.mp4')) {
      extension = 'mp4';
    } else if (contentType.includes('image/jpeg') || targetUrl.includes('.jpg') || targetUrl.includes('.jpeg')) {
      extension = 'jpg';
    } else if (contentType.includes('image/png') || targetUrl.includes('.png')) {
      extension = 'png';
    }

    const safeFilename = filename 
      ? `${encodeURIComponent(filename.replace(/[^a-zA-Z0-9_-]/g, '_'))}.${extension}`
      : `instagram_media_${Date.now()}.${extension}`;

    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Access-Control-Allow-Origin', '*');

    response.data.pipe(res);
  } catch (error) {
    console.error('[Instagram Proxy] Download proxy failed:', error.message);
    res.status(500).send(`Failed to proxy media: ${error.message}`);
  }
});

// ==========================================================================
// 6. API Endpoints: TeraBox Downloader Engine
// ==========================================================================
app.get('/api/terabox/resolve', async (req, res) => {
  const { url, key, mode } = req.query;

  if (!url) {
    return res.status(400).json({ 
      status: 'error', 
      message: 'Parameter "url" is required.' 
    });
  }

  const targetKey = key || 'supercloudkey';
  const targetMode = mode || 'resolve';
  const targetUrl = `https://terabridge.vercel.app/api/resolve?url=${encodeURIComponent(url)}&key=${encodeURIComponent(targetKey)}&mode=${encodeURIComponent(targetMode)}`;

  console.log(`[TeraBox API] Resolving Terabox URL: ${url}`);

  try {
    const apiRes = await axios.get(targetUrl);
    return res.status(200).json(apiRes.data);
  } catch (error) {
    console.error('[TeraBox API] Proxy Error:', error.message);
    return res.status(error.response ? error.response.status : 500).json({ 
      status: 'error', 
      message: `Failed to resolve TeraBox link: ${error.message}`
    });
  }
});

// ==========================================================================
// 7. Helper Functions & Helper Parsers
// ==========================================================================
async function getCobaltDownloadUrl(videoUrl, isAudioOnly, qualityTag) {
  const instances = [
    'https://api.cobalt.liubquanti.click/',
    'https://cobalt.k6.cz/',
    'https://api.cobalt.tools/'
  ];

  let videoQuality = '1080';
  let audioBitrate = '128';

  if (isAudioOnly) {
    if (qualityTag === '320') audioBitrate = '320';
    else if (qualityTag === '128') audioBitrate = '128';
  } else {
    if (['240', '360', '480', '720', '1080', '1440', '2160'].includes(qualityTag)) {
      videoQuality = qualityTag;
    }
  }

  for (const instance of instances) {
    try {
      const parsed = new URL(instance);
      const payload = JSON.stringify({
        url: videoUrl,
        downloadMode: isAudioOnly ? 'audio' : 'auto',
        videoQuality: videoQuality,
        audioFormat: 'mp3',
        audioBitrate: audioBitrate
      });

      const response = await new Promise((resolve, reject) => {
        const req = https.request({
          hostname: parsed.hostname,
          port: 443,
          path: parsed.pathname || '/',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Content-Length': Buffer.byteLength(payload)
          }
        }, (res) => {
          let body = '';
          res.on('data', chunk => body += chunk);
          res.on('end', () => resolve({ statusCode: res.statusCode, body }));
        });
        req.on('error', reject);
        req.write(payload);
        req.end();
      });

      if (response.statusCode === 200 || response.statusCode === 201) {
        const data = JSON.parse(response.body);
        if (data.url) return data.url;
      }
    } catch (e) {
      console.error(`Cobalt instance ${instance} failed:`, e.message);
    }
  }
  return null;
}

function parseJerrycoderResponse(data, sourceUrl) {
  const mediaList = [];
  const title = 'Instagram Post';

  if (Array.isArray(data)) {
    data.forEach((item, index) => {
      const url = item.url || item.media;
      if (url) {
        const isVideo = url.includes('.mp4') || (item.type && item.type.includes('video')) || url.includes('video');
        const type = isVideo ? 'video' : 'image';
        mediaList.push({
          type,
          url,
          thumbnail: item.thumbnail || item.thumb || url,
          title: `${title} - Item ${index + 1}`
        });
      }
    });
  } else if (data.url) {
    const isVideo = data.url.includes('.mp4') || (data.type && data.type.includes('video')) || data.url.includes('video');
    const type = isVideo ? 'video' : 'image';
    mediaList.push({
      type,
      url: data.url,
      thumbnail: data.thumbnail || data.url,
      title
    });
  } else if (data.media && Array.isArray(data.media)) {
    data.media.forEach((item, index) => {
      const url = item.url || item.media;
      if (url) {
        const isVideo = url.includes('.mp4') || (item.type && item.type.includes('video')) || url.includes('video');
        const type = isVideo ? 'video' : 'image';
        mediaList.push({
          type,
          url,
          thumbnail: item.thumbnail || item.thumb || url,
          title: `${title} - Item ${index + 1}`
        });
      }
    });
  }

  return {
    sourceUrl,
    media: mediaList,
    title
  };
}

function parseProResponse(data, sourceUrl) {
  const mediaList = [];
  let title = 'Instagram Post';

  const items = Array.isArray(data) ? data : (data.data || data.result || []);

  if (Array.isArray(items)) {
    items.forEach((item, index) => {
      if (item.url) {
        const isVideo = item.url.includes('.mp4') || (item.type && item.type.includes('video')) || item.url.includes('video');
        const type = isVideo ? 'video' : 'image';
        mediaList.push({
          type,
          url: item.url,
          thumbnail: item.thumb || item.thumbnail || item.url,
          title: `${title} - Item ${index + 1}`
        });
      }
    });
  } else if (data.url) {
    const isVideo = data.url.includes('.mp4') || (data.type && data.type.includes('video')) || data.url.includes('video');
    const type = isVideo ? 'video' : 'image';
    mediaList.push({
      type,
      url: data.url,
      thumbnail: data.thumb || data.thumbnail || data.url,
      title
    });
  }

  return {
    sourceUrl,
    media: mediaList,
    title
  };
}

function parseFallbackResponse(data, sourceUrl) {
  const mediaList = [];
  const title = data.title || 'Instagram Media';

  if (Array.isArray(data.media)) {
    data.media.forEach((item, index) => {
      const url = item.media || item.url;
      if (url) {
        const isVideo = url.includes('.mp4') || (item.type && item.type.includes('video')) || url.includes('video');
        const type = isVideo ? 'video' : 'image';
        mediaList.push({
          type,
          url,
          thumbnail: item.thumbnail || item.thumb || url,
          title: `${title} - Item ${index + 1}`
        });
      }
    });
  }

  return {
    sourceUrl,
    media: mediaList,
    title
  };
}

async function directEmbedScrape(url) {
  let embedUrl = url;
  if (!embedUrl.endsWith('/')) {
    embedUrl += '/';
  }
  embedUrl = embedUrl.split('?')[0] + 'embed/captioned/';

  console.log(`[Instagram Scraper] Direct embed scrape URL: ${embedUrl}`);

  const response = await axios.get(embedUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': 'https://www.instagram.com/'
    }
  });

  const html = response.data;
  const mediaList = [];

  const videoMatch = html.match(/"video_url":"([^"]+)"/) || html.match(/<video[^>]*src="([^"]+)"/);
  const imageMatch = html.match(/"display_url":"([^"]+)"/) || html.match(/<img[^>]*src="([^"]+)"/);

  if (videoMatch) {
    const videoUrl = videoMatch[1].replace(/\\u0026/g, '&');
    mediaList.push({
      type: 'video',
      url: videoUrl,
      thumbnail: imageMatch ? imageMatch[1].replace(/\\u0026/g, '&') : videoUrl,
      title: 'Instagram Video (Embed Scraped)'
    });
  } else if (imageMatch) {
    const imageUrl = imageMatch[1].replace(/\\u0026/g, '&');
    mediaList.push({
      type: 'image',
      url: imageUrl,
      thumbnail: imageUrl,
      title: 'Instagram Image (Embed Scraped)'
    });
  }

  return {
    sourceUrl: url,
    media: mediaList,
    title: 'Instagram Post (Embed)'
  };
}

// ==========================================================================
// 8. Server Listen
// ==========================================================================
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Server running locally on http://localhost:${PORT}`);
  });
}

module.exports = app;
