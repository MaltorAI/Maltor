//! Bounded wire validation primitives shared by deserializers and constructors.

use serde::{Deserialize, Deserializer, de};

use crate::errors::ContractError;

/// Largest integer representable losslessly as an IEEE-754 JSON/JavaScript `number` (`2^53 - 1`).
pub const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

pub fn validate_safe_u64(value: u64) -> Result<u64, ContractError> {
    if value > MAX_SAFE_INTEGER {
        return Err(ContractError::Validation {
            field: "integer",
            reason: format!("must be at most {MAX_SAFE_INTEGER} (IEEE-754 MAX_SAFE_INTEGER)"),
        });
    }
    Ok(value)
}

pub fn validate_trimmed_string(
    field: &'static str,
    raw: &str,
    min_len: usize,
    max_len: usize,
) -> Result<String, ContractError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len < min_len {
        return Err(ContractError::Validation {
            field,
            reason: format!("must be at least {min_len} non-whitespace characters"),
        });
    }
    if len > max_len {
        return Err(ContractError::Validation {
            field,
            reason: format!("must be at most {max_len} characters"),
        });
    }
    Ok(trimmed.to_owned())
}

pub fn validate_raw_string(
    field: &'static str,
    raw: &str,
    min_len: usize,
    max_len: usize,
) -> Result<String, ContractError> {
    let len = raw.chars().count();
    if len < min_len {
        return Err(ContractError::Validation {
            field,
            reason: format!("must be at least {min_len} characters"),
        });
    }
    if len > max_len {
        return Err(ContractError::Validation {
            field,
            reason: format!("must be at most {max_len} characters"),
        });
    }
    Ok(raw.to_owned())
}

pub fn validate_hex_color(raw: &str) -> Result<String, ContractError> {
    let bytes = raw.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(u8::is_ascii_hexdigit) {
        return Err(ContractError::Validation {
            field: "DesktopHexColor",
            reason: "expected 6-digit #rrggbb hex color".to_owned(),
        });
    }
    Ok(raw.to_owned())
}

pub fn validate_http_url(field: &'static str, raw: &str) -> Result<String, ContractError> {
    let rest = raw
        .strip_prefix("http://")
        .or_else(|| raw.strip_prefix("https://"))
        .ok_or_else(|| ContractError::Validation {
            field,
            reason: "expected http:// or https:// URL".to_owned(),
        })?;
    if rest.is_empty() || raw.chars().any(char::is_whitespace) {
        return Err(ContractError::Validation {
            field,
            reason: "URL must have a non-empty host and no whitespace".to_owned(),
        });
    }
    Ok(raw.to_owned())
}

pub fn validate_positive_f64(field: &'static str, value: f64) -> Result<f64, ContractError> {
    if !value.is_finite() || value <= 0.0 {
        return Err(ContractError::Validation {
            field,
            reason: "must be a finite positive number".to_owned(),
        });
    }
    Ok(value)
}

pub fn validate_unit_interval_f64(field: &'static str, value: f64) -> Result<f64, ContractError> {
    if !value.is_finite() || !(0.0..=1.0).contains(&value) {
        return Err(ContractError::Validation {
            field,
            reason: "must be a finite number in [0.0, 1.0]".to_owned(),
        });
    }
    Ok(value)
}

pub fn de_trimmed_string<'de, D, const MIN: usize, const MAX: usize>(
    deserializer: D,
) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = String::deserialize(deserializer)?;
    validate_trimmed_string("string", &raw, MIN, MAX).map_err(de::Error::custom)
}

pub fn de_opt_trimmed_string<'de, D, const MIN: usize, const MAX: usize>(
    deserializer: D,
) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = Option::<String>::deserialize(deserializer)?;
    raw.map(|s| validate_trimmed_string("string", &s, MIN, MAX).map_err(de::Error::custom))
        .transpose()
}

pub fn de_raw_string<'de, D, const MIN: usize, const MAX: usize>(
    deserializer: D,
) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = String::deserialize(deserializer)?;
    validate_raw_string("string", &raw, MIN, MAX).map_err(de::Error::custom)
}

pub fn de_opt_raw_string<'de, D, const MIN: usize, const MAX: usize>(
    deserializer: D,
) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = Option::<String>::deserialize(deserializer)?;
    raw.map(|s| validate_raw_string("string", &s, MIN, MAX).map_err(de::Error::custom))
        .transpose()
}

pub fn de_trimmed_string_vec<'de, D, const MIN: usize, const MAX: usize>(
    deserializer: D,
) -> Result<Vec<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let items = Vec::<String>::deserialize(deserializer)?;
    items
        .into_iter()
        .map(|s| validate_trimmed_string("item", &s, MIN, MAX).map_err(de::Error::custom))
        .collect()
}

pub fn de_opt_trimmed_string_vec<'de, D, const MIN: usize, const MAX: usize>(
    deserializer: D,
) -> Result<Option<Vec<String>>, D::Error>
where
    D: Deserializer<'de>,
{
    let items = Option::<Vec<String>>::deserialize(deserializer)?;
    items
        .map(|vec| {
            vec.into_iter()
                .map(|s| validate_trimmed_string("item", &s, MIN, MAX).map_err(de::Error::custom))
                .collect()
        })
        .transpose()
}

pub fn de_opt_bounded_u32<'de, D, const MIN: u32, const MAX: u32>(
    deserializer: D,
) -> Result<Option<u32>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Option::<u32>::deserialize(deserializer)?;
    if let Some(v) = value
        && !(MIN..=MAX).contains(&v)
    {
        return Err(de::Error::custom(format!(
            "value {v} out of allowed range {MIN}..={MAX}"
        )));
    }
    Ok(value)
}

pub fn de_safe_u64<'de, D>(deserializer: D) -> Result<u64, D::Error>
where
    D: Deserializer<'de>,
{
    let value = u64::deserialize(deserializer)?;
    validate_safe_u64(value).map_err(de::Error::custom)
}

pub fn de_opt_safe_u64<'de, D>(deserializer: D) -> Result<Option<u64>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Option::<u64>::deserialize(deserializer)?;
    value
        .map(|v| validate_safe_u64(v).map_err(de::Error::custom))
        .transpose()
}

pub fn de_positive_u64<'de, D>(deserializer: D) -> Result<u64, D::Error>
where
    D: Deserializer<'de>,
{
    let value = u64::deserialize(deserializer)?;
    if value == 0 {
        return Err(de::Error::custom("must be a positive integer (>= 1)"));
    }
    validate_safe_u64(value).map_err(de::Error::custom)
}

pub fn de_positive_f64<'de, D>(deserializer: D) -> Result<f64, D::Error>
where
    D: Deserializer<'de>,
{
    let value = f64::deserialize(deserializer)?;
    validate_positive_f64("number", value).map_err(de::Error::custom)
}

pub fn de_opt_unit_interval_f64<'de, D>(deserializer: D) -> Result<Option<f64>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Option::<f64>::deserialize(deserializer)?;
    value
        .map(|v| validate_unit_interval_f64("progress", v).map_err(de::Error::custom))
        .transpose()
}

pub fn de_http_url<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = String::deserialize(deserializer)?;
    validate_http_url("url", &raw).map_err(de::Error::custom)
}
