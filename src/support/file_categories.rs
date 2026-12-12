use laravel::db::{self, Condition};
use laravel::model::Column;
use laravel::prelude::Enum;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub(crate) enum FileCategory {
    Images,
    Video,
    Audio,
    Docs,
    Other,
}

impl FileCategory {
    pub(crate) fn condition<M>(self, mime: Column<M, String>, name: Column<M, String>) -> Condition {
        match self {
            Self::Other => !db::any(
                [Self::Images, Self::Video, Self::Audio, Self::Docs].map(|category| category.condition(mime, name)),
            ),
            Self::Images => mime.starts_with("image/") | unknown_with_suffix(mime, name, IMAGE_SUFFIXES),
            Self::Video => mime.starts_with("video/") | unknown_with_suffix(mime, name, VIDEO_SUFFIXES),
            Self::Audio => mime.starts_with("audio/") | unknown_with_suffix(mime, name, AUDIO_SUFFIXES),
            Self::Docs => {
                mime.starts_with("text/")
                    | mime.starts_with("application/vnd.openxmlformats-officedocument.")
                    | mime.starts_with("application/vnd.oasis.opendocument.")
                    | mime.is_in([
                        "application/epub+zip",
                        "application/msword",
                        "application/pdf",
                        "application/rtf",
                        "application/vnd.ms-excel",
                        "application/vnd.ms-powerpoint",
                    ])
                    | unknown_with_suffix(mime, name, DOCUMENT_SUFFIXES)
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum PreviewKind {
    Image,
    Video,
    Audio,
    Pdf,
}

impl PreviewKind {
    pub(crate) fn for_mime_type(mime_type: &str) -> Option<Self> {
        match mime_type {
            "application/pdf" => Some(Self::Pdf),
            mime if mime.starts_with("video/") => Some(Self::Video),
            mime if mime.starts_with("audio/") => Some(Self::Audio),
            mime if supports_inline_image(mime) => Some(Self::Image),
            _ => None,
        }
    }
}

pub(crate) fn supports_inline_image(mime_type: &str) -> bool {
    matches!(
        mime_type,
        "image/avif"
            | "image/bmp"
            | "image/gif"
            | "image/heic"
            | "image/heic-sequence"
            | "image/heif"
            | "image/heif-sequence"
            | "image/jpeg"
            | "image/png"
            | "image/webp"
            | "image/x-icon"
            | "image/vnd.microsoft.icon"
    )
}

fn unknown_with_suffix<M>(mime: Column<M, String>, name: Column<M, String>, suffixes: &[&str]) -> Condition {
    mime.eq("application/octet-stream") & db::any(suffixes.iter().map(|suffix| name.ends_with(suffix)))
}

const IMAGE_SUFFIXES: &[&str] = &[
    ".avif", ".bmp", ".gif", ".heic", ".heif", ".ico", ".jpeg", ".jpg", ".jxl", ".png", ".svg", ".tif", ".tiff",
    ".webp",
];
const VIDEO_SUFFIXES: &[&str] = &[
    ".avi", ".m4v", ".mkv", ".mov", ".mp4", ".mpeg", ".mpg", ".ogv", ".webm", ".wmv",
];
const AUDIO_SUFFIXES: &[&str] = &[
    ".aac", ".aiff", ".flac", ".m4a", ".mp3", ".oga", ".ogg", ".opus", ".wav", ".wma",
];
const DOCUMENT_SUFFIXES: &[&str] = &[
    ".csv", ".doc", ".docx", ".epub", ".log", ".md", ".ods", ".odt", ".odp", ".pdf", ".ppt", ".pptx", ".rtf", ".tsv",
    ".txt", ".xls", ".xlsx",
];
