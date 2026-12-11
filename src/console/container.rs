use laravel::console::{Console, command};
use laravel_console::console::{ConsoleInternals as _, Invoke};

/// Migrate the database and run all Rustbucket services in one container.
#[command("container:serve", long_running)]
async fn serve(console: &mut Console) -> laravel::Result<u8> {
    let migrate = run(&["migrate", "--force", "--no-interaction"]).await;
    if migrate != 0 {
        return Ok(migrate);
    }

    let shutdown = console.shutdown();
    let server = run(&["serve"]);
    let queue = run(&["queue:work"]);
    let scheduler = run(&["schedule:work"]);
    tokio::pin!(server, queue, scheduler);

    let exit = tokio::select! {
        biased;
        () = shutdown => {
            let (server, queue, scheduler) = tokio::join!(server, queue, scheduler);
            server.max(queue).max(scheduler)
        }
        code = &mut server => code.max(1),
        code = &mut queue => code.max(1),
        code = &mut scheduler => code.max(1),
    };
    Ok(exit)
}

async fn run(arguments: &[&str]) -> u8 {
    let arguments = arguments.iter().copied().map(Into::into).collect();
    (Invoke::current().0)(arguments, &mut Console::terminal()).await
}
