#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    maltor_desktop::platform::apply_linux_dmabuf_policy_before_init();
    if let Err(err) = maltor_desktop::run() {
        eprintln!("maltor-desktop fatal error: {err}");
        std::process::exit(1);
    }
}
