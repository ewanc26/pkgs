//! Running external commands with explicit argument lists (no shell), with
//! dry-run support for anything that changes state on Tangled or in a remote.

use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

use crate::util::log;

/// Shared run settings. `dry_run` is set from `--dry-run`.
#[derive(Clone, Copy, Debug)]
pub struct Runner {
    pub dry_run: bool,
}

/// How a command's streams are wired. Defaults: stdin from /dev/null, output inherited.
#[derive(Default, Clone, Copy)]
pub struct Opts<'a> {
    /// Run in this directory.
    pub cwd: Option<&'a Path>,
    /// Text fed to stdin.
    pub stdin: Option<&'a str>,
    /// Collect stdout (and stderr if `merge_stderr`) instead of inheriting it.
    pub capture: bool,
    /// Discard stdout and stderr.
    pub quiet: bool,
    /// Include stderr in the captured output.
    pub merge_stderr: bool,
    /// Changes remote state; logged and skipped under `--dry-run`.
    pub mutating: bool,
}

/// Result of a command: whether it exited 0, and what it printed when captured.
#[derive(Debug, Default)]
pub struct Outcome {
    pub ok: bool,
    pub stdout: String,
}

impl Runner {
    /// Run `program` with `args`. A command that cannot be started counts as failed.
    pub fn run(&self, program: &str, args: &[&str], opts: Opts) -> Outcome {
        if opts.mutating && self.dry_run {
            log(format_args!("dry run, not executed: {program} {}", args.join(" ")));
            return Outcome { ok: true, stdout: String::new() };
        }

        let mut cmd = Command::new(program);
        cmd.args(args);
        if let Some(dir) = opts.cwd {
            cmd.current_dir(dir);
        }
        cmd.stdin(if opts.stdin.is_some() { Stdio::piped() } else { Stdio::null() });

        let capture_streams = opts.capture;
        if capture_streams {
            cmd.stdout(Stdio::piped());
        } else if opts.quiet {
            cmd.stdout(Stdio::null());
        }
        if opts.merge_stderr && capture_streams {
            cmd.stderr(Stdio::piped());
        } else if opts.quiet {
            cmd.stderr(Stdio::null());
        }

        let mut child = match cmd.spawn() {
            Ok(child) => child,
            Err(_) => return Outcome::default(),
        };

        if let Some(input) = opts.stdin {
            if let Some(mut pipe) = child.stdin.take() {
                // A child that exits early closes the pipe; that is not our error.
                let _ = pipe.write_all(input.as_bytes());
            }
        }

        match child.wait_with_output() {
            Ok(output) => {
                let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
                if opts.merge_stderr {
                    text.push_str(&String::from_utf8_lossy(&output.stderr));
                }
                Outcome { ok: output.status.success(), stdout: text }
            }
            Err(_) => Outcome::default(),
        }
    }

    /// Convenience: run with captured stdout, stderr discarded.
    pub fn capture(&self, program: &str, args: &[&str], stdin: Option<&str>) -> Outcome {
        self.run(program, args, Opts { capture: true, quiet: true, stdin, ..Opts::default() })
    }

    /// Convenience: run silently, reporting only success.
    pub fn quiet(&self, program: &str, args: &[&str]) -> bool {
        self.run(program, args, Opts { quiet: true, ..Opts::default() }).ok
    }
}
