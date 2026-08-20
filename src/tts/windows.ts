import { execFile } from 'node:child_process';
import { mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { probeDurationMs, run } from '../util/proc.js';
import { processVoiceWav, SAMPLE_RATE } from './audio.js';
import { VOICE_TABLE, type SynthRequest, type SynthResult, type TtsProvider } from './index.js';

const execFileAsync = promisify(execFile);
const DEFAULT_WINDOWS_VOICE = 'Microsoft Huihui Desktop';

const POWERSHELL_SCRIPT = [
  '$ErrorActionPreference = "Stop"',
  'Add-Type -AssemblyName System.Speech',
  '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  '$synth.SelectVoice($env:NIULAI_SAPI_VOICE)',
  '$synth.Rate = [int]$env:NIULAI_SAPI_RATE',
  '$synth.Volume = 100',
  '$synth.SetOutputToWaveFile($env:NIULAI_SAPI_OUT)',
  '$synth.Speak($env:NIULAI_SAPI_TEXT)',
  '$synth.Dispose()',
].join('\n');

function configuredVoice(): string {
  return process.env.TTS_WINDOWS_VOICE?.trim() || DEFAULT_WINDOWS_VOICE;
}

/**
 * Windows SAPI provider。
 *
 * SAPI 是 Windows 自带的离线语音合成接口，不需要额外的云服务凭据。
 * 生成 WAV 后沿用与 macOS say 相同的变调和音频契约，所以下游时间轴无需分支。
 */
export class WindowsProvider implements TtsProvider {
  readonly name = 'windows';

  async synth(req: SynthRequest): Promise<SynthResult> {
    const spec = VOICE_TABLE[req.character];
    const rate = Math.max(90, Math.round(spec.baseRate * req.rateScale));
    const sapiRate = Math.max(-10, Math.min(10, Math.round((rate - 160) / 10)));
    const voice = configuredVoice();
    await mkdir(dirname(req.outPath), { recursive: true });

    const rawWav = `${req.outPath}.raw.wav`;
    try {
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', POWERSHELL_SCRIPT],
        {
          env: {
            ...process.env,
            NIULAI_SAPI_VOICE: voice,
            NIULAI_SAPI_RATE: String(sapiRate),
            NIULAI_SAPI_OUT: rawWav,
            NIULAI_SAPI_TEXT: req.text,
          },
          maxBuffer: 16 * 1024 * 1024,
        },
      );

      // SAPI 对单独的问号等标点可能不生成文件。保留一个短静音段，避免字幕变成零时长。
      if ((await probeDurationMs(rawWav).catch(() => 0)) <= 0) {
        await run('ffmpeg', [
          '-y', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono',
          '-t', '0.650',
          '-ac', '1', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', rawWav,
        ]);
      }

      const durationMs = await processVoiceWav(rawWav, req.outPath, spec.semitones, req.gainDb);
      return { audioPath: req.outPath, durationMs, voice, rate };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Windows SAPI 配音失败（系统音色「${voice}」）：${detail}`);
    } finally {
      await unlink(rawWav).catch(() => {});
    }
  }
}
