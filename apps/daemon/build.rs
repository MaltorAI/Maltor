use std::env;
use std::fs;
use std::path::Path;

fn main() {
    println!("cargo:rerun-if-changed=../../apps/web/dist/index.html");
    println!("cargo:rerun-if-env-changed=PROFILE");

    if env::var_os("CARGO_FEATURE_EMBED_WEB").is_none()
        || env::var("PROFILE").as_deref() != Ok("release")
    {
        return;
    }

    let index_html = Path::new("../../apps/web/dist/index.html");
    let html = match fs::read_to_string(index_html) {
        Ok(content) => content,
        Err(err) => panic!(
            "Release build with embed-web requires ../../apps/web/dist/index.html ({err}). Run \"pnpm --filter @maltor/web build\" first."
        ),
    };
    let lower = html.to_ascii_lowercase();
    if html.trim().is_empty()
        || !lower.contains("<script")
        || lower.contains("data-maltor-placeholder=\"true\"")
        || lower.contains("<body></body>")
    {
        panic!(
            "Release build with embed-web refused missing/placeholder ../../apps/web/dist/index.html. Run \"pnpm --filter @maltor/web build\" first."
        );
    }
}
