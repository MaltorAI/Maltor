use std::env;
use std::path::PathBuf;
use std::process::ExitCode;

use maltor_contract::openapi::export_contract_artifacts;

fn main() -> ExitCode {
    let Some(out_dir) = env::args_os().nth(1) else {
        eprintln!("usage: export_contract <output_directory>");
        return ExitCode::from(2);
    };
    let path = PathBuf::from(out_dir);
    if let Err(err) = export_contract_artifacts(&path) {
        eprintln!(
            "failed to export contract artifacts to {}: {err}",
            path.display()
        );
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
