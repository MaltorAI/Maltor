//! Zero-dependency UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SS.mmmZ`) timestamp utilities.

/// Current wall-clock time as Unix epoch milliseconds.
#[must_use]
pub fn now_unix_ms() -> u64 {
    maltor_agents::now_unix_ms()
}

/// Current wall-clock time formatted as UTC RFC-3339 / ISO-8601 (`YYYY-MM-DDTHH:MM:SS.mmmZ`).
#[must_use]
pub fn now_utc_iso8601() -> String {
    maltor_agents::now_rfc3339_utc()
}

/// Formats Unix epoch milliseconds into UTC RFC-3339 (`YYYY-MM-DDTHH:MM:SS.mmmZ`).
#[must_use]
pub fn format_unix_ms_iso8601(unix_ms: u64) -> String {
    maltor_agents::format_unix_ms_rfc3339(unix_ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_known_utc_epochs_and_leap_days_to_rfc3339() {
        assert_eq!(format_unix_ms_iso8601(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(
            format_unix_ms_iso8601(951_782_400_123),
            "2000-02-29T00:00:00.123Z"
        );
        assert_eq!(
            format_unix_ms_iso8601(1_735_257_600_987),
            "2024-12-27T00:00:00.987Z"
        );
    }
}
