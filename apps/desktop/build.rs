use std::env;
use std::fs;
use std::path::Path;

const PLACEHOLDER_MARKER: &str = "data-maltor-placeholder=\"true\"";
const PLACEHOLDER_HTML: &str = "<!doctype html><html lang=\"en\" data-maltor-placeholder=\"true\"><head><meta charset=\"utf-8\" /><title>Maltor</title></head><body></body></html>\n";

fn is_placeholder_html(html: &str) -> bool {
    let lower = html.to_ascii_lowercase();
    lower.contains(PLACEHOLDER_MARKER) || !lower.contains("<script") || has_empty_body(&lower)
}

fn has_empty_body(lower_html: &str) -> bool {
    let Some(body_start) = lower_html.find("<body") else {
        return true;
    };
    let rest = &lower_html[body_start..];
    let Some(open_end) = rest.find('>') else {
        return true;
    };
    let after_open = &rest[open_end + 1..];
    let Some(close_start) = after_open.find("</body>") else {
        return true;
    };
    after_open[..close_start].trim().is_empty()
}

fn ensure_frontend_dist() {
    println!("cargo:rerun-if-changed=../web/dist/index.html");
    println!("cargo:rerun-if-env-changed=PROFILE");

    let dist_dir = Path::new("../web/dist");
    let index_html = dist_dir.join("index.html");
    let is_release = env::var("PROFILE").as_deref() == Ok("release");

    if is_release {
        let html = match fs::read_to_string(&index_html) {
            Ok(content) => content,
            Err(err) => panic!(
                "Release build requires built frontend assets at ../web/dist/index.html ({err}). Run `pnpm --filter @maltor/web build` first."
            ),
        };
        if is_placeholder_html(&html) {
            panic!(
                "Release build refused placeholder ../web/dist/index.html. Run `pnpm --filter @maltor/web build` first to generate real web assets."
            );
        }
        return;
    }

    if index_html.exists() {
        return;
    }
    if let Err(err) = fs::create_dir_all(dist_dir) {
        panic!("failed to create placeholder ../web/dist directory: {err}");
    }
    if let Err(err) = fs::write(&index_html, PLACEHOLDER_HTML) {
        panic!("failed to write placeholder ../web/dist/index.html: {err}");
    }
}

fn main() {
    ensure_frontend_dist();
    tauri_build::build();
}
