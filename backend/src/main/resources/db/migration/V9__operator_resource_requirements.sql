ALTER TABLE ambulance ADD COLUMN advanced_support BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE ambulance SET advanced_support=true WHERE unit_number%2=0;
ALTER TABLE hospital ADD COLUMN general_available INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hospital ADD COLUMN general_reserved INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hospital ADD COLUMN general_occupied INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hospital ADD COLUMN general_capacity INTEGER NOT NULL DEFAULT 0;
UPDATE hospital SET general_available=greatest(total_beds-icu_capacity,0),general_capacity=greatest(total_beds-icu_capacity,0);
ALTER TABLE hospital ADD CONSTRAINT general_balance CHECK(general_available>=0 AND general_reserved>=0 AND general_occupied>=0 AND general_capacity=general_available+general_reserved+general_occupied);
ALTER TABLE incident ADD COLUMN advanced_support BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE incident ADD COLUMN requires_icu BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE incident ADD COLUMN required_specialty VARCHAR(32);
ALTER TABLE incident_report ADD COLUMN requires_icu BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE incident_report ADD COLUMN required_specialty VARCHAR(32);
ALTER TABLE incident_report ADD COLUMN advanced_support BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE hospital_reservation ADD COLUMN bed_type VARCHAR(12) NOT NULL DEFAULT 'ICU' CHECK(bed_type IN ('ICU','GENERAL'));

ALTER TABLE hospital ADD CONSTRAINT physical_capacity_max CHECK(icu_capacity+general_capacity<=total_beds);
