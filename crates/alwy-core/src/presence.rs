//! "Online" / "last seen 5 min ago" (Matrix presence).
//!
//! Simplified sliding sync doesn't carry presence, so the UI polls the people it shows (open
//! 1:1 chat, 1:1 chats in the list) and reports our own activity while the app is in front.
//! "Show when I'm active" off: we tell the server we're offline and stop reporting.

use futures_util::{StreamExt, stream};
use matrix_sdk::ruma::{
    OwnedUserId,
    api::client::presence::{get_presence, set_presence},
    presence::PresenceState,
};
use serde::Serialize;
use tracing::debug;

use crate::{Error, Result};

/// Presence or profile lookups in flight at once.
pub(crate) const LOOKUPS_AT_ONCE: usize = 4;

#[derive(Debug, Clone, Serialize)]
pub struct Presence {
    pub user_id: String,
    /// Active right now (or within the server's idle window).
    pub online: bool,
    /// Milliseconds since their last activity, if the server knows.
    pub last_active_ago_ms: Option<u64>,
}

impl crate::Core {
    /// Presence of each user; people whose presence can't be read are left out.
    pub async fn presence(&self, user_ids: &[String]) -> Result<Vec<Presence>> {
        let client = self.client()?;
        if crate::offline::slowed_down() {
            return Ok(Vec::new());
        }
        let requests: Vec<_> = user_ids
            .iter()
            .filter_map(|id| OwnedUserId::try_from(id.as_str()).ok())
            .map(|user| {
                let client = client.clone();
                async move {
                    if crate::offline::slowed_down() {
                        return None;
                    }
                    match client
                        .send(get_presence::v3::Request::new(user.clone()))
                        .await
                    {
                        Ok(r) => Some(Presence {
                            user_id: user.to_string(),
                            online: r.presence == PresenceState::Online
                                || r.currently_active == Some(true),
                            last_active_ago_ms: r.last_active_ago.map(|d| d.as_millis() as u64),
                        }),
                        Err(e) => {
                            crate::offline::note_rate_limit(&e);
                            debug!(%user, "no presence: {e}");
                            None
                        }
                    }
                }
            })
            .collect();
        // A few at a time: a burst of 40 at once is what the server rate-limits (and, right as
        // the access token expires, what makes dozens of requests fail at once).
        Ok(stream::iter(requests)
            .buffer_unordered(LOOKUPS_AT_ONCE)
            .filter_map(futures_util::future::ready)
            .collect()
            .await)
    }

    /// Report whether we're using the app (`active`), unless the user hid their activity.
    pub async fn report_activity(&self, active: bool) -> Result<()> {
        let client = self.client()?;
        let me = client.user_id().ok_or(Error::NotLoggedIn)?.to_owned();
        let state = match (self.settings().share_presence, active) {
            (false, _) => PresenceState::Offline,
            (true, true) => PresenceState::Online,
            (true, false) => PresenceState::Unavailable,
        };
        client
            .send(set_presence::v3::Request::new(me, state))
            .await?;
        Ok(())
    }
}
