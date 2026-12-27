use crate::state::MaltordState;

pub fn build_mcp_router(_state: MaltordState) -> axum::Router {
    let _ = std::any::type_name::<rmcp::ErrorData>();
    axum::Router::new()
}
