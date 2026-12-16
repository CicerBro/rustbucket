# Rustbucket

Rustbucket is a self-hosted library for sharing files, syntax-highlighted snippets, and short links. It uses Laravel for Rust and SQLite, with an Inertia and React interface built from shadcn/ui Base UI components.

## Screenshots

![Rustbucket dashboard showing library totals and recent files](docs/screenshots/dashboard.png)

<details>
<summary>Files</summary>

![Rustbucket file manager showing sample folders, files, tags, and visibility badges](docs/screenshots/files.png)

</details>

<details>
<summary>Gallery</summary>

![Rustbucket Gallery in dark mode with photo and video thumbnails](docs/screenshots/gallery.png)

Sample photography from [Unsplash](https://unsplash.com/license).

</details>

## Run locally

```sh
cp -n .env.example .env
cargo run -- key:generate
cargo run -- migrate
cargo run -- app:user:create
cargo run
```

Generate an application key only when setting up a new instance. Keep the existing key when updating an instance with active sessions. The account command prompts for a name, email, and password and makes the first account an administrator. Add `--admin` when creating another administrator. After signing in, open [the API reference](http://localhost:8000/docs) to browse the endpoints and download the OpenAPI definition. The Scalar page and its JavaScript ship with the Rust binary.

Drop files anywhere on the Files page to upload them to your current folder. Select **Upload** to choose files or paste them into the uploader. The homepage also accepts dropped, pasted, or selected files after sign-in. Uploads default to **Private**. Choose **Public** to make a file accessible to anyone with its link. The Files root shows folders and unfiled files. Filter the current location by name, type, or tag, or select multiple files to delete them together. The workspace overview shows your 10 most recent files. Browse images in Gallery. Select an image, video, audio file, or PDF to preview it. Other files download when selected. Use `/settings` to edit your name or email and manage passkeys and API keys. Set `RUSTBUCKET_REPOSITORY_URL` to show a source link on the homepage.

Open **Guest Uploads** and select **Create upload link**. You can name the link, change its default seven-day lifetime, and set a file count or a total size limit across all files. Anyone with the link can send files without signing in. You can revoke a link or reactivate its original URL for a new lifetime. Review and approve guest files into your private library from the same page.

The admin overview shows the 10 most recent users to sign in. Administrators can manage accounts at `/admin/users` and configure branding, registration, guest uploads, quotas, thumbnails, and folder ZIP downloads at `/admin/settings`. Registration, guest uploads, and folder ZIP downloads are off by default. When guest uploads are enabled, visitors can submit files up to 16 MiB for review. Approval adds the file privately to the reviewing administrator’s library.

Snippet pages show the source immediately, then load syntax highlighting from Syntect with grammars from two-face and the Catppuccin Macchiato theme. Set `RUSTBUCKET_SNIPPET_THEME` to a bundled theme name to change the instance default. The source remains readable without JavaScript. Private snippets require the owner's signed-in browser session.

For development, `npm ci` followed by `npm run dev` starts the web server, queue worker, scheduler and Vite together. If running the server separately, also run `cargo run -- queue:work` and `cargo run -- schedule:work`. On a server, run the scheduler worker or invoke `schedule:run` every minute. The queue handles thumbnail generation and large account removals. HEIF previews use server thumbnails. If a thumbnail is unavailable, download the original.

Run `cargo test --locked` for the backend and `npm test` for frontend behavior. Check the optional storage build with `cargo test --locked --features s3 --test storage_configuration`.

## Use the API

Sign in to Rustbucket in your browser and open **Account settings**. In the **API keys** section, create a key and copy it when it appears. Send it as `Authorization: Bearer <token>` on requests under `/api`. Each key grants access to its owner's library, including deletion. Use keys only in trusted clients such as your own scripts and ShareX. Cross-origin API requests may use bearer tokens. Browser session credentials are restricted to same-origin library requests.

```sh
curl -fsS http://localhost:8000/api/files \
  -H "Authorization: Bearer $RUSTBUCKET_API_KEY" \
  -F 'file=@screenshot.png'
```

The upload response contains a shareable `url` by default. Supply `-F 'is_public=false'` to keep the file private. The same multipart endpoint works in a ShareX custom uploader with `file` as the file field and `{json:url}` as the response URL. Use upload sessions for multipart requests that would exceed 64 MiB. The server returns the chunk size and received indexes so an interrupted upload can resume.

The OpenAPI version follows the package release. Authenticated API operations share 240 requests per minute. Honor `Retry-After` on throttled chunk and completion requests. If session creation returns 429 without that header, finish or cancel one of the eight active uploads before starting another.

Set `APP_URL` to the canonical origin used for share links and WebAuthn. Passkeys work on HTTPS domains and over HTTP on `localhost`. Start an enrollment after a password confirmation or a recent passkey sign-in. Registration and sign-in use a browser WebAuthn credential and a server-issued challenge.

Enable two-factor authentication under Account settings. Scan the QR code with a TOTP authenticator, confirm the setup with its six-digit code, and save the single-use recovery codes. Password sign-in then asks for a current authenticator code or an unused recovery code. A registered passkey still signs you in directly.

**Remember me** is checked by default for password and passkey sign-in. Uncheck it on shared devices. After sign-in succeeds, Laravel can restore your session for up to 400 days. Signing out revokes remembered logins across devices.

## Storage and deployment

### Docker Compose

For a new instance, generate an application key and save the printed line in `.env`. Keep the existing key when updating an instance. Set `APP_URL` to the URL users will open.

```sh
printf 'APP_KEY=base64:%s\n' "$(openssl rand -base64 32)"
```

```sh
docker compose up --build -d
docker compose exec app /app/rustbucket app:user:create
```

The `scratch` image contains one binary with the frontend assets, views, CA certificates, and timezone data embedded. The container runs migrations on startup, then runs the web server, queue worker, and scheduler. It publishes port `8000` by default (`RUSTBUCKET_PORT` overrides the host port). The `storage` volume holds the SQLite database and uploaded files.

### Run the binary directly

SQLite defaults to `storage/app/rustbucket.sqlite` with WAL. Laravel's storage disk abstraction keeps uploaded objects in `storage/app/vault`, with resumable chunks staged separately. Persist `storage/app` and back up the database and vault together. Set `VAULT_MAX_FILE_BYTES` for the file-size limit. The default account quota is unlimited unless configured in Admin settings or set with `VAULT_DEFAULT_QUOTA_BYTES`. Individual quotas take precedence.

Upload requests use `VAULT_UPLOAD_REQUEST_MAX_FILE_BYTES` (64 GiB by default). Allow up to 5 MiB per chunk request at the reverse proxy and allow the final request enough time to stream the staged chunks into the vault. When the staging directory and vault share a disk, allow space for both copies during finalization. With TLS termination, configure Laravel's trusted proxies so the signed URL uses the public HTTPS origin.

The account quota includes stored files, active upload reservations and signed uploads awaiting review. Completing or approving a file transfers its reservation. An administrator can lower the quota while uploads are active, so the final write checks it again. A separate `VAULT_MAX_STAGING_BYTES_PER_OWNER` budget defaults to 64 GiB per account, including accounts with unlimited library storage. It applies to the declared sizes of owner and signed uploads until staging is released. Expired sessions can occupy this budget until cleanup.

Deleting an account disables sign-in, session access, API keys, upload links and public shares as soon as the deletion marker commits. The scheduler retries outstanding deletions every minute, prunes expired uploads every five minutes and reconciles unclaimed vault writes older than an hour on each hourly run. Large file selections disappear immediately and are removed from storage in batches. The dashboard shows pending file deletions, which count toward quota until removal succeeds. Keep the queue and scheduler running and monitor cleanup logs and free space in both storage locations.

Build the distributable with `./scripts/build-release.sh`. It uses the minimal nightly toolchain with `trim-paths = "all"`, normalizes Laravel's embedded source paths in disposable dependency copies, and checks the binary before writing `target/release/rustbucket`. A direct `cargo build --release` can still embed Laravel 0.4.0's Cargo registry paths and overwrite that executable. Set `APP_ENV=production`, `APP_DEBUG=false`, a generated `APP_KEY`, and the HTTPS `APP_URL` for a deployment. Run `rustbucket migrate --force` before serving traffic. To serve the web interface, run `npm ci && npm run build` and deploy `public/` and `resources/views/` with the binary.

The default is `VAULT_STORAGE_DISK=local`. Unknown drivers, S3 on a local-only build and a missing `AWS_BUCKET` for S3 prevent startup. The stock Docker image uses local storage. To use S3-compatible object storage, build with `./scripts/build-release.sh --features s3` and set `VAULT_STORAGE_DISK=s3` along with the Laravel `AWS_*` settings in `.env.example`. Keep the bucket private so access remains governed by Rustbucket. Copy any existing vault objects while retaining their object paths before switching the disk. SQLite and the resumable staging directory still use local storage.

## License

Rustbucket is licensed under the [Do What the Fuck You Want to Public License, Version 2](LICENSE.md).

See the [MIT notice for the Laravel for Rust starter code](THIRD_PARTY_NOTICES.md).

The bundled Scalar API Reference is distributed under its MIT license. [License and third-party notices](resources/docs/scalar)
