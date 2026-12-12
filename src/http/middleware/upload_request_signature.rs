use laravel::http::{Next, middleware};
use laravel::prelude::*;
use laravel::url::InvalidSignature;

use crate::models::UploadRequest;

#[middleware]
pub async fn validate_upload_request_signature(request: Request, next: Next) -> laravel::Result<Response> {
    match request.validate_signature(&[]) {
        Ok(()) => {}
        // Laravel authenticates the signature before reporting an expired timestamp.
        Err(InvalidSignature::Expired) => {
            let token = request.route("token").or_abort(403)?;
            let renewed = UploadRequest::query()
                .filter(UploadRequest::token.eq(token) & UploadRequest::signed_expires_at.is_not_null())
                .filter(UploadRequest::revoked_at.is_null() & UploadRequest::expires_at.gt(laravel::now().timestamp()))
                .exists()
                .await?;
            if !renewed {
                return Err(laravel::abort_with(403, InvalidSignature::Expired.to_string()));
            }
        }
        Err(invalid) => return Err(laravel::abort_with(403, invalid.to_string())),
    }

    Ok(next
        .run(request)
        .await
        .with_header("Cache-Control", "private, no-store"))
}
