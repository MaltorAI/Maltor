use std::fs;
use std::path::Path;

fn ensure_frontend_dist_placeholder() {
    let dist_dir = Path::new("../web/dist");
    let index_html = dist_dir.join("index.html");
    if index_html.exists() {
        return;
    }
    if let Err(err) = fs::create_dir_all(dist_dir) {
        panic!("failed to create placeholder ../web/dist directory: {err}");
    }
    let placeholder = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\" /><title>Maltor</title></head><body></body></html>\n";
    if let Err(err) = fs::write(&index_html, placeholder) {
        panic!("failed to write placeholder ../web/dist/index.html: {err}");
    }
}

fn main() {
    ensure_frontend_dist_placeholder();
    tauri_build::build();
}
