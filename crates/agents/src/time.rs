//! Zero-dependency UTC RFC-3339 (`YYYY-MM-DDTHH:MM:SS.mmmZ`) timestamp utilities.

use std::time::{SystemTime, UNIX_EPOCH};

/// Current wall-clock time as Unix epoch milliseconds.
#[must_use]
pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

/// Current wall-clock time formatted as UTC RFC-3339 / ISO-8601 (`YYYY-MM-DDTHH:MM:SS.mmmZ`).
#[must_use]
pub fn now_rfc3339_utc() -> String {
    format_unix_ms_rfc3339(now_unix_ms())
}

/// Formats Unix epoch milliseconds into UTC RFC-3339 (`YYYY-MM-DDTHH:MM:SS.mmmZ`)
/// using Howard Hinnant's proleptic Gregorian `civil_from_days` algorithm.
#[must_use]
pub fn format_unix_ms_rfc3339(unix_ms: u64) -> String {
    let total_secs = unix_ms / 1_000;
    let millis = unix_ms % 1_000;
    let days = (total_secs / 86_400) as i64;
    let day_secs = total_secs % 86_400;

    let hour = day_secs / 3_600;
    let minute = (day_secs % 3_600) / 60;
    let second = day_secs % 60;

    // Howard Hinnant's civil_from_days (days since 1970-01-01 -> year, month, day).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let mut year = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    if month <= 2 {
        year += 1;
    }

    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_known_utc_epochs_and_leap_days_to_rfc3339() {
        assert_eq!(format_unix_ms_rfc3339(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(
            format_unix_ms_rfc3339(951_782_400_123),
            "2000-02-29T00:00:00.123Z"
        );
        assert_eq!(
            format_unix_ms_rfc3339(1_735_257_600_987),
            "2024-12-27T00:00:00.987Z"
        );
    }
}
