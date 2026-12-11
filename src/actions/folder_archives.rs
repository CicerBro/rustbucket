use std::collections::HashSet;
use std::fs::File;
use std::io::{self, Seek, Write};

use laravel::storage::{self, Bytes};
use laravel::stream::TryStreamExt;
use tokio::sync::{Semaphore, SemaphorePermit, mpsc};
use zip::write::{SimpleFileOptions, ZipWriter};

use crate::models::{Folder, StoredFile};

const MAX_FILES: u64 = 1_000;
const MAX_BYTES: u64 = 512 * 1024 * 1024;
static ARCHIVE_SLOTS: Semaphore = Semaphore::const_new(2);

enum ArchiveChunk {
    Entry(String),
    Contents(Bytes),
    Finish,
}

pub async fn build(folder: &Folder) -> laravel::Result<(File, SemaphorePermit<'static>)> {
    let files = folder
        .files()
        .query()
        .filter(StoredFile::user_id.eq(folder.user_id) & StoredFile::is_deleting.eq(false))
        .order_by(StoredFile::id)
        .limit(MAX_FILES + 1)
        .get()
        .await?;
    if files.len() as u64 > MAX_FILES
        || files
            .iter()
            .try_fold(MAX_BYTES, |remaining, file| remaining.checked_sub(file.size))
            .is_none()
    {
        return Err(laravel::abort_with(
            422,
            "A ZIP archive can contain up to 1,000 files and 512 MiB.",
        ));
    }

    let slot = ARCHIVE_SLOTS
        .try_acquire()
        .map_err(|_| laravel::abort_with(503, "Other ZIP downloads are in progress. Try again shortly."))?;
    let disk = storage::disk("vault")?;
    let (sender, receiver) = mpsc::channel(4);
    let writer = tokio::task::spawn_blocking(move || write_zip(receiver, slot));
    let mut names = HashSet::with_capacity(files.len());

    let contents = async {
        for file in files {
            sender
                .send(ArchiveChunk::Entry(entry_name(&file, &mut names)))
                .await
                .map_err(io::Error::other)?;

            let mut remaining = file.size;
            let mut source = disk.read_stream(&file.storage_path()).await?.stream;
            while let Some(bytes) = source.try_next().await? {
                remaining = remaining.checked_sub(bytes.len() as u64).ok_or_else(size_mismatch)?;
                sender
                    .send(ArchiveChunk::Contents(bytes))
                    .await
                    .map_err(io::Error::other)?;
            }
            if remaining != 0 {
                return Err(size_mismatch());
            }
        }

        sender.send(ArchiveChunk::Finish).await.map_err(io::Error::other)?;
        Ok(())
    }
    .await;

    drop(sender);
    let archive = writer.await.map_err(io::Error::other)??;
    contents?;
    archive.ok_or_else(|| io::Error::other("Archive generation was interrupted.").into())
}

fn write_zip(
    mut receiver: mpsc::Receiver<ArchiveChunk>,
    slot: SemaphorePermit<'static>,
) -> io::Result<Option<(File, SemaphorePermit<'static>)>> {
    let mut writer = ZipWriter::new(tempfile::tempfile()?);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    while let Some(chunk) = receiver.blocking_recv() {
        match chunk {
            ArchiveChunk::Entry(name) => writer.start_file(name, options)?,
            ArchiveChunk::Contents(bytes) => writer.write_all(&bytes)?,
            ArchiveChunk::Finish => {
                let mut file = writer.finish()?;
                file.rewind()?;
                return Ok(Some((file, slot)));
            }
        }
    }
    Ok(None)
}

fn entry_name(file: &StoredFile, names: &mut HashSet<String>) -> String {
    let name: String = file
        .name
        .chars()
        .map(|character| {
            if character.is_control() || matches!(character, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                character
            }
        })
        .collect();
    let name = name[..name.floor_char_boundary(200)]
        .trim_start_matches(' ')
        .trim_end_matches([' ', '.']);
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ["COM", "LPT"].iter().any(|prefix| {
            matches!(
                stem.strip_prefix(prefix),
                Some("0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³")
            )
        });
    if !name.is_empty() && !reserved && names.insert(name.to_lowercase()) {
        return name.to_owned();
    }

    let name = if name.is_empty() { "file" } else { name };
    let mut candidate = format!("{}-{name}", file.id);
    while !names.insert(candidate.to_lowercase()) {
        candidate.insert(0, '_');
    }
    candidate
}

fn size_mismatch() -> laravel::Error {
    io::Error::other("Archive entry does not match the recorded file size.").into()
}
