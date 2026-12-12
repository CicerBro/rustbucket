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
        .every_five_minutes()
        .without_overlapping();
    schedule
        .call(crate::actions::account_deletion::reconcile)
        .name("retry-deletions")
        .every_minute()
        .without_overlapping();
    schedule
        .call(crate::actions::pending_writes::reconcile)
        .name("reconcile-vault-writes")
        .hourly()
        .without_overlapping();
}
