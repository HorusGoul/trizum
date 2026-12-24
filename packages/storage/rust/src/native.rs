use rusqlite::{Connection, Result};
use std::path::Path;
use std::time::Duration;

/// One connection per native client. Transactions coordinate independent processes.
pub struct Store(Connection);

impl Store {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let db = Connection::open(path)?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS storage (
                key TEXT PRIMARY KEY NOT NULL, value BLOB NOT NULL
            ) WITHOUT ROWID",
        )?;
        Ok(Self(db))
    }

    pub fn read(&self, key: &str, range: bool) -> Result<Vec<(String, Vec<u8>)>> {
        let mut query = self.0.prepare(if range {
            "SELECT key,value FROM storage WHERE key >= ?1 AND key < ?2 ORDER BY key"
        } else {
            "SELECT key,value FROM storage WHERE key = ?1"
        })?;
        let rows = query.query_map(rusqlite::params_from_iter(bounds(key, range)), |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;
        rows.collect()
    }

    /// Compare Automerge chunk names without loading attachments across the bridge.
    pub fn keys(&self, prefix: &str) -> Result<Vec<String>> {
        let mut query = self
            .0
            .prepare("SELECT key FROM storage WHERE key >= ?1 AND key < ?2 ORDER BY key")?;
        let rows = query.query_map(rusqlite::params_from_iter(bounds(prefix, true)), |row| {
            row.get(0)
        })?;
        rows.collect()
    }

    pub fn write(&mut self, entries: &[(String, Vec<u8>)], insert_only: bool) -> Result<()> {
        let transaction = self.0.transaction()?;
        {
            let mut statement = transaction.prepare(if insert_only {
                "INSERT OR IGNORE INTO storage (key,value) VALUES (?1,?2)"
            } else {
                "INSERT OR REPLACE INTO storage (key,value) VALUES (?1,?2)"
            })?;
            for (key, bytes) in entries {
                statement.execute((key, bytes))?;
            }
        }
        transaction.commit()
    }

    pub fn remove(&self, key: &str, range: bool) -> Result<()> {
        self.0.execute(
            if range {
                "DELETE FROM storage WHERE key >= ?1 AND key < ?2"
            } else {
                "DELETE FROM storage WHERE key = ?1"
            },
            rusqlite::params_from_iter(bounds(key, range)),
        )?;
        Ok(())
    }
}

// Keys are ASCII paths of percent-encoded segments, each ending in '/'.
// DEL is above the last possible suffix byte under SQLite's binary collation.
fn bounds(key: &str, range: bool) -> Vec<String> {
    if range {
        vec![key.to_owned(), format!("{key}\x7f")]
    } else {
        vec![key.to_owned()]
    }
}
