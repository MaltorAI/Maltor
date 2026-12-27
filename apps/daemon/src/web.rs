use crate::state::WebServeOption;

#[derive(Debug, thiserror::Error)]
pub enum WebStaticError {
    #[error("{0}")]
    InvalidRoot(String),
}

pub fn build_web_router(_option: &WebServeOption) -> Result<Option<axum::Router>, WebStaticError> {
    #[cfg(feature = "embed-web")]
    {
        let _ = (
            std::any::type_name::<mime_guess::Mime>(),
            std::any::type_name::<rust_embed::EmbeddedFile>(),
        );
    }
    Ok(None)
}
