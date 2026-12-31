CREATE TABLE IF NOT EXISTS launch_waitlist (
  email TEXT PRIMARY KEY COLLATE NOCASE NOT NULL,
  signed_up_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
