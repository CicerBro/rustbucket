#[cfg(feature = "container")]
mod container;
mod create_user;
mod regenerate_thumbnails;

use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule
        .call(crate::actions::chunk_uploads::prune)
        .name("prune-uploads")
        .hourly()
        .without_overlapping();
}
