//! The real Windows icon of a desktop item, for quick search. Read only: asks the shell for a picture.
use serde::Serialize;

#[derive(Serialize)]
pub struct Pixels {
    pub w: u32,
    pub h: u32,
    /// RGBA, straight (not premultiplied) alpha, base64.
    pub rgba: String,
}

/// Icons for these paths at `size` px. A path whose icon cannot be read is left out.
#[tauri::command]
pub async fn item_icons(paths: Vec<String>, size: u32) -> Result<std::collections::HashMap<String, Pixels>, String> {
    let size = size.clamp(16, 128);
    tauri::async_runtime::spawn_blocking(move || read(&paths, size)).await.map_err(|e| e.to_string())
}

#[cfg(windows)]
fn read(paths: &[String], size: u32) -> std::collections::HashMap<String, Pixels> {
    use base64::Engine;
    use windows::core::HSTRING;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ};
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY};
    let mut out = std::collections::HashMap::new();
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let dc = GetDC(None);
        for p in paths.iter().take(500) {
            let Ok(f) = SHCreateItemFromParsingName::<_, _, IShellItemImageFactory>(&HSTRING::from(p.as_str()), None) else { continue };
            let Ok(bmp) = f.GetImage(SIZE { cx: size as i32, cy: size as i32 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK) else { continue };
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: size as i32,
                    biHeight: -(size as i32), // top-down
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut px = vec![0u8; (size * size * 4) as usize];
            let lines = GetDIBits(dc, bmp, 0, size, Some(px.as_mut_ptr() as *mut _), &mut info, DIB_RGB_COLORS);
            let _ = DeleteObject(HGDIOBJ(bmp.0));
            if lines == 0 {
                continue;
            }
            straight_rgba(&mut px);
            out.insert(p.clone(), Pixels { w: size, h: size, rgba: base64::engine::general_purpose::STANDARD.encode(&px) });
        }
        ReleaseDC(None, dc);
        if com {
            CoUninitialize();
        }
    }
    out
}
#[cfg(not(windows))]
fn read(_: &[String], _: u32) -> std::collections::HashMap<String, Pixels> {
    Default::default()
}

/// BGRA with premultiplied alpha (what the shell gives) to RGBA with straight alpha (what a canvas takes).
/// A picture with no alpha at all (old icons) is made opaque.
fn straight_rgba(px: &mut [u8]) {
    let has_alpha = px.as_chunks::<4>().0.iter().any(|c| c[3] != 0);
    for c in px.as_chunks_mut::<4>().0 {
        let (b, g, r, a) = (c[0], c[1], c[2], if has_alpha { c[3] } else { 255 });
        let un = |v: u8| if a == 0 || !has_alpha { v } else { ((v as u32 * 255 + a as u32 / 2) / a as u32).min(255) as u8 };
        c[0] = un(r);
        c[1] = un(g);
        c[2] = un(b);
        c[3] = a;
    }
}

#[cfg(test)]
mod tests {
    use super::straight_rgba;

    #[test]
    fn turns_premultiplied_bgra_into_straight_rgba() {
        let mut px = vec![10, 20, 128, 128, /* */ 0, 0, 0, 0];
        straight_rgba(&mut px);
        assert_eq!(&px[..4], &[255, 40, 20, 128]);
        assert_eq!(&px[4..], &[0, 0, 0, 0]);
        let mut old = vec![1, 2, 3, 0];
        straight_rgba(&mut old);
        assert_eq!(old, vec![3, 2, 1, 255]);
    }
}
