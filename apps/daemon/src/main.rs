fn main() {
    let _ = (
        maltord::cli::cli_version(),
        std::any::type_name::<tokio::runtime::Runtime>(),
    );
}
