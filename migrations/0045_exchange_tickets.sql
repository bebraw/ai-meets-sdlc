-- No seed rows: the empty-event bootstrap copies schema only.
CREATE TABLE ticket_revision (
  id INTEGER PRIMARY KEY CHECK(id=1),
  version INTEGER NOT NULL CHECK(version>=0),
  arrivals INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE ticket_records (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL
);
CREATE TABLE ticket_limits (
  fingerprint TEXT PRIMARY KEY,
  window INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE TRIGGER ticket_arrival_insert AFTER INSERT ON attendee_arrivals BEGIN
  UPDATE ticket_revision SET arrivals=arrivals+1 WHERE id=1; END;
CREATE TRIGGER ticket_arrival_update AFTER UPDATE ON attendee_arrivals BEGIN
  UPDATE ticket_revision SET arrivals=arrivals+1 WHERE id=1; END;
