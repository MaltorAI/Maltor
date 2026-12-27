use crate::state::MaltordState;

pub fn build_api_router(_state: MaltordState) -> axum::Router {
    axum::Router::new()
}

pub fn apply_security_layer(router: axum::Router, _state: MaltordState) -> axum::Router {
    router
}
