use std::str::FromStr;

use axum::Json;
use axum::Router;
use axum::body::Bytes;
use axum::extract::{FromRequest, FromRequestParts, Path, Query, Request, State};
use axum::http::header::{self, HeaderMap, HeaderName, HeaderValue};
use axum::http::request::Parts;
use axum::http::{Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use maltor_contract::errors::ContractError;
use maltor_contract::ids::{ApprovalId, ProjectId, ThreadId};
use maltor_contract::rpc::approvals::{
    ApprovalListPendingOutput, ApprovalListPendingQuery, ApprovalResolveInput,
};
use maltor_contract::rpc::projects::{
    Project, ProjectCreateInput, ProjectDeleteOutput, ProjectListOutput, ProjectUpdateInput,
};
use maltor_contract::rpc::system::{
    SystemEchoInput, SystemEchoOutput, SystemHealthOutput, SystemInfoOutput,
};
use maltor_contract::rpc::threads::{
    Thread, ThreadCreateInput, ThreadGetOutput, ThreadInterruptOutput, ThreadListEventsOutput,
    ThreadListEventsQuery, ThreadListOutput, ThreadListQuery, ThreadSendMessageInput,
    ThreadSendMessageOutput,
};
use serde::de::DeserializeOwned;
use uuid::Uuid;

use crate::runtime::extract_bearer_header;
use crate::transport::error::TransportError;
use crate::transport::state::MaltordState;

const HEADER_X_REQUEST_ID: HeaderName = HeaderName::from_static("x-request-id");
const CORS_ALLOW_METHODS: &str = "GET, POST, PATCH, DELETE, OPTIONS";
const CORS_ALLOW_HEADERS: &str = "authorization, content-type, accept, x-request-id, mcp-session-id, mcp-protocol-version, last-event-id";
const CORS_MAX_AGE: &str = "600";
const MAX_REQUEST_ID_LEN: usize = 128;

/// Builds the OpenAPI v1 HTTP router plus unauthenticated liveness/readiness probes.
pub fn build_api_router(state: MaltordState) -> Router {
    let protected_v1 = Router::new()
        .route("/api/v1/system/info", get(system_info))
        .route("/api/v1/system/echo", post(system_echo))
        .route("/api/v1/projects", get(projects_list).post(projects_create))
        .route(
            "/api/v1/projects/{project_id}",
            get(projects_get)
                .patch(projects_update)
                .delete(projects_delete),
        )
        .route("/api/v1/threads", get(threads_list).post(threads_create))
        .route("/api/v1/threads/{thread_id}", get(threads_get))
        .route(
            "/api/v1/threads/{thread_id}/messages",
            post(threads_send_message),
        )
        .route(
            "/api/v1/threads/{thread_id}/interrupt",
            post(threads_interrupt),
        )
        .route(
            "/api/v1/threads/{thread_id}/events",
            get(threads_list_events),
        )
        .route("/api/v1/approvals/pending", get(approvals_list_pending))
        .route(
            "/api/v1/approvals/{approval_id}/resolve",
            post(approvals_resolve),
        )
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            require_bearer_auth,
        ));

    Router::new()
        .route("/healthz", get(system_health))
        .route("/readyz", get(system_ready))
        .route("/api/v1/system/health", get(system_health))
        .merge(protected_v1)
        .route("/api", any(api_not_found))
        .route("/api/{*rest}", any(api_not_found))
        .with_state(state)
}

/// Wraps the composed daemon router with outermost `x-request-id`, `Host`/`Origin` validation,
/// and exact CORS headers (including unauthenticated `OPTIONS` preflight handling).
pub fn apply_security_layer(router: Router, state: MaltordState) -> Router {
    router.layer(middleware::from_fn_with_state(state, security_middleware))
}

async fn security_middleware(
    State(state): State<MaltordState>,
    req: Request,
    next: Next,
) -> Response {
    let request_id = extract_or_generate_request_id(req.headers());

    let host_header = match extract_single_header_str(req.headers(), &header::HOST) {
        Ok(val) => val,
        Err(()) => {
            let mut res = TransportError::forbidden_origin("Malformed or duplicate Host header")
                .into_response();
            apply_response_headers(res.headers_mut(), &request_id, None);
            return res;
        }
    };
    let origin_header = match extract_single_header_str(req.headers(), &header::ORIGIN) {
        Ok(val) => val,
        Err(()) => {
            let mut res = TransportError::forbidden_origin("Malformed or duplicate Origin header")
                .into_response();
            apply_response_headers(res.headers_mut(), &request_id, None);
            return res;
        }
    };

    let allowed_origin = match state
        .origin_host_policy
        .validate(host_header, origin_header)
    {
        Ok(origin) => origin,
        Err(domain_err) => {
            let mut res = TransportError::Domain(domain_err).into_response();
            apply_response_headers(res.headers_mut(), &request_id, None);
            return res;
        }
    };

    if req.method() == Method::OPTIONS {
        let mut res = StatusCode::NO_CONTENT.into_response();
        apply_response_headers(res.headers_mut(), &request_id, allowed_origin.as_deref());
        return res;
    }

    let mut res = next.run(req).await;
    apply_response_headers(res.headers_mut(), &request_id, allowed_origin.as_deref());
    res
}

async fn require_bearer_auth(
    State(state): State<MaltordState>,
    req: Request,
    next: Next,
) -> Response {
    let auth_header = match extract_single_header_str(req.headers(), &header::AUTHORIZATION) {
        Ok(val) => val,
        Err(()) => {
            return TransportError::unauthorized("Malformed Authorization header").into_response();
        }
    };

    let Some(token) = extract_bearer_header(auth_header) else {
        return TransportError::unauthorized("Invalid or missing bearer token").into_response();
    };
    if !state.token_store.verify_bearer(token) {
        return TransportError::unauthorized("Invalid or missing bearer token").into_response();
    }

    next.run(req).await
}

pub(crate) fn extract_single_header_str<'a>(
    headers: &'a HeaderMap,
    name: &HeaderName,
) -> Result<Option<&'a str>, ()> {
    let mut values = headers.get_all(name).iter();
    let Some(first) = values.next() else {
        return Ok(None);
    };
    if values.next().is_some() {
        return Err(());
    }
    first.to_str().map(Some).map_err(|_| ())
}

fn extract_or_generate_request_id(headers: &HeaderMap) -> HeaderValue {
    if let Ok(Some(raw)) = extract_single_header_str(headers, &HEADER_X_REQUEST_ID) {
        let trimmed = raw.trim();
        let valid = !trimmed.is_empty()
            && trimmed.len() <= MAX_REQUEST_ID_LEN
            && trimmed.bytes().all(|b| b.is_ascii_graphic() || b == b' ');
        if valid && let Ok(val) = HeaderValue::from_str(trimmed) {
            return val;
        }
    }

    let generated = Uuid::new_v4().to_string();
    HeaderValue::from_str(&generated).unwrap_or_else(|_| HeaderValue::from_static("req-unknown"))
}

fn apply_response_headers(
    headers: &mut HeaderMap,
    request_id: &HeaderValue,
    allowed_origin: Option<&str>,
) {
    headers.insert(HEADER_X_REQUEST_ID, request_id.clone());
    apply_cors_headers(
        headers,
        allowed_origin,
        CORS_ALLOW_METHODS,
        CORS_ALLOW_HEADERS,
    );
}

pub(crate) fn apply_cors_headers(
    headers: &mut HeaderMap,
    allowed_origin: Option<&str>,
    allow_methods: &'static str,
    allow_headers: &'static str,
) {
    if let Some(origin) = allowed_origin
        && let Ok(origin_val) = HeaderValue::from_str(origin)
    {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin_val);
        append_vary_origin(headers);
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static(allow_methods),
        );
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static(allow_headers),
        );
        headers.insert(
            header::ACCESS_CONTROL_MAX_AGE,
            HeaderValue::from_static(CORS_MAX_AGE),
        );
    }
}

pub(crate) fn append_vary_origin(headers: &mut HeaderMap) {
    let existing = headers
        .get(header::VARY)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    match existing {
        None => {
            headers.insert(header::VARY, HeaderValue::from_static("Origin"));
        }
        Some(current) => {
            let has_origin = current
                .split(',')
                .any(|part| part.trim().eq_ignore_ascii_case("origin"));
            if !has_origin
                && let Ok(combined) = HeaderValue::from_str(&format!("{current}, Origin"))
            {
                headers.insert(header::VARY, combined);
            }
        }
    }
}

/// Strict JSON body extractor normalizing malformed JSON and contract validation errors into
/// `400 INVALID_INPUT` JSON `DomainErrorEnvelope` responses.
struct JsonBody<T>(T);

impl<S, T> FromRequest<S> for JsonBody<T>
where
    S: Send + Sync,
    T: DeserializeOwned,
{
    type Rejection = TransportError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        let bytes = Bytes::from_request(req, state)
            .await
            .map_err(|err| TransportError::invalid_input(format!("Invalid request body: {err}")))?;
        let parsed = serde_json::from_slice::<T>(&bytes).map_err(|err| {
            TransportError::invalid_input(format!("Invalid JSON request body: {err}"))
        })?;
        Ok(Self(parsed))
    }
}

/// Strict query extractor normalizing malformed query strings, out-of-range parameters, and
/// unknown fields (such as legacy `afterSeq`) into `400 INVALID_INPUT` JSON `DomainErrorEnvelope`.
struct StrictQuery<T>(T);

impl<S, T> FromRequestParts<S> for StrictQuery<T>
where
    S: Send + Sync,
    T: DeserializeOwned + Send,
{
    type Rejection = TransportError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let Query(value) = Query::<T>::from_request_parts(parts, state)
            .await
            .map_err(|err| {
                TransportError::invalid_input(format!("Invalid query parameters: {err}"))
            })?;
        Ok(Self(value))
    }
}

/// Strict path identifier extractor normalizing empty/oversized/whitespace IDs into
/// `400 INVALID_INPUT` JSON `DomainErrorEnvelope`.
struct PathId<T>(T);

impl<S, T> FromRequestParts<S> for PathId<T>
where
    S: Send + Sync,
    T: FromStr<Err = ContractError> + Send,
{
    type Rejection = TransportError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let Path(raw) = Path::<String>::from_request_parts(parts, state)
            .await
            .map_err(|err| {
                TransportError::invalid_input(format!("Invalid path parameter: {err}"))
            })?;
        let parsed =
            T::from_str(&raw).map_err(|err| TransportError::invalid_input(err.to_string()))?;
        Ok(Self(parsed))
    }
}

async fn api_not_found() -> TransportError {
    TransportError::not_found("API endpoint not found")
}

async fn system_health(State(state): State<MaltordState>) -> Json<SystemHealthOutput> {
    Json(state.domains.system.health())
}

async fn system_ready(
    State(state): State<MaltordState>,
) -> Result<Json<SystemHealthOutput>, TransportError> {
    if state.is_ready() {
        Ok(Json(state.domains.system.health()))
    } else {
        Err(TransportError::daemon_unavailable("Daemon is not ready"))
    }
}

async fn system_info(State(state): State<MaltordState>) -> Json<SystemInfoOutput> {
    Json(state.domains.system.info(state.capabilities))
}

async fn system_echo(
    State(state): State<MaltordState>,
    JsonBody(input): JsonBody<SystemEchoInput>,
) -> Result<Json<SystemEchoOutput>, TransportError> {
    Ok(Json(state.domains.system.echo(input)?))
}

async fn projects_list(
    State(state): State<MaltordState>,
) -> Result<Json<ProjectListOutput>, TransportError> {
    Ok(Json(state.domains.projects.list().await?))
}

async fn projects_create(
    State(state): State<MaltordState>,
    JsonBody(input): JsonBody<ProjectCreateInput>,
) -> Result<(StatusCode, Json<Project>), TransportError> {
    let created = state.domains.projects.create(input).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn projects_get(
    State(state): State<MaltordState>,
    PathId(project_id): PathId<ProjectId>,
) -> Result<Json<Project>, TransportError> {
    Ok(Json(state.domains.projects.get(&project_id).await?))
}

async fn projects_update(
    State(state): State<MaltordState>,
    PathId(project_id): PathId<ProjectId>,
    JsonBody(input): JsonBody<ProjectUpdateInput>,
) -> Result<Json<Project>, TransportError> {
    Ok(Json(
        state.domains.projects.update(&project_id, input).await?,
    ))
}

async fn projects_delete(
    State(state): State<MaltordState>,
    PathId(project_id): PathId<ProjectId>,
) -> Result<Json<ProjectDeleteOutput>, TransportError> {
    Ok(Json(state.domains.projects.delete(&project_id).await?))
}

async fn threads_list(
    State(state): State<MaltordState>,
    StrictQuery(query): StrictQuery<ThreadListQuery>,
) -> Result<Json<ThreadListOutput>, TransportError> {
    Ok(Json(state.domains.threads.list(query).await?))
}

async fn threads_create(
    State(state): State<MaltordState>,
    JsonBody(input): JsonBody<ThreadCreateInput>,
) -> Result<(StatusCode, Json<Thread>), TransportError> {
    let created = state.domains.threads.create(input).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn threads_get(
    State(state): State<MaltordState>,
    PathId(thread_id): PathId<ThreadId>,
) -> Result<Json<ThreadGetOutput>, TransportError> {
    Ok(Json(state.domains.threads.get(&thread_id).await?))
}

async fn threads_send_message(
    State(state): State<MaltordState>,
    PathId(thread_id): PathId<ThreadId>,
    JsonBody(input): JsonBody<ThreadSendMessageInput>,
) -> Result<Json<ThreadSendMessageOutput>, TransportError> {
    Ok(Json(
        state
            .domains
            .threads
            .send_message(&thread_id, input)
            .await?,
    ))
}

async fn threads_interrupt(
    State(state): State<MaltordState>,
    PathId(thread_id): PathId<ThreadId>,
) -> Result<Json<ThreadInterruptOutput>, TransportError> {
    Ok(Json(state.domains.threads.interrupt(&thread_id).await?))
}

async fn threads_list_events(
    State(state): State<MaltordState>,
    PathId(thread_id): PathId<ThreadId>,
    StrictQuery(query): StrictQuery<ThreadListEventsQuery>,
) -> Result<Json<ThreadListEventsOutput>, TransportError> {
    Ok(Json(
        state.domains.threads.list_events(&thread_id, query).await?,
    ))
}

async fn approvals_list_pending(
    State(state): State<MaltordState>,
    StrictQuery(query): StrictQuery<ApprovalListPendingQuery>,
) -> Result<Json<ApprovalListPendingOutput>, TransportError> {
    Ok(Json(state.domains.approvals.list_pending(query).await?))
}

async fn approvals_resolve(
    State(state): State<MaltordState>,
    PathId(approval_id): PathId<ApprovalId>,
    JsonBody(input): JsonBody<ApprovalResolveInput>,
) -> Result<Json<maltor_contract::events::thread::ApprovalRequest>, TransportError> {
    Ok(Json(
        state.domains.approvals.resolve(&approval_id, input).await?,
    ))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn request_id_preserves_valid_values_and_regenerates_hostile_or_oversized_inputs() {
        let mut headers = HeaderMap::new();
        headers.insert(HEADER_X_REQUEST_ID, HeaderValue::from_static("req-valid-1"));
        assert_eq!(
            extract_or_generate_request_id(&headers).to_str().unwrap(),
            "req-valid-1"
        );

        let oversized = "x".repeat(MAX_REQUEST_ID_LEN + 1);
        headers.insert(
            HEADER_X_REQUEST_ID,
            HeaderValue::from_str(&oversized).unwrap(),
        );
        let regenerated = extract_or_generate_request_id(&headers);
        assert_ne!(regenerated.to_str().unwrap(), oversized);
        assert!(Uuid::parse_str(regenerated.to_str().unwrap()).is_ok());

        headers.insert(HEADER_X_REQUEST_ID, HeaderValue::from_static("   "));
        let regenerated_blank = extract_or_generate_request_id(&headers);
        assert!(Uuid::parse_str(regenerated_blank.to_str().unwrap()).is_ok());
    }

    #[test]
    fn append_vary_origin_deduplicates_origin_token() {
        let mut headers = HeaderMap::new();
        append_vary_origin(&mut headers);
        assert_eq!(headers.get(header::VARY).unwrap(), "Origin");

        append_vary_origin(&mut headers);
        assert_eq!(headers.get(header::VARY).unwrap(), "Origin");

        headers.insert(header::VARY, HeaderValue::from_static("Accept-Encoding"));
        append_vary_origin(&mut headers);
        assert_eq!(
            headers.get(header::VARY).unwrap(),
            "Accept-Encoding, Origin"
        );
    }
}
