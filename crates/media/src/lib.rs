//! All network IO stays outside the decoder. Only inline, size-limited PNG/JPEG.
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{DynamicImage, ImageFormat, ImageReader, Limits, RgbaImage, imageops};
use serde::Deserialize;
use std::io::Cursor;
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Layout {
    Horizontal,
    Vertical,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Panels {
    pub images: Vec<String>,
    pub width: u32,
    pub height: u32,
    pub layout: Layout,
}

fn decode(data: &str) -> Result<DynamicImage> {
    let (mime, b64) = data.split_once(',').ok_or("expected image data")?;
    let expected = match mime {
        "data:image/png;base64" => ImageFormat::Png,
        "data:image/jpeg;base64" => ImageFormat::Jpeg,
        _ => return Err("unsupported type"),
    };
    if b64.len() > 12 * 1024 * 1024 {
        return Err("encoded input too large");
    }
    let raw = STANDARD.decode(b64).map_err(|_| "invalid base64")?;
    if image::guess_format(&raw).ok() != Some(expected) {
        return Err("type mismatch");
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(64 << 20);
    let mut reader = ImageReader::with_format(Cursor::new(raw), expected);
    reader.limits(limits);
    reader.decode().map_err(|_| "invalid or oversized image")
}
fn png(img: &DynamicImage) -> Result<Vec<u8>> {
    let mut buf = Cursor::new(Vec::new());
    img.write_to(&mut buf, ImageFormat::Png)
        .map_err(|_| "encoding failed")?;
    if buf.position() > 9 * 1024 * 1024 {
        return Err("encoded image too large");
    }
    Ok(buf.into_inner())
}
pub fn normalize(input: &str) -> Result<Vec<u8>> {
    png(&decode(input)?)
}

pub fn compose(p: Panels) -> Result<String> {
    let n = p.images.len();
    if !(1..=6).contains(&n) || !(1..=1024).contains(&p.width) || !(1..=1024).contains(&p.height) {
        return Err("invalid panel count or dimensions");
    }
    let (cols, rows) = match p.layout {
        Layout::Horizontal => (n as u32, 1),
        Layout::Vertical => (1, n as u32),
    };
    let (w, h) = (cols * p.width, rows * p.height);
    if w.max(h) > 4096 {
        return Err("canvas exceeds image limits");
    }
    let mut out = RgbaImage::new(w, h);
    for (i, url) in p.images.iter().enumerate() {
        let tile = decode(url)?
            .resize_exact(p.width, p.height, imageops::FilterType::Triangle)
            .into_rgba8();
        let i = i as u32;
        imageops::replace(
            &mut out,
            &tile,
            ((i % cols) * p.width).into(),
            ((i / cols) * p.height).into(),
        );
    }
    Ok(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(png(&DynamicImage::ImageRgba8(out))?)
    ))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dimensions_and_input_guards() {
        for data in [
            "http://127.0.0.1/",
            "file:///tmp/art",
            "data:image/svg+xml;base64,AAAA",
            "data:image/png;base64,AAAA",
        ] {
            assert!(normalize(data).is_err())
        }
        let data = format!(
            "data:image/png;base64,{}",
            STANDARD.encode(png(&DynamicImage::new_rgba8(1, 1)).unwrap())
        );
        assert!(normalize(&data.replace("png", "jpeg")).is_err());
        for (layout, dims) in [(Layout::Horizontal, (6, 2)), (Layout::Vertical, (3, 4))] {
            let result = compose(Panels {
                layout,
                images: vec![data.clone(); 2],
                width: 3,
                height: 2,
            })
            .unwrap();
            let img = decode(&result).unwrap();
            assert_eq!((img.width(), img.height()), dims);
        }
        assert!(
            compose(Panels {
                layout: Layout::Vertical,
                images: vec![data],
                width: u32::MAX,
                height: 1
            })
            .is_err()
        );
    }
}
