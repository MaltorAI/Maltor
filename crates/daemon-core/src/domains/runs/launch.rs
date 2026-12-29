//! Subprocess launch specification and resolver adapters for agent turns.

use std::collections::BTreeMap;
use std::path::PathBuf;

use maltor_contract::errors::DomainError;
use maltor_contract::rpc::projects::Project;
use maltor_contract::rpc::threads::Thread;

/// Resolved subprocess launch parameters for starting an agent turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentLaunchSpec {
    pub driver: String,
    pub command: String,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub env: BTreeMap<String, String>,
}

/// Resolves the agent executable, arguments, working directory, and environment for a thread.
pub trait AgentLaunchResolver: Send + Sync {
    fn resolve(
        &self,
        thread: &Thread,
        project: Option<&Project>,
    ) -> Result<AgentLaunchSpec, DomainError>;
}

/// Fixed-command launch resolver useful for deterministic tests and single-agent host setups.
#[derive(Debug, Clone)]
pub struct StaticCommandLaunchResolver {
    pub driver: Option<String>,
    pub command: String,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub env: BTreeMap<String, String>,
}

impl StaticCommandLaunchResolver {
    #[must_use]
    pub fn new(command: impl Into<String>, args: Vec<String>) -> Self {
        Self {
            driver: None,
            command: command.into(),
            args,
            cwd: None,
            env: BTreeMap::new(),
        }
    }

    #[must_use]
    pub fn with_driver(mut self, driver: impl Into<String>) -> Self {
        self.driver = Some(driver.into());
        self
    }

    #[must_use]
    pub fn with_cwd(mut self, cwd: impl Into<PathBuf>) -> Self {
        self.cwd = Some(cwd.into());
        self
    }

    #[must_use]
    pub fn with_env(mut self, env: BTreeMap<String, String>) -> Self {
        self.env = env;
        self
    }
}

impl AgentLaunchResolver for StaticCommandLaunchResolver {
    fn resolve(
        &self,
        thread: &Thread,
        project: Option<&Project>,
    ) -> Result<AgentLaunchSpec, DomainError> {
        let cwd = self.cwd.clone().or_else(|| {
            project
                .and_then(|p| p.directories.first())
                .map(PathBuf::from)
        });
        Ok(AgentLaunchSpec {
            driver: self
                .driver
                .clone()
                .unwrap_or_else(|| thread.agent_driver.clone()),
            command: self.command.clone(),
            args: self.args.clone(),
            cwd,
            env: self.env.clone(),
        })
    }
}

/// Closure-backed [`AgentLaunchResolver`] adapter.
pub struct FnLaunchResolver<F>(F);

impl<F> FnLaunchResolver<F>
where
    F: Fn(&Thread, Option<&Project>) -> Result<AgentLaunchSpec, DomainError> + Send + Sync,
{
    #[must_use]
    pub const fn new(f: F) -> Self {
        Self(f)
    }
}

impl<F> AgentLaunchResolver for FnLaunchResolver<F>
where
    F: Fn(&Thread, Option<&Project>) -> Result<AgentLaunchSpec, DomainError> + Send + Sync,
{
    fn resolve(
        &self,
        thread: &Thread,
        project: Option<&Project>,
    ) -> Result<AgentLaunchSpec, DomainError> {
        (self.0)(thread, project)
    }
}
