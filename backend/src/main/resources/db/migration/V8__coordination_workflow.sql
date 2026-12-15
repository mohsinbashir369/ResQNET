ALTER TABLE app_user DROP CONSTRAINT app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK(role IN ('DISPATCHER','HOSPITAL_ADMIN','PARAMEDIC','SYSTEM_ADMIN'));
CREATE TABLE user_resource (
 user_id BIGINT REFERENCES app_user(id), city VARCHAR(40) NOT NULL,
 hospital_code VARCHAR(24), ambulance_unit INTEGER,
 CHECK ((hospital_code IS NULL) <> (ambulance_unit IS NULL)),
 FOREIGN KEY(city,hospital_code) REFERENCES hospital(city,code),
 FOREIGN KEY(city,ambulance_unit) REFERENCES ambulance(city,unit_number)
);
CREATE UNIQUE INDEX user_hospital_scope ON user_resource(user_id,city,hospital_code) WHERE hospital_code IS NOT NULL;
CREATE UNIQUE INDEX user_ambulance_scope ON user_resource(user_id,city,ambulance_unit) WHERE ambulance_unit IS NOT NULL;
ALTER TABLE hospital ADD COLUMN reserved_icu INTEGER NOT NULL DEFAULT 0 CHECK(reserved_icu>=0);
ALTER TABLE hospital ADD COLUMN occupied_icu INTEGER NOT NULL DEFAULT 0 CHECK(occupied_icu>=0);
ALTER TABLE hospital ADD COLUMN icu_capacity INTEGER;
ALTER TABLE hospital ADD COLUMN accepting BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE hospital ADD COLUMN data_source VARCHAR(24) NOT NULL DEFAULT 'SIMULATED';
ALTER TABLE incident DROP CONSTRAINT incident_status_check;
ALTER TABLE incident ADD CONSTRAINT incident_status_check CHECK(status IN
 ('DISPATCHED','ASSIGNED','ACCEPTED','EN_ROUTE','ARRIVED_AT_SCENE','TRANSPORTING','ARRIVED_AT_HOSPITAL','HANDOVER_COMPLETED','COMPLETED','CANCELLED','REJECTED','REASSIGNMENT_REQUIRED'));
ALTER TABLE incident ADD COLUMN response_seconds DOUBLE PRECISION;
ALTER TABLE incident ADD COLUMN allocation_method VARCHAR(80);
CREATE TABLE hospital_reservation (
 id BIGSERIAL PRIMARY KEY, incident_id UUID NOT NULL REFERENCES incident(id),city VARCHAR(40) NOT NULL,
 hospital_code VARCHAR(24) NOT NULL, status VARCHAR(24) NOT NULL CHECK(status IN ('PENDING','ACCEPTED','REJECTED','RELEASED','OCCUPIED','DISCHARGED')),
 reason VARCHAR(500), created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(city,hospital_code) REFERENCES hospital(city,code)
);
CREATE UNIQUE INDEX one_active_reservation ON hospital_reservation(incident_id) WHERE status IN ('PENDING','ACCEPTED','OCCUPIED');
INSERT INTO hospital_reservation(incident_id,city,hospital_code,status)
 SELECT id,city,hospital_code,'PENDING' FROM incident WHERE status IN ('DISPATCHED','TRANSPORTING');
UPDATE hospital h SET reserved_icu=(SELECT count(*) FROM hospital_reservation r WHERE r.city=h.city AND r.hospital_code=h.code AND r.status='PENDING');
UPDATE hospital SET icu_capacity=icu_beds+reserved_icu;
ALTER TABLE hospital ALTER COLUMN icu_capacity SET NOT NULL;
ALTER TABLE hospital ADD CONSTRAINT balanced_icu CHECK(icu_capacity=icu_beds+reserved_icu+occupied_icu);
CREATE TABLE incident_history (
 id BIGSERIAL PRIMARY KEY,incident_id UUID NOT NULL REFERENCES incident(id),from_status VARCHAR(32),to_status VARCHAR(32) NOT NULL,
 actor VARCHAR(100) NOT NULL,reason VARCHAR(500),created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX history_incident_time ON incident_history(incident_id,created_at);
CREATE TABLE notification (
 id UUID PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES app_user(id),incident_id UUID REFERENCES incident(id),
 kind VARCHAR(60) NOT NULL,message VARCHAR(500) NOT NULL,read_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notification_user_time ON notification(user_id,created_at DESC);
CREATE TABLE event_outbox (
 id UUID PRIMARY KEY,event_type VARCHAR(60) NOT NULL,city VARCHAR(40) NOT NULL,incident_id UUID,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),published_at TIMESTAMPTZ,attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX event_outbox_pending ON event_outbox(created_at) WHERE published_at IS NULL;
