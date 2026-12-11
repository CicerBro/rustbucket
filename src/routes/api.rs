use laravel::auth::Authenticate;
use laravel::http::middleware::{LimitUploads, Throttle, Timeout};
use laravel::prelude::*;
use serde_json::json;

use crate::http::guards::ApiTokens;
use crate::http::handlers::{
    chunk_uploads, file_thumbnails, files, folder_archives, folder_files, folder_shares, folders, short_links,
    snippets, tagged_files, tags,
};

pub fn routes(route: &mut Router) {
    route.get("/version", async || Json(json!({ "laravel": laravel::VERSION })));
    route
        .middleware(Authenticate::via::<ApiTokens>())
        .middleware(Throttle::per_minute(240).bucket("library-api"))
        .group(library);
}

pub(super) fn library(route: &mut Router) {
    route.get("/files", files::index);
    route
        .post("/files", files::store)
        .middleware(LimitUploads::megabytes(64))
        .middleware(Timeout::after(3.minutes()));
    route.get("/files/{id}", files::show);
    route.patch("/files/{id}", files::update);
    route.delete("/files/{id}", files::destroy);
    route.get("/files/{id}/download", files::download);
    route.get("/files/{id}/thumbnail", file_thumbnails::show);

    route.post("/uploads", chunk_uploads::store);
    route.get("/uploads/{id}", chunk_uploads::show);
    route.delete("/uploads/{id}", chunk_uploads::destroy);
    route
        .put("/uploads/{id}/chunks/{index}", chunk_uploads::update_chunk)
        .middleware(LimitUploads::megabytes(5))
        .middleware(Timeout::after(2.minutes()));
    route
        .post("/uploads/{id}/completion", chunk_uploads::complete)
        .middleware(Timeout::after(9.minutes()));

    route.get("/folders", folders::index);
    route.post("/folders", folders::store);
    route.get("/folders/{folder}", folders::show);
    route.patch("/folders/{folder}", folders::update);
    route.delete("/folders/{folder}", folders::destroy);
    route.get("/folders/{folder}/files", folder_files::index);
    route.get("/folders/{folder}/archive", folder_archives::show);
    route.put("/folders/{folder}/files/{file}", folder_files::store);
    route.delete("/folders/{folder}/files/{file}", folder_files::destroy);
    route.put("/folders/{folder}/share", folder_shares::store);
    route.delete("/folders/{folder}/share", folder_shares::destroy);

    route.get("/tags", tags::index);
    route.post("/tags", tags::store);
    route.get("/tags/{tag}", tags::show);
    route.patch("/tags/{tag}", tags::update);
    route.delete("/tags/{tag}", tags::destroy);
    route.get("/tags/{tag}/files", tagged_files::index);
    route.put("/tags/{tag}/files/{file}", tagged_files::store);
    route.delete("/tags/{tag}/files/{file}", tagged_files::destroy);

    route.get("/snippets", snippets::index);
    route.post("/snippets", snippets::store);
    route.get("/snippets/languages", snippets::languages);
    route.get("/snippets/{id}", snippets::show);
    route.patch("/snippets/{id}", snippets::update);
    route.delete("/snippets/{id}", snippets::destroy);

    route.get("/short-links", short_links::index);
    route.post("/short-links", short_links::store);
    route.get("/short-links/{id}", short_links::show);
    route.patch("/short-links/{id}", short_links::update);
    route.delete("/short-links/{id}", short_links::destroy);
}
