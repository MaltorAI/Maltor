//! Project CRUD domain service backed by `StorageClient`.

use std::collections::HashSet;

use maltor_contract::errors::DomainError;
use maltor_contract::ids::ProjectId;
use maltor_contract::rpc::projects::{
    Project, ProjectCreateInput, ProjectDeleteOutput, ProjectListOutput, ProjectUpdateInput,
};
use uuid::Uuid;

use crate::domains::{contract_err, invalid_input, not_found, storage_err};
use crate::storage::{ProjectPatch, StorageClient};
use crate::time::now_utc_iso8601;

fn normalize_directories(directories: Option<Vec<String>>) -> Vec<String> {
    let Some(dirs) = directories else {
        return Vec::new();
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for dir in dirs {
        let trimmed = dir.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_owned()) {
            out.push(trimmed.to_owned());
        }
    }
    out
}

fn validate_project_name(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 200 {
        return Err(invalid_input(
            "project name must be between 1 and 200 non-whitespace characters",
        ));
    }
    Ok(trimmed.to_owned())
}

/// Domain service managing Maltor projects and their workspace directories.
#[derive(Clone)]
pub struct ProjectsService {
    storage: StorageClient,
}

impl ProjectsService {
    #[must_use]
    pub const fn new(storage: StorageClient) -> Self {
        Self { storage }
    }

    pub async fn list(&self) -> Result<ProjectListOutput, DomainError> {
        let projects = self.storage.list_projects().await.map_err(storage_err)?;
        Ok(ProjectListOutput { projects })
    }

    pub async fn create(&self, input: ProjectCreateInput) -> Result<Project, DomainError> {
        let name = validate_project_name(&input.name)?;
        let directories = normalize_directories(input.directories);
        let timestamp = now_utc_iso8601();
        let id = ProjectId::new(format!("proj-{}", Uuid::new_v4())).map_err(contract_err)?;

        let project = Project {
            id,
            name,
            directories,
            created_at: timestamp.clone(),
            updated_at: timestamp,
        };
        self.storage
            .create_project(project)
            .await
            .map_err(storage_err)
    }

    pub async fn get(&self, project_id: &ProjectId) -> Result<Project, DomainError> {
        self.storage
            .get_project(project_id)
            .await
            .map_err(storage_err)?
            .ok_or_else(|| not_found(format!("Project \"{project_id}\" not found")))
    }

    pub async fn update(
        &self,
        project_id: &ProjectId,
        input: ProjectUpdateInput,
    ) -> Result<Project, DomainError> {
        let name = match input.name {
            Some(raw) => Some(validate_project_name(&raw)?),
            None => None,
        };
        let directories = input
            .directories
            .map(|dirs| normalize_directories(Some(dirs)));
        let patch = ProjectPatch {
            name,
            directories,
            updated_at: now_utc_iso8601(),
        };

        self.storage
            .update_project(project_id, patch)
            .await
            .map_err(storage_err)?
            .ok_or_else(|| not_found(format!("Project \"{project_id}\" not found")))
    }

    pub async fn delete(&self, project_id: &ProjectId) -> Result<ProjectDeleteOutput, DomainError> {
        let deleted = self
            .storage
            .delete_project(project_id)
            .await
            .map_err(storage_err)?;
        if !deleted {
            return Err(not_found(format!("Project \"{project_id}\" not found")));
        }
        Ok(ProjectDeleteOutput {
            project_id: project_id.clone(),
            deleted: true,
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use maltor_contract::errors::ErrorCode;

    use super::*;

    #[tokio::test]
    async fn project_crud_normalizes_directories_and_rejects_missing_ids() {
        let storage = StorageClient::open_in_memory().await.unwrap();
        let svc = ProjectsService::new(storage);

        let created = svc
            .create(ProjectCreateInput {
                name: "  Maltor Core  ".to_owned(),
                directories: Some(vec![
                    " /repo/a ".to_owned(),
                    "/repo/a".to_owned(),
                    "   ".to_owned(),
                    "/repo/b".to_owned(),
                ]),
            })
            .await
            .unwrap();
        assert!(created.id.as_str().starts_with("proj-"));
        assert_eq!(created.name, "Maltor Core");
        assert_eq!(created.directories, vec!["/repo/a", "/repo/b"]);

        let fetched = svc.get(&created.id).await.unwrap();
        assert_eq!(fetched, created);

        let updated = svc
            .update(
                &created.id,
                ProjectUpdateInput {
                    name: Some("  Maltor Engine ".to_owned()),
                    directories: Some(vec![" /repo/c ".to_owned()]),
                },
            )
            .await
            .unwrap();
        assert_eq!(updated.name, "Maltor Engine");
        assert_eq!(updated.directories, vec!["/repo/c"]);

        let listed = svc.list().await.unwrap();
        assert_eq!(listed.projects.len(), 1);
        assert_eq!(listed.projects[0].id, created.id);

        let deleted = svc.delete(&created.id).await.unwrap();
        assert_eq!(
            deleted,
            ProjectDeleteOutput {
                project_id: created.id.clone(),
                deleted: true,
            }
        );

        let missing = ProjectId::new("proj-missing").unwrap();
        for err in [
            svc.get(&created.id).await.unwrap_err(),
            svc.update(
                &missing,
                ProjectUpdateInput {
                    name: Some("x".to_owned()),
                    directories: None,
                },
            )
            .await
            .unwrap_err(),
            svc.delete(&missing).await.unwrap_err(),
        ] {
            assert_eq!(err.envelope.code, ErrorCode::NotFound);
        }
    }
}
