pub fn cli_version() -> &'static str {
    let _ = (
        std::any::type_name::<clap::Command>(),
        std::any::type_name::<futures::future::Ready<()>>(),
        std::any::type_name::<serde_json::Value>(),
        std::any::type_name::<tracing::Span>(),
        std::any::type_name::<tracing_subscriber::EnvFilter>(),
        std::any::type_name::<uuid::Uuid>(),
    );
    env!("CARGO_PKG_VERSION")
}
