ALTER TABLE incident_report ADD COLUMN cancelled_at TIMESTAMPTZ;
CREATE INDEX incident_report_open_idx ON incident_report(city, created_at) WHERE incident_id IS NULL AND cancelled_at IS NULL;
