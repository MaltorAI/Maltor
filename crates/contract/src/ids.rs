use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Deserializer, Serialize, Serializer, de};
use utoipa::ToSchema;

use crate::errors::ContractError;
use crate::validation::validate_trimmed_string;

pub const MAX_ID_LEN: usize = 128;

macro_rules! define_bounded_id {
    ($name:ident, $label:literal) => {
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, ToSchema)]
        #[schema(value_type = String, min_length = 1, max_length = 128, pattern = r"\S")]
        pub struct $name(String);

        impl $name {
            pub fn new(raw: impl AsRef<str>) -> Result<Self, ContractError> {
                validate_trimmed_string($label, raw.as_ref(), 1, MAX_ID_LEN).map(Self)
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }

            pub fn into_inner(self) -> String {
                self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = ContractError;

            fn try_from(value: String) -> Result<Self, Self::Error> {
                Self::new(value)
            }
        }

        impl TryFrom<&str> for $name {
            type Error = ContractError;

            fn try_from(value: &str) -> Result<Self, Self::Error> {
                Self::new(value)
            }
        }

        impl FromStr for $name {
            type Err = ContractError;

            fn from_str(s: &str) -> Result<Self, Self::Err> {
                Self::new(s)
            }
        }

        impl From<$name> for String {
            fn from(value: $name) -> Self {
                value.0
            }
        }

        impl AsRef<str> for $name {
            fn as_ref(&self) -> &str {
                &self.0
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(&self.0)
            }
        }

        impl Serialize for $name {
            fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                self.0.serialize(serializer)
            }
        }

        impl<'de> Deserialize<'de> for $name {
            fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
                let raw = String::deserialize(deserializer)?;
                Self::new(raw).map_err(de::Error::custom)
            }
        }
    };
}

define_bounded_id!(HostId, "HostId");
define_bounded_id!(DaemonInstanceId, "DaemonInstanceId");
define_bounded_id!(SessionId, "SessionId");
define_bounded_id!(RunId, "RunId");
define_bounded_id!(EventId, "EventId");

impl EventId {
    /// Constructs a deterministic, infallible fallback `EventId` from a numeric sequence.
    /// `"evt-{u64}"` is always 5..=24 ASCII non-whitespace characters, strictly within `1..=128`.
    #[must_use]
    pub fn from_seq(seq: u64) -> Self {
        Self(format!("evt-{seq}"))
    }
}
define_bounded_id!(IdempotencyKey, "IdempotencyKey");
define_bounded_id!(ProjectId, "ProjectId");
define_bounded_id!(ThreadId, "ThreadId");
define_bounded_id!(TurnId, "TurnId");
define_bounded_id!(ApprovalId, "ApprovalId");

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn assert_bounded_id_invariants<T>()
    where
        T: for<'de> Deserialize<'de> + Serialize + AsRef<str> + fmt::Debug,
    {
        let valid_cases = [
            ("\"id-1\"", "id-1"),
            ("\"  id-trimmed  \"", "id-trimmed"),
            ("\"\\tid_with_tabs\\n\"", "id_with_tabs"),
        ];
        for (raw, expected) in valid_cases {
            let parsed: T = serde_json::from_str(raw).expect("valid id should parse");
            assert_eq!(parsed.as_ref(), expected);
            let encoded = serde_json::to_string(&parsed).expect("valid id should serialize");
            assert_eq!(encoded, format!("\"{expected}\""));
        }

        let max_valid = format!("\"{}\"", "a".repeat(MAX_ID_LEN));
        let parsed_max: T = serde_json::from_str(&max_valid).expect("128-char id valid");
        assert_eq!(parsed_max.as_ref().len(), MAX_ID_LEN);

        let oversized = format!("\"{}\"", "a".repeat(MAX_ID_LEN + 1));
        let invalid_cases = ["\"\"", "\"   \"", "\"\\t\\n \"", oversized.as_str()];
        for raw in invalid_cases {
            let result = serde_json::from_str::<T>(raw);
            assert!(result.is_err(), "expected invalid id for input {raw}");
        }
    }

    #[test]
    fn all_domain_ids_trim_and_reject_empty_whitespace_and_oversized_inputs() {
        assert_bounded_id_invariants::<HostId>();
        assert_bounded_id_invariants::<DaemonInstanceId>();
        assert_bounded_id_invariants::<SessionId>();
        assert_bounded_id_invariants::<RunId>();
        assert_bounded_id_invariants::<EventId>();
        assert_bounded_id_invariants::<IdempotencyKey>();
        assert_bounded_id_invariants::<ProjectId>();
        assert_bounded_id_invariants::<ThreadId>();
        assert_bounded_id_invariants::<TurnId>();
        assert_bounded_id_invariants::<ApprovalId>();
    }
}
