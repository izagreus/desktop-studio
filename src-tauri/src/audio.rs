//! How loud the PC's sound is right now in four bands (bass to treble), so the island's bars move with the song.
//! Reads what is being played (WASAPI loopback, never the microphone). Samples stay in a small buffer in memory,
//! only the four numbers leave this file, and nothing is read while the bars can't be seen.

use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const N: usize = 1024;
const TICK: Duration = Duration::from_millis(33);
/// Hz limits of the four bars.
const BANDS: [(f32, f32); 4] = [(40.0, 160.0), (160.0, 600.0), (600.0, 2500.0), (2500.0, 10000.0)];
/// Goes up with every on/off, which ends the thread started before.
static TURN: AtomicU32 = AtomicU32::new(0);

#[tauri::command]
pub fn island_levels(app: AppHandle, on: bool) {
    let turn = TURN.fetch_add(1, SeqCst) + 1;
    if on {
        crate::diag::spawn("audio-levels", move || run(app, turn));
    }
}

fn run(app: AppHandle, turn: u32) {
    let alive = || TURN.load(SeqCst) == turn && app.get_webview_window("island").is_some();
    let covered = || crate::desktop_layer::desktop_covered(app.state(), None, None);
    while alive() {
        if !covered() {
            // Ends on its own when the island is covered or the sound device changes; then it is tried again.
            let mut meter = Meter::default();
            let mut ticks = 0u32;
            let _ = listen(|fresh, rate| {
                let _ = app.emit_to("island", "island-levels", meter.step(fresh, rate));
                ticks += 1;
                alive() && (!ticks.is_multiple_of(15) || !covered())
            });
            let _ = app.emit_to("island", "island-levels", [0f32; 4]);
        }
        std::thread::sleep(Duration::from_millis(700));
    }
}

/// Turns sound into bar heights. Each band is measured against its own recent loudest moment, so quiet songs move too.
#[derive(Default)]
struct Meter {
    last: Vec<f32>,
    peak: [f32; 4],
    bar: [f32; 4],
}

impl Meter {
    fn step(&mut self, fresh: &[f32], rate: f32) -> [f32; 4] {
        // No packets arrive while nothing plays.
        let now = if fresh.is_empty() {
            [0.0; 4]
        } else {
            self.last.extend_from_slice(fresh);
            let extra = self.last.len().saturating_sub(N);
            self.last.drain(..extra);
            if self.last.len() == N {
                bands(&self.last, rate)
            } else {
                [0.0; 4]
            }
        };
        for ((peak, bar), now) in self.peak.iter_mut().zip(self.bar.iter_mut()).zip(now) {
            // Falls by half in about 5 seconds.
            *peak = (*peak * 0.9955).max(now).max(2e-4);
            let want = (now / *peak).powf(1.3);
            // Up at once, down softly: that is what makes a beat visible.
            *bar = if want > *bar { *bar + (want - *bar) * 0.8 } else { *bar + (want - *bar) * 0.3 };
            if *bar < 0.01 {
                *bar = 0.0;
            }
        }
        self.bar
    }
}

/// Loudness (amplitude) of each band in N samples.
fn bands(s: &[f32], rate: f32) -> [f32; 4] {
    use std::f32::consts::PI;
    let mut re: Vec<f32> = s.iter().enumerate().map(|(i, v)| v * (0.5 - 0.5 * (2.0 * PI * i as f32 / N as f32).cos())).collect();
    let mut im = vec![0f32; N];
    for i in 1..N {
        let j = i.reverse_bits() >> (usize::BITS - N.trailing_zeros());
        if i < j {
            re.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= N {
        let half = len / 2;
        for k in 0..half {
            let (sin, cos) = (-2.0 * PI * k as f32 / len as f32).sin_cos();
            for a in (k..N).step_by(len) {
                let b = a + half;
                let (x, y) = (re[b] * cos - im[b] * sin, re[b] * sin + im[b] * cos);
                (re[b], im[b]) = (re[a] - x, im[a] - y);
                (re[a], im[a]) = (re[a] + x, im[a] + y);
            }
        }
        len *= 2;
    }
    BANDS.map(|(lo, hi)| {
        let bin = |f: f32| ((f * N as f32 / rate).round() as usize).clamp(1, N / 2 - 1);
        let sum: f32 = (bin(lo)..bin(hi).max(bin(lo) + 1)).map(|i| re[i] * re[i] + im[i] * im[i]).sum();
        sum.sqrt() * 4.0 / N as f32
    })
}

/// Calls `each` about 30 times a second with the new samples (mono) until it returns false.
#[cfg(windows)]
fn listen(mut each: impl FnMut(&[f32], f32) -> bool) -> windows::core::Result<()> {
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    struct Com;
    impl Drop for Com {
        fn drop(&mut self) {
            unsafe { CoUninitialize() }
        }
    }
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        let _com = Com;
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let device = all.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
        let id = device.GetId()?;
        let name = id.to_string().unwrap_or_default();
        CoTaskMemFree(Some(id.0 as _));
        let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
        let fmt = client.GetMixFormat()?;
        let (ch, rate, bits) = ((*fmt).nChannels as usize, (*fmt).nSamplesPerSec as f32, (*fmt).wBitsPerSample);
        let ready = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, fmt, None);
        CoTaskMemFree(Some(fmt as _));
        ready?;
        // Windows mixes in 32-bit float; anything else is not expected here.
        if bits != 32 || ch == 0 {
            return Err(windows::Win32::Foundation::E_NOTIMPL.into());
        }
        let capture: IAudioCaptureClient = client.GetService()?;
        client.Start()?;
        let mut mono = Vec::new();
        for tick in 1u32.. {
            std::thread::sleep(TICK);
            mono.clear();
            while capture.GetNextPacketSize()? > 0 {
                let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() {
                    mono.resize(mono.len() + frames as usize, 0.0);
                } else {
                    let all = std::slice::from_raw_parts(data as *const f32, frames as usize * ch);
                    mono.extend(all.chunks_exact(ch).map(|c| c.iter().sum::<f32>() / ch as f32));
                }
                capture.ReleaseBuffer(frames)?;
            }
            if !each(&mono, rate) {
                break;
            }
            // Headphones plugged in or another output chosen: start again on that one.
            if tick % 60 == 0 {
                let id = all.GetDefaultAudioEndpoint(eRender, eMultimedia)?.GetId()?;
                let same = id.to_string().unwrap_or_default() == name;
                CoTaskMemFree(Some(id.0 as _));
                if !same {
                    break;
                }
            }
        }
        let _ = client.Stop();
    }
    Ok(())
}

#[cfg(not(windows))]
fn listen(_: impl FnMut(&[f32], f32) -> bool) -> Result<(), ()> {
    Err(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const RATE: f32 = 48000.0;
    fn tone(f: f32, amp: f32, n: usize) -> Vec<f32> {
        (0..n).map(|i| amp * (2.0 * std::f32::consts::PI * f * i as f32 / RATE).sin()).collect()
    }

    #[test]
    fn each_tone_moves_its_own_bar() {
        for (i, f) in [70.0, 330.0, 1200.0, 5000.0].into_iter().enumerate() {
            let b = bands(&tone(f, 0.5, N), RATE);
            assert!((0..4).all(|k| k == i || b[k] < b[i] * 0.2), "{f} Hz: {b:?}");
        }
    }

    #[test]
    fn beat_rises_and_silence_falls() {
        let mut m = Meter::default();
        let hit = (0..3).map(|_| m.step(&tone(94.0, 0.3, 1600), RATE)[0]).last().unwrap();
        assert!(hit > 0.8, "{hit}");
        let rest = (0..20).map(|_| m.step(&[], RATE)[0]).last().unwrap();
        assert!(rest < 0.05, "{rest}");
    }

    /// Read-only: prints the bars for what is playing now. Run by hand with --ignored --nocapture.
    #[test]
    #[ignore]
    fn show_levels() {
        let (mut m, mut t) = (Meter::default(), 0);
        listen(|s, r| {
            let b = m.step(s, r);
            if t % 3 == 0 {
                println!("{:4} {:.2} {:.2} {:.2} {:.2}", s.len(), b[0], b[1], b[2], b[3]);
            }
            t += 1;
            t < 120
        })
        .unwrap();
    }
}
