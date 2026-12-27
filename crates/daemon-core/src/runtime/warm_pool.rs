use std::collections::BTreeMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use maltor_agents::AgentConnection;

pub const DEFAULT_STANDARD_IDLE_TTL: Duration = Duration::from_secs(150);
pub const DEFAULT_STICKY_IDLE_TTL: Duration = Duration::from_secs(20 * 60);
pub const DEFAULT_MAX_LIFETIME: Duration = Duration::from_secs(4 * 60 * 60);
pub const DEFAULT_MAX_IDLE_CONNECTIONS: usize = 8;
pub const DEFAULT_CLOSE_GRACE: Duration = Duration::from_secs(2);

pub type CloseBoxFuture<'a> = Pin<Box<dyn Future<Output = Result<(), String>> + Send + 'a>>;

pub trait CloseableConnection: Send + Sync {
    fn close_connection(&self, grace: Option<Duration>) -> CloseBoxFuture<'_>;
}

impl CloseableConnection for Arc<dyn AgentConnection> {
    fn close_connection(&self, grace: Option<Duration>) -> CloseBoxFuture<'_> {
        let conn = Arc::clone(self);
        Box::pin(async move { conn.close(grace).await.map_err(|err| err.to_string()) })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WarmTier {
    /// Immediate (`0ms`) close on release (unattended/background steps).
    Ephemeral,
    /// Tier A: Resumable interactive (`150s` default idle TTL).
    Standard,
    /// Tier B: Non-resumable interactive (`20min` default idle TTL).
    Sticky,
}

impl WarmTier {
    pub const MAX_LIFETIME: Duration = DEFAULT_MAX_LIFETIME;

    #[must_use]
    pub fn idle_ttl(self, policy: &WarmPoolPolicy) -> Duration {
        match self {
            Self::Ephemeral => Duration::ZERO,
            Self::Standard => policy.standard_idle_ttl,
            Self::Sticky => policy.sticky_idle_ttl,
        }
    }

    const fn eviction_tier_rank(self) -> u8 {
        match self {
            Self::Ephemeral => 0,
            Self::Standard => 1,
            Self::Sticky => 2,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WarmPoolPolicy {
    pub standard_idle_ttl: Duration,
    pub sticky_idle_ttl: Duration,
    pub max_lifetime: Duration,
    pub max_idle_connections: usize,
    pub close_grace: Duration,
}

impl Default for WarmPoolPolicy {
    fn default() -> Self {
        Self {
            standard_idle_ttl: DEFAULT_STANDARD_IDLE_TTL,
            sticky_idle_ttl: DEFAULT_STICKY_IDLE_TTL,
            max_lifetime: DEFAULT_MAX_LIFETIME,
            max_idle_connections: DEFAULT_MAX_IDLE_CONNECTIONS,
            close_grace: DEFAULT_CLOSE_GRACE,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReleaseOutcome {
    NotFound,
    StillActive { active_leases: usize },
    ClosedImmediately,
    PooledIdle { evicted_keys: Vec<String> },
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct WarmPoolStats {
    pub active_count: usize,
    pub idle_count: usize,
    pub total_count: usize,
}

struct PoolEntry<C> {
    connection: C,
    tier: WarmTier,
    created_at_ms: u64,
    last_used_at_ms: u64,
    last_touch_seq: u64,
    idle_since_ms: Option<u64>,
    active_leases: usize,
}

struct PoolState<C> {
    entries: BTreeMap<String, PoolEntry<C>>,
    touch_seq: u64,
}

struct WarmPoolInner<C> {
    policy: WarmPoolPolicy,
    state: Mutex<PoolState<C>>,
}

pub struct WarmConnectionPool<C: CloseableConnection + Clone = Arc<dyn AgentConnection>> {
    inner: Arc<WarmPoolInner<C>>,
}

impl<C: CloseableConnection + Clone> Clone for WarmConnectionPool<C> {
    fn clone(&self) -> Self {
        Self {
            inner: Arc::clone(&self.inner),
        }
    }
}

impl<C: CloseableConnection + Clone> WarmConnectionPool<C> {
    #[must_use]
    pub fn new(policy: WarmPoolPolicy) -> Self {
        Self {
            inner: Arc::new(WarmPoolInner {
                policy,
                state: Mutex::new(PoolState {
                    entries: BTreeMap::new(),
                    touch_seq: 0,
                }),
            }),
        }
    }

    #[must_use]
    pub fn with_default_policy() -> Self {
        Self::new(WarmPoolPolicy::default())
    }

    #[must_use]
    pub fn policy(&self) -> WarmPoolPolicy {
        self.inner.policy
    }

    pub async fn register_active(
        &self,
        key: impl Into<String>,
        connection: C,
        tier: WarmTier,
        now_ms: u64,
    ) {
        let displaced = {
            let mut guard = self
                .inner
                .state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            guard.touch_seq = guard.touch_seq.saturating_add(1);
            let seq = guard.touch_seq;
            guard.entries.insert(
                key.into(),
                PoolEntry {
                    connection,
                    tier,
                    created_at_ms: now_ms,
                    last_used_at_ms: now_ms,
                    last_touch_seq: seq,
                    idle_since_ms: None,
                    active_leases: 1,
                },
            )
        };

        if let Some(old_entry) = displaced {
            let _ = old_entry
                .connection
                .close_connection(Some(self.inner.policy.close_grace))
                .await;
        }
    }

    pub async fn checkout(&self, key: &str, now_ms: u64) -> Option<C> {
        let policy = self.inner.policy;
        let (leased, expired_to_close) = {
            let mut guard = self
                .inner
                .state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);

            let should_evict = guard.entries.get(key).is_some_and(|entry| {
                entry.active_leases == 0 && is_expired(entry, &policy, now_ms)
            });

            if should_evict {
                let removed = guard.entries.remove(key).map(|entry| entry.connection);
                (None, removed)
            } else {
                guard.touch_seq = guard.touch_seq.saturating_add(1);
                let seq = guard.touch_seq;
                let conn = guard.entries.get_mut(key).map(|entry| {
                    entry.active_leases = entry.active_leases.saturating_add(1);
                    entry.idle_since_ms = None;
                    entry.last_used_at_ms = now_ms;
                    entry.last_touch_seq = seq;
                    entry.connection.clone()
                });
                (conn, None)
            }
        };

        if let Some(conn) = expired_to_close {
            let _ = conn.close_connection(Some(policy.close_grace)).await;
        }

        leased
    }

    pub async fn release(&self, key: &str, now_ms: u64) -> ReleaseOutcome {
        let policy = self.inner.policy;
        let max_lifetime_ms = duration_to_ms(policy.max_lifetime);

        let (outcome, to_close) = {
            let mut guard = self
                .inner
                .state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);

            let Some(entry) = guard.entries.get_mut(key) else {
                return ReleaseOutcome::NotFound;
            };

            entry.active_leases = entry.active_leases.saturating_sub(1);
            if entry.active_leases > 0 {
                return ReleaseOutcome::StillActive {
                    active_leases: entry.active_leases,
                };
            }

            let exceeded_lifetime = now_ms.saturating_sub(entry.created_at_ms) >= max_lifetime_ms;
            let close_immediately = entry.tier == WarmTier::Ephemeral
                || exceeded_lifetime
                || policy.max_idle_connections == 0;

            if close_immediately {
                let removed = guard.entries.remove(key);
                let conns = removed.into_iter().map(|e| e.connection).collect();
                (ReleaseOutcome::ClosedImmediately, conns)
            } else {
                guard.touch_seq = guard.touch_seq.saturating_add(1);
                let seq = guard.touch_seq;
                if let Some(entry) = guard.entries.get_mut(key) {
                    entry.idle_since_ms = Some(now_ms);
                    entry.last_used_at_ms = now_ms;
                    entry.last_touch_seq = seq;
                }

                let mut evicted_keys = Vec::new();
                let mut evicted_conns = Vec::new();
                while idle_entry_count(&guard.entries) > policy.max_idle_connections {
                    let Some(victim_key) = pick_lru_idle_key(&guard.entries) else {
                        break;
                    };
                    if let Some(victim) = guard.entries.remove(&victim_key) {
                        evicted_keys.push(victim_key);
                        evicted_conns.push(victim.connection);
                    }
                }
                (ReleaseOutcome::PooledIdle { evicted_keys }, evicted_conns)
            }
        };

        for conn in to_close {
            let _ = conn.close_connection(Some(policy.close_grace)).await;
        }
        outcome
    }

    pub async fn evict_expired(&self, now_ms: u64) -> Vec<String> {
        let policy = self.inner.policy;
        let (evicted_keys, to_close) = {
            let mut guard = self
                .inner
                .state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);

            // Never evict an entry with active leases (`active_leases > 0`).
            let expired_keys: Vec<String> = guard
                .entries
                .iter()
                .filter(|(_, entry)| entry.active_leases == 0 && is_expired(entry, &policy, now_ms))
                .map(|(k, _)| k.clone())
                .collect();

            let mut conns = Vec::with_capacity(expired_keys.len());
            for key in &expired_keys {
                if let Some(entry) = guard.entries.remove(key) {
                    conns.push(entry.connection);
                }
            }
            (expired_keys, conns)
        };

        for conn in to_close {
            let _ = conn.close_connection(Some(policy.close_grace)).await;
        }
        evicted_keys
    }

    pub async fn remove_and_close(&self, key: &str, grace: Option<Duration>) -> bool {
        let removed = {
            let mut guard = self
                .inner
                .state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            guard.entries.remove(key)
        };

        if let Some(entry) = removed {
            let effective_grace = grace.or(Some(self.inner.policy.close_grace));
            let _ = entry.connection.close_connection(effective_grace).await;
            true
        } else {
            false
        }
    }

    /// Closes all currently idle entries (`active_leases == 0`) without disturbing active leases.
    pub async fn close_all(&self, grace: Option<Duration>) -> usize {
        let to_close = {
            let mut guard = self
                .inner
                .state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);

            let idle_keys: Vec<String> = guard
                .entries
                .iter()
                .filter(|(_, entry)| entry.active_leases == 0)
                .map(|(k, _)| k.clone())
                .collect();

            let mut conns = Vec::with_capacity(idle_keys.len());
            for key in idle_keys {
                if let Some(entry) = guard.entries.remove(&key) {
                    conns.push(entry.connection);
                }
            }
            conns
        };

        let closed = to_close.len();
        let effective_grace = grace.or(Some(self.inner.policy.close_grace));
        for conn in to_close {
            let _ = conn.close_connection(effective_grace).await;
        }
        closed
    }

    #[must_use]
    pub fn stats(&self) -> WarmPoolStats {
        let guard = self
            .inner
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let total_count = guard.entries.len();
        let idle_count = idle_entry_count(&guard.entries);
        WarmPoolStats {
            active_count: total_count.saturating_sub(idle_count),
            idle_count,
            total_count,
        }
    }

    #[must_use]
    pub fn contains(&self, key: &str) -> bool {
        let guard = self
            .inner
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.entries.contains_key(key)
    }
}

fn duration_to_ms(duration: Duration) -> u64 {
    u64::try_from(duration.as_millis()).unwrap_or(u64::MAX)
}

fn is_expired<C>(entry: &PoolEntry<C>, policy: &WarmPoolPolicy, now_ms: u64) -> bool {
    let max_lifetime_ms = duration_to_ms(policy.max_lifetime);
    if now_ms.saturating_sub(entry.created_at_ms) >= max_lifetime_ms {
        return true;
    }
    let tier_ttl_ms = duration_to_ms(entry.tier.idle_ttl(policy));
    entry
        .idle_since_ms
        .is_some_and(|since| now_ms.saturating_sub(since) >= tier_ttl_ms)
}

fn idle_entry_count<C>(entries: &BTreeMap<String, PoolEntry<C>>) -> usize {
    entries.values().filter(|e| e.active_leases == 0).count()
}

fn pick_lru_idle_key<C>(entries: &BTreeMap<String, PoolEntry<C>>) -> Option<String> {
    entries
        .iter()
        .filter(|(_, entry)| entry.active_leases == 0)
        .min_by(|(k_a, a), (k_b, b)| {
            (
                a.tier.eviction_tier_rank(),
                a.last_used_at_ms,
                a.last_touch_seq,
                k_a.as_str(),
            )
                .cmp(&(
                    b.tier.eviction_tier_rank(),
                    b.last_used_at_ms,
                    b.last_touch_seq,
                    k_b.as_str(),
                ))
        })
        .map(|(k, _)| k.clone())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use super::*;

    #[derive(Clone)]
    struct TestConn {
        id: &'static str,
        close_count: Arc<AtomicUsize>,
    }

    impl TestConn {
        fn new(id: &'static str) -> Self {
            Self {
                id,
                close_count: Arc::new(AtomicUsize::new(0)),
            }
        }

        fn closed_times(&self) -> usize {
            self.close_count.load(Ordering::Acquire)
        }
    }

    impl CloseableConnection for TestConn {
        fn close_connection(&self, _grace: Option<Duration>) -> CloseBoxFuture<'_> {
            let count = Arc::clone(&self.close_count);
            Box::pin(async move {
                count.fetch_add(1, Ordering::AcqRel);
                Ok(())
            })
        }
    }

    #[tokio::test]
    async fn enforces_ephemeral_immediate_close_tier_ttls_and_max_lifetime() {
        let pool = WarmConnectionPool::<TestConn>::with_default_policy();

        let eph = TestConn::new("eph");
        pool.register_active("eph", eph.clone(), WarmTier::Ephemeral, 1_000)
            .await;
        assert_eq!(
            pool.release("eph", 1_050).await,
            ReleaseOutcome::ClosedImmediately
        );
        assert_eq!(eph.closed_times(), 1);
        assert!(!pool.contains("eph"));

        let std_conn = TestConn::new("std");
        let sticky_conn = TestConn::new("sticky");
        pool.register_active("std", std_conn.clone(), WarmTier::Standard, 1_000)
            .await;
        pool.register_active("sticky", sticky_conn.clone(), WarmTier::Sticky, 1_000)
            .await;
        assert_eq!(
            pool.release("std", 2_000).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec![]
            }
        );
        assert_eq!(
            pool.release("sticky", 2_000).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec![]
            }
        );

        // Before 150s neither expires
        assert!(pool.evict_expired(151_999).await.is_empty());

        // At 150s idle, Standard expires while Sticky remains warm
        let evicted_std = pool.evict_expired(152_000).await;
        assert_eq!(evicted_std, vec!["std".to_owned()]);
        assert_eq!(std_conn.closed_times(), 1);
        assert_eq!(sticky_conn.closed_times(), 0);

        // Keep Sticky warm within its 20min idle TTL until the hard 4h MaxLifetime cap triggers
        let fifteen_mins_ms = 15 * 60 * 1_000u64;
        let four_hours_ms = DEFAULT_MAX_LIFETIME.as_millis() as u64;
        let mut cursor_ms = 152_000 + fifteen_mins_ms;
        while cursor_ms < 1_000 + four_hours_ms {
            let touched = pool
                .checkout("sticky", cursor_ms)
                .await
                .expect("sticky connection remains warm before 4h max lifetime");
            assert_eq!(touched.id, "sticky");
            let next_release = (cursor_ms + 500).min(1_000 + four_hours_ms - 1);
            assert_eq!(
                pool.release("sticky", next_release).await,
                ReleaseOutcome::PooledIdle {
                    evicted_keys: vec![]
                }
            );
            cursor_ms += fifteen_mins_ms;
        }

        // Releasing past 4h lifetime closes immediately even if actively used right up to the cap
        let final_touch = pool
            .checkout("sticky", 1_000 + four_hours_ms - 10)
            .await
            .expect("sticky still valid 10ms before 4h cap");
        assert_eq!(final_touch.id, "sticky");
        assert_eq!(
            pool.release("sticky", 1_000 + four_hours_ms).await,
            ReleaseOutcome::ClosedImmediately
        );
        assert_eq!(sticky_conn.closed_times(), 1);
    }

    #[tokio::test]
    async fn enforces_lru_idle_cap_without_ever_evicting_active_leases_and_closes_only_idle_on_close_all()
     {
        let pool = WarmConnectionPool::<TestConn>::new(WarmPoolPolicy {
            max_idle_connections: 2,
            ..Default::default()
        });

        let active = TestConn::new("active");
        let c1 = TestConn::new("c1");
        let c2 = TestConn::new("c2");
        let c3 = TestConn::new("c3");

        pool.register_active("active", active.clone(), WarmTier::Standard, 100)
            .await;
        pool.register_active("c1", c1.clone(), WarmTier::Standard, 200)
            .await;
        pool.register_active("c2", c2.clone(), WarmTier::Standard, 300)
            .await;
        pool.register_active("c3", c3.clone(), WarmTier::Standard, 400)
            .await;

        assert_eq!(
            pool.release("c1", 500).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec![]
            }
        );
        assert_eq!(
            pool.release("c2", 600).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec![]
            }
        );

        // Touch c1 so c2 becomes LRU idle entry
        assert!(pool.checkout("c1", 650).await.is_some());
        assert_eq!(
            pool.release("c1", 700).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec![]
            }
        );

        // Releasing c3 overflows max_idle_connections=2 -> must evict c2 (LRU idle), never active!
        assert_eq!(
            pool.release("c3", 800).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec!["c2".to_owned()]
            }
        );
        assert_eq!(c2.closed_times(), 1);
        assert_eq!(active.closed_times(), 0);
        assert!(pool.contains("active"));
        assert!(pool.contains("c1"));
        assert!(pool.contains("c3"));
        assert_eq!(
            pool.stats(),
            WarmPoolStats {
                active_count: 1,
                idle_count: 2,
                total_count: 3,
            }
        );

        // close_all closes ONLY idle entries, leaving active lease untouched
        assert_eq!(pool.close_all(None).await, 2);
        assert_eq!(c1.closed_times(), 1);
        assert_eq!(c3.closed_times(), 1);
        assert_eq!(active.closed_times(), 0);
        assert!(pool.contains("active"));
    }

    #[tokio::test]
    async fn prefers_evicting_standard_tier_before_sticky_tier_on_capacity_overflow() {
        let pool = WarmConnectionPool::<TestConn>::new(WarmPoolPolicy {
            max_idle_connections: 2,
            ..Default::default()
        });

        let sticky = TestConn::new("sticky");
        let std1 = TestConn::new("std1");
        let std2 = TestConn::new("std2");

        pool.register_active("sticky", sticky.clone(), WarmTier::Sticky, 100)
            .await;
        pool.register_active("std1", std1.clone(), WarmTier::Standard, 200)
            .await;
        pool.register_active("std2", std2.clone(), WarmTier::Standard, 300)
            .await;

        assert_eq!(
            pool.release("sticky", 400).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec![]
            }
        );
        assert_eq!(
            pool.release("std1", 500).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec![]
            }
        );
        // Even though sticky is older than std1, Tier A (Standard) is evicted before Tier B (Sticky)
        assert_eq!(
            pool.release("std2", 600).await,
            ReleaseOutcome::PooledIdle {
                evicted_keys: vec!["std1".to_owned()]
            }
        );
        assert_eq!(std1.closed_times(), 1);
        assert_eq!(sticky.closed_times(), 0);
        assert!(pool.contains("sticky"));
    }

    #[test]
    fn default_generic_pool_binds_to_arc_dyn_agent_connection() {
        let pool: WarmConnectionPool = WarmConnectionPool::with_default_policy();
        assert_eq!(pool.policy().max_idle_connections, 8);
    }
}
