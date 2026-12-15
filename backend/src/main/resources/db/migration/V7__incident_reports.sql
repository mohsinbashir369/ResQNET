CREATE TABLE incident_report (
 id UUID PRIMARY KEY, city VARCHAR(40) NOT NULL, type VARCHAR(100) NOT NULL,
 triage VARCHAR(16) NOT NULL CHECK (triage IN ('Critical','Urgent','Standard')),
 latitude DOUBLE PRECISION NOT NULL, longitude DOUBLE PRECISION NOT NULL,
 notes VARCHAR(2000), incident_id UUID REFERENCES incident(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX incident_report_pending_idx ON incident_report(city, created_at) WHERE incident_id IS NULL;
