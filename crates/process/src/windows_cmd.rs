use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use crate::error::ProcessError;

/// Metacharacters that can trigger command chaining, redirection, variable expansion,
/// block grouping, delimiter splitting, or quote breakout when invoking Windows `.cmd`/`.bat`
/// scripts through `cmd.exe /d /s /c`.
pub const FORBIDDEN_CMD_METACHARACTERS: &[char] = &[
    '&', '|', '<', '>', '^', '%', '!', '\r', '\n', '\0', '"', '(', ')', ';', ',', '=',
];

const DEFAULT_COMSPEC: &str = "cmd.exe";

/// Allowlist of Windows batch (`.cmd`/`.bat`) executables permitted to be wrapped via `ComSpec /d /s /c`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WindowsCmdAllowlist {
    allowed_stems: BTreeSet<String>,
}

impl WindowsCmdAllowlist {
    /// Creates an allowlist from executable names or stems (e.g. `"pnpm"`, `"npm.cmd"`, `"claude.bat"`).
    #[must_use]
    pub fn new<I, S>(entries: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut allowed_stems = BTreeSet::new();
        for entry in entries {
            if let Some(stem) = normalize_allowlist_stem(entry.as_ref()) {
                allowed_stems.insert(stem);
            }
        }
        Self { allowed_stems }
    }

    /// Returns true if `executable` is a `.cmd`/`.bat` path whose normalized stem is allowlisted.
    #[must_use]
    pub fn is_allowed(&self, executable: &Path) -> bool {
        let Some((stem, _ext)) = split_batch_file_name(executable) else {
            return false;
        };
        self.allowed_stems.contains(&stem)
    }
}

/// Validated `ComSpec /d /s /c` invocation ready for `shell: false` execution on Windows.
///
/// Pass [`Self::raw_command_line`] via `std::os::windows::process::CommandExt::raw_arg` —
/// NEVER via `Command::args`. Rust's `Command::args` applies MSVCRT quote escaping (`\"`)
/// per argument on Windows, which corrupts the outer/inner quote contract required by
/// `cmd.exe /d /s /c` and breaks batch script parsing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WindowsCmdInvocation {
    pub comspec: PathBuf,
    pub raw_command_line: String,
}

/// Returns true when `path` ends with a `.cmd` or `.bat` extension (ASCII case-insensitive).
#[must_use]
pub fn is_windows_batch_script(path: &Path) -> bool {
    split_batch_file_name(path).is_some()
}

/// Validates a single argument or token against Windows `cmd.exe` metacharacter injection.
pub fn validate_windows_cmd_token(context: &str, token: &str) -> Result<(), ProcessError> {
    if let Some(character) = token
        .chars()
        .find(|ch| FORBIDDEN_CMD_METACHARACTERS.contains(ch))
    {
        return Err(ProcessError::UnsafeWindowsCmdMetacharacter {
            context: context.to_string(),
            character,
        });
    }
    Ok(())
}

/// Builds a fail-closed `ComSpec /d /s /c` invocation for an explicitly allowlisted `.cmd`/`.bat` target.
pub fn build_windows_cmd_invocation(
    executable: &Path,
    args: &[String],
    allowlist: &WindowsCmdAllowlist,
    comspec: Option<&str>,
) -> Result<WindowsCmdInvocation, ProcessError> {
    let exe_str = executable
        .to_str()
        .ok_or_else(|| ProcessError::DisallowedWindowsCmd {
            executable: executable.to_path_buf(),
            reason: "executable path must be valid UTF-8".to_string(),
        })?;

    if exe_str.trim().is_empty() {
        return Err(ProcessError::DisallowedWindowsCmd {
            executable: executable.to_path_buf(),
            reason: "executable path is empty".to_string(),
        });
    }

    if !is_windows_batch_script(executable) {
        return Err(ProcessError::DisallowedWindowsCmd {
            executable: executable.to_path_buf(),
            reason: "target must have a .cmd or .bat extension".to_string(),
        });
    }

    if !allowlist.is_allowed(executable) {
        return Err(ProcessError::DisallowedWindowsCmd {
            executable: executable.to_path_buf(),
            reason: "target is not in the Windows batch allowlist".to_string(),
        });
    }

    validate_windows_cmd_token("executable", exe_str)?;

    let resolved_comspec = comspec
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(DEFAULT_COMSPEC);
    validate_windows_cmd_token("comspec", resolved_comspec)?;

    let mut command_parts = Vec::with_capacity(args.len() + 1);
    command_parts.push(quote_cmd_token(exe_str));

    for (index, arg) in args.iter().enumerate() {
        validate_windows_cmd_token(&format!("arg[{index}]"), arg)?;
        command_parts.push(quote_cmd_arg(arg));
    }

    // `cmd.exe /d /s /c` strips the outermost pair of quotes when `/s` is active,
    // preserving inner quotes around the executable path and spaced arguments.
    // Callers must pass `raw_command_line` with `CommandExt::raw_arg`, never `Command::args`.
    let raw_command_line = format!("/d /s /c \"{}\"", command_parts.join(" "));

    Ok(WindowsCmdInvocation {
        comspec: PathBuf::from(resolved_comspec),
        raw_command_line,
    })
}

fn quote_cmd_token(token: &str) -> String {
    // Double trailing backslashes before the closing quote so tokens like `C:\My Dir\`
    // never escape the closing `"` into `\"` during Windows command-line parsing.
    let trailing_backslashes = token.bytes().rev().take_while(|&b| b == b'\\').count();
    let escaped_suffix = "\\".repeat(trailing_backslashes);
    format!("\"{token}{escaped_suffix}\"")
}

fn quote_cmd_arg(arg: &str) -> String {
    if arg.is_empty() || arg.chars().any(char::is_whitespace) {
        quote_cmd_token(arg)
    } else {
        arg.to_string()
    }
}

fn normalize_allowlist_stem(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed
            .chars()
            .any(|ch| FORBIDDEN_CMD_METACHARACTERS.contains(&ch) || ch == '\\' || ch == '/')
    {
        return None;
    }

    let lowered = trimmed.to_ascii_lowercase();
    let stem = lowered
        .strip_suffix(".cmd")
        .or_else(|| lowered.strip_suffix(".bat"))
        .unwrap_or(&lowered);
    if stem.is_empty() {
        return None;
    }
    Some(stem.to_string())
}

fn split_batch_file_name(path: &Path) -> Option<(String, String)> {
    let raw = path.to_str()?;
    // Split on both Windows and POSIX separators so cross-platform unit tests parse Windows paths identically on Unix.
    let trimmed = raw.trim_end_matches(['\\', '/']);
    let file_name = trimmed
        .rsplit(['\\', '/'])
        .next()
        .filter(|name| !name.is_empty())?;
    let (stem, ext) = file_name.rsplit_once('.')?;
    if stem.is_empty() {
        return None;
    }
    let ext_lower = ext.to_ascii_lowercase();
    if ext_lower != "cmd" && ext_lower != "bat" {
        return None;
    }
    Some((stem.to_ascii_lowercase(), ext_lower))
}

#[cfg(test)]
#[allow(clippy::expect_used, clippy::unwrap_used)]
mod tests {
    use std::path::Path;

    use crate::error::ProcessError;

    use super::{WindowsCmdAllowlist, build_windows_cmd_invocation, is_windows_batch_script};

    #[test]
    fn allowlisted_batch_scripts_build_comspec_d_s_c_invocation() {
        let allowlist = WindowsCmdAllowlist::new(["pnpm", "npm.cmd", "claude.BAT"]);
        let cases = [
            (
                r"C:\Program Files\nodejs\pnpm.cmd",
                vec!["--version".to_string()],
                Some(r"C:\Windows\System32\cmd.exe"),
                r"C:\Windows\System32\cmd.exe",
                r#"/d /s /c ""C:\Program Files\nodejs\pnpm.cmd" --version""#,
            ),
            (
                r"C:\Tools\CLAUDE.BAT",
                vec!["--cwd".to_string(), r"C:\My Repo\app".to_string()],
                None,
                "cmd.exe",
                r#"/d /s /c ""C:\Tools\CLAUDE.BAT" --cwd "C:\My Repo\app"""#,
            ),
            (
                r"C:\Tools\CLAUDE.BAT",
                vec!["--cwd".to_string(), r"C:\My Repo\".to_string()],
                None,
                "cmd.exe",
                r#"/d /s /c ""C:\Tools\CLAUDE.BAT" --cwd "C:\My Repo\\"""#,
            ),
            (
                "npm.cmd",
                vec!["run".to_string(), "build".to_string()],
                Some("cmd.exe"),
                "cmd.exe",
                r#"/d /s /c ""npm.cmd" run build""#,
            ),
        ];

        for (exe, args, comspec, expected_comspec, expected_raw_cmdline) in cases {
            assert!(is_windows_batch_script(Path::new(exe)));
            let invocation =
                build_windows_cmd_invocation(Path::new(exe), &args, &allowlist, comspec)
                    .expect("allowlisted safe batch command should succeed");
            assert_eq!(invocation.comspec, Path::new(expected_comspec));
            assert_eq!(invocation.raw_command_line, expected_raw_cmdline);
        }
    }

    #[test]
    fn non_allowlisted_or_non_batch_executables_are_rejected_fail_closed() {
        let allowlist = WindowsCmdAllowlist::new(["pnpm"]);
        let cases = [
            r"C:\Tools\evil.cmd",
            r"C:\Tools\evil.bat",
            r"C:\Tools\pnpm.exe",
            r"C:\Tools\pnpm",
            "",
        ];

        for exe in cases {
            let err = build_windows_cmd_invocation(Path::new(exe), &[], &allowlist, None)
                .expect_err("non-allowlisted or non-batch executable must fail closed");
            assert!(
                matches!(err, ProcessError::DisallowedWindowsCmd { .. }),
                "expected DisallowedWindowsCmd for `{exe}`, got {err:?}"
            );
        }
    }

    #[test]
    fn hostile_cmd_metacharacters_are_rejected_in_args_and_paths() {
        let allowlist = WindowsCmdAllowlist::new(["pnpm"]);
        let hostile_args = [
            ("ampersand", "ok&calc.exe", '&'),
            ("pipe", "ok|whoami", '|'),
            ("redirect_in", "ok<secret.txt", '<'),
            ("redirect_out", "ok>out.txt", '>'),
            ("caret", "ok^escape", '^'),
            ("percent", "%PATH%", '%'),
            ("delayed_expansion", "!SECRET!", '!'),
            ("carriage_return", "ok\rcalc", '\r'),
            ("newline", "ok\ncalc", '\n'),
            ("nul", "ok\0calc", '\0'),
            ("double_quote", "ok\"calc", '"'),
            ("open_paren", "ok(calc)", '('),
            ("close_paren", "ok)calc", ')'),
            ("semicolon", "ok;calc", ';'),
            ("comma", "ok,calc", ','),
            ("equals", "KEY=VAL", '='),
        ];

        for (case, arg, expected_char) in hostile_args {
            let err = build_windows_cmd_invocation(
                Path::new(r"C:\Tools\pnpm.cmd"),
                &[arg.to_string()],
                &allowlist,
                None,
            )
            .expect_err("hostile cmd metacharacter in arg must be rejected");
            assert!(
                matches!(
                    err,
                    ProcessError::UnsafeWindowsCmdMetacharacter { character, .. }
                        if character == expected_char
                ),
                "case `{case}` expected char {expected_char:?}, got {err:?}"
            );
        }

        let hostile_path_err = build_windows_cmd_invocation(
            Path::new(r"C:\Tools&Evil\pnpm.cmd"),
            &["--version".to_string()],
            &allowlist,
            None,
        )
        .expect_err("hostile metacharacter in executable path must be rejected");
        assert!(matches!(
            hostile_path_err,
            ProcessError::UnsafeWindowsCmdMetacharacter { character: '&', .. }
        ));
    }
}
