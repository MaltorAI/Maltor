#[derive(Debug, thiserror::Error, serde::Serialize)]
enum ScaffoldError {}

fn main() {
    let _ = (
        std::any::type_name::<ScaffoldError>(),
        std::any::type_name::<axum::Router>(),
        std::any::type_name::<clap::Command>(),
        std::any::type_name::<futures::future::Ready<()>>(),
        std::any::type_name::<rmcp::ErrorData>(),
        std::any::type_name::<serde_json::Value>(),
        std::any::type_name::<tokio::runtime::Runtime>(),
        std::any::type_name::<tracing::Span>(),
        std::any::type_name::<tracing_subscriber::EnvFilter>(),
        std::any::type_name::<uuid::Uuid>(),
    );
}
