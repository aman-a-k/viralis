// Runs the media worker on this computer against the local app:
//
//   npm run worker
//
// Needs ffmpeg with subtitle support, yt-dlp (for YouTube links) and
// whisper.cpp with a model. On a Mac:
//   brew install ffmpeg-full yt-dlp whisper-cpp
// Settings come from .env.local; see "Local development" in README.md.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

for (const f of ['.env.local', '.env']) if (existsSync(f)) process.loadEnvFile(f);

const env = {
  ...process.env,
  APP_URL: process.env.APP_URL || 'http://localhost:3000',
  WORKER_SECRET: process.env.RENDER_WORKER_SECRET || '',
  PORT: new URL(process.env.RENDER_WORKER_URL || 'http://localhost:8080').port || '8080',
  IDLE_POLL_MS: process.env.IDLE_POLL_MS || '5000',
};
const kegFfmpeg = '/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg';
if (!env.FFMPEG_BIN && existsSync(kegFfmpeg)) env.FFMPEG_BIN = kegFfmpeg;
const ffmpeg = env.FFMPEG_BIN || 'ffmpeg';

const problems = [];
if (!env.WORKER_SECRET) problems.push('Set RENDER_WORKER_URL="http://localhost:8080" and RENDER_WORKER_SECRET (any long random text) in .env.local, then restart the app.');
const filters = spawnSync(ffmpeg, ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout || '';
if (!/ ass /.test(filters)) problems.push(`"${ffmpeg}" is missing or can't draw captions. Run: brew install ffmpeg-full`);
if (spawnSync(env.WHISPER_BIN || 'whisper-cli', ['--help']).error) problems.push('whisper-cli is missing, so recordings can’t be transcribed. Run: brew install whisper-cpp');
if (!env.WHISPER_MODEL || !existsSync(env.WHISPER_MODEL)) problems.push('Set WHISPER_MODEL in .env.local to a whisper.cpp model file (e.g. ggml-base-q5_1.bin from huggingface.co/ggerganov/whisper.cpp).');
if (spawnSync('yt-dlp', ['--version']).error) problems.push('yt-dlp is missing, so YouTube links can’t be downloaded. Run: brew install yt-dlp');
for (const p of problems) console.warn(`[worker setup] ${p}`);
if (!env.WORKER_SECRET) process.exit(1);

const dir = path.join(process.cwd(), 'worker');
if (!existsSync(path.join(dir, 'node_modules'))) spawnSync('npm', ['ci'], { cwd: dir, stdio: 'inherit' });
const child = spawn(process.execPath, ['server.js'], { cwd: dir, env, stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
