use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::errors::DomainErrorEnvelope;
use crate::ids::ProjectId;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: ProjectId,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 200>")]
    #[schema(min_length = 1, max_length = 200, pattern = r"\S")]
    pub name: String,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string_vec::<_, 1, 4096>")]
    pub directories: Vec<String>,
    #[schema(format = "date-time")]
    pub created_at: String,
    #[schema(format = "date-time")]
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectListOutput {
    pub projects: Vec<Project>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCreateInput {
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 200>")]
    #[schema(min_length = 1, max_length = 200, pattern = r"\S")]
    pub name: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string_vec::<_, 1, 4096>"
    )]
    pub directories: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectUpdateInput {
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 1, 200>"
    )]
    #[schema(min_length = 1, max_length = 200, pattern = r"\S")]
    pub name: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string_vec::<_, 1, 4096>"
    )]
    pub directories: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDeleteOutput {
    pub project_id: ProjectId,
    pub deleted: bool,
}

#[utoipa::path(
    get,
    path = "/api/v1/projects",
    operation_id = "projects_list",
    tag = "projects",
    responses(
        (status = 200, description = "List registered projects", body = ProjectListOutput),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn projects_list_spec() {}

#[utoipa::path(
    post,
    path = "/api/v1/projects",
    operation_id = "projects_create",
    tag = "projects",
    request_body = ProjectCreateInput,
    responses(
        (status = 201, description = "Created project", body = Project),
        (status = 400, description = "Invalid input", body = DomainErrorEnvelope),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn projects_create_spec() {}

#[utoipa::path(
    get,
    path = "/api/v1/projects/{project_id}",
    operation_id = "projects_get",
    tag = "projects",
    params(
        ("project_id" = ProjectId, Path, description = "Project identifier")
    ),
    responses(
        (status = 200, description = "Project detail", body = Project),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 404, description = "Project not found", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn projects_get_spec() {}

#[utoipa::path(
    patch,
    path = "/api/v1/projects/{project_id}",
    operation_id = "projects_update",
    tag = "projects",
    params(
        ("project_id" = ProjectId, Path, description = "Project identifier")
    ),
    request_body = ProjectUpdateInput,
    responses(
        (status = 200, description = "Updated project", body = Project),
        (status = 400, description = "Invalid input", body = DomainErrorEnvelope),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 404, description = "Project not found", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn projects_update_spec() {}

#[utoipa::path(
    delete,
    path = "/api/v1/projects/{project_id}",
    operation_id = "projects_delete",
    tag = "projects",
    params(
        ("project_id" = ProjectId, Path, description = "Project identifier")
    ),
    responses(
        (status = 200, description = "Deleted project confirmation", body = ProjectDeleteOutput),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 404, description = "Project not found", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn projects_delete_spec() {}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn project_inputs_trim_and_reject_empty_or_oversized_names_and_directories() {
        let valid: ProjectCreateInput =
            serde_json::from_str(r#"{"name":"  Maltor  ","directories":["  /tmp/repo  "]}"#)
                .unwrap();
        assert_eq!(valid.name, "Maltor");
        assert_eq!(valid.directories, Some(vec!["/tmp/repo".to_owned()]));

        let invalid_cases = [
            r#"{"name":""}"#,
            r#"{"name":"   "}"#,
            &format!(r#"{{"name":"{}"}}"#, "n".repeat(201)),
            r#"{"name":"ok","directories":["   "]}"#,
        ];
        for raw in invalid_cases {
            assert!(
                serde_json::from_str::<ProjectCreateInput>(raw).is_err(),
                "expected ProjectCreateInput failure for {raw}"
            );
        }
    }
}
